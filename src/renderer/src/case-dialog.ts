import type { RigoramaApi } from '../../shared/ipc'
import {
  COOLERS,
  minFrontFans,
  minTopFans,
  type CaseConfig,
  type FanPort,
  type PumpChoice
} from '../../shared/pc'
import { create, element } from './dom'
import { words } from './os'
import { pumpOptions } from './pc/pump'

/** ケースの中の構成と、始め方を選ぶ画面。選ぶとすぐに反映し、保存する。 */
export class CaseDialog {
  private readonly dialog = element<HTMLDialogElement>('case')
  private readonly cooler = element<HTMLSelectElement>('case-cooler')
  private readonly pump = element<HTMLSelectElement>('case-pump')
  private readonly pumpLabel = this.dialog.querySelector<HTMLElement>('[for="case-pump"]')!
  private readonly gpuMount = element<HTMLSelectElement>('case-gpu')
  private readonly frontFans = element<HTMLSelectElement>('case-front')
  private readonly topFans = element<HTMLSelectElement>('case-top')
  private readonly rearFans = element<HTMLSelectElement>('case-rear')
  private readonly memory = element<HTMLSelectElement>('case-memory')
  private readonly autoStart = element<HTMLInputElement>('auto-start')
  private readonly status = element('case-status')
  /** 開いたときの端子。選んでいる途中で並びが変わらないように、開き直すまで変えない。 */
  private ports: readonly FanPort[] | null = null
  /** 開いたときに選んであったポンプ。 */
  private openedPump: PumpChoice | null = null

  constructor(
    private readonly api: RigoramaApi,
    private readonly onChange: (config: CaseConfig) => void
  ) {
    for (const input of this.dialog.querySelectorAll('.fields select')) {
      input.addEventListener('change', () => void this.apply())
    }
    this.autoStart.addEventListener('change', () => void this.applyAutoStart())
    element('case-close').addEventListener('click', () => this.dialog.close())
  }

  /** portsは今の端子。温度を測っていなければnull。 */
  open(config: CaseConfig, ports: readonly FanPort[] | null): void {
    this.status.textContent = ''
    this.ports = ports
    this.openedPump = config.pump
    this.pump.replaceChildren(
      ...pumpOptions(ports, config.pump).map(({ value, text }) => {
        const option = create('option', '', text)
        option.value = value
        return option
      })
    )
    this.pump.disabled = ports === null
    this.show(config)
    this.dialog.showModal()
    void this.showAutoStart()
  }

  /** Windowsの設定からも変えられるので、開くたびに確かめる。 */
  private async showAutoStart(): Promise<void> {
    this.autoStart.disabled = true
    try {
      this.autoStart.checked = await this.api.getAutoStart()
      this.autoStart.disabled = false
    } catch (error) {
      console.error(error)
    }
  }

  private async applyAutoStart(): Promise<void> {
    const wanted = this.autoStart.checked
    let actual = !wanted
    try {
      actual = await this.api.setAutoStart(wanted)
    } catch (error) {
      console.error(error)
    }
    this.autoStart.checked = actual
    this.status.textContent = actual === wanted ? '' : words.autoStartFailed
  }

  private show(config: CaseConfig): void {
    this.cooler.value = config.cooler
    this.pump.value = config.pump?.id ?? ''
    this.pump.hidden = this.pumpLabel.hidden = config.cooler === 'air'
    this.gpuMount.value = config.gpuMount
    this.frontFans.value = String(config.frontFans)
    this.topFans.value = String(config.topFans)
    this.rearFans.value = String(config.rearFans)
    this.memory.value = String(config.memorySticks)
    // ラジエーターの付く側のファンは、なしにできない
    this.frontFans.options[0]!.disabled = minFrontFans(config.cooler) > 0
    this.topFans.options[0]!.disabled = minTopFans(config.cooler) > 0
  }

  /** 測っていないか、今は読めない端子なら、開いたときに選んであったものになる。 */
  private readPump(): PumpChoice | null {
    if (!this.pump.value) return null
    const port = this.ports?.find((p) => p.id === this.pump.value)
    return port ? { id: port.id, name: port.name } : this.openedPump
  }

  private async apply(): Promise<void> {
    const cooler = COOLERS.find((c) => c === this.cooler.value) ?? 'aio'
    const config: CaseConfig = {
      cooler,
      pump: this.readPump(),
      gpuMount: this.gpuMount.value === 'horizontal' ? 'horizontal' : 'vertical',
      frontFans: Math.max(minFrontFans(cooler), Number(this.frontFans.value)),
      topFans: Math.max(minTopFans(cooler), Number(this.topFans.value)),
      rearFans: Number(this.rearFans.value),
      memorySticks: Number(this.memory.value)
    }
    this.show(config)
    this.onChange(config)
    try {
      await this.api.saveCase(config)
      this.status.textContent = ''
    } catch (error) {
      console.error(error)
      this.status.textContent = '選んだ内容を保存できませんでした。'
    }
  }
}

import type { RigoramaApi, TargetSummary } from '../../shared/ipc'
import { CONSENT_NOTICE } from '../../shared/scan-result'
import { create, element } from './dom'
import { words } from './os'

interface OpenOptions {
  /** 失敗の理由など、いちばん上に出す文。 */
  message?: string
  /** アドレスを伏せるか。 */
  masked: boolean
  /** ネットワークがないときに、見本を勧めるか。 */
  offerSample: boolean
}

/** スキャンを始める前の画面。初回は同意を求め、ネットワークが複数あれば選んでもらう。 */
export class StartDialog {
  private readonly dialog = element<HTMLDialogElement>('start')
  private readonly message = element('start-message')
  private readonly consent = element('start-consent')
  private readonly list = element<HTMLFieldSetElement>('start-targets')
  private readonly scanButton = element<HTMLButtonElement>('start-scan')
  private readonly sampleButton = element<HTMLButtonElement>('start-sample')
  private targets: TargetSummary[] = []
  private consented = false
  private options: OpenOptions = { masked: false, offerSample: false }

  constructor(
    private readonly api: RigoramaApi,
    private readonly onStart: (target: TargetSummary, choices: number) => void,
    onSample: () => void
  ) {
    element('start-notice').textContent = CONSENT_NOTICE
    element('start-close').addEventListener('click', () => this.dialog.close())
    this.sampleButton.addEventListener('click', () => {
      this.dialog.close()
      onSample()
    })
    this.scanButton.addEventListener('click', () => void this.submit())
  }

  /** 同意も選択も要らなければ、画面を出さずに始める。 */
  async request(options: OpenOptions): Promise<void> {
    await this.load()
    const [only] = this.targets
    if (this.consented && only && this.targets.length === 1) this.onStart(only, 1)
    else this.show(options)
  }

  async open(options: OpenOptions): Promise<void> {
    await this.load()
    this.show(options)
  }

  private async load(): Promise<void> {
    ;[this.consented, this.targets] = await Promise.all([
      this.api.hasConsent(),
      this.api.listTargets()
    ])
  }

  private show(options: OpenOptions): void {
    this.options = options
    this.render()
    if (!this.dialog.open) this.dialog.showModal()
  }

  private render(): void {
    const { message, masked, offerSample } = this.options
    const found = this.targets.length > 0
    this.message.textContent = found
      ? (message ?? '')
      : '調べられるネットワークがありません。Wi-FiやLANケーブルの接続を確認してください。'
    this.message.hidden = !this.message.textContent
    this.consent.hidden = this.consented
    this.list.hidden = !found
    this.list.replaceChildren(
      create('legend', '', '調べるネットワーク'),
      ...this.targets.map((t, i) => targetOption(t, i === 0, masked))
    )
    this.scanButton.textContent = !found
      ? 'もう一度確認'
      : this.consented
        ? '調べる'
        : '同意して調べる'
    this.sampleButton.hidden = found || !offerSample
  }

  private async submit(): Promise<void> {
    if (!this.targets.length) {
      await this.open(this.options)
      return
    }
    const chosen = this.list.querySelector<HTMLInputElement>('input:checked')?.value
    const target = this.targets.find((t) => t.id === chosen)
    if (!target) return
    if (!this.consented) {
      try {
        await this.api.giveConsent()
      } catch (error) {
        console.error(error)
        this.message.textContent =
          '同意したことを記録できないので、始められません。ディスクの空き容量を確認してください。'
        this.message.hidden = false
        return
      }
    }
    this.dialog.close()
    this.onStart(target, this.targets.length)
  }
}

function targetOption(t: TargetSummary, checked: boolean, masked: boolean): HTMLLabelElement {
  const input = create('input', '')
  input.type = 'radio'
  input.name = 'target'
  input.value = t.id
  input.checked = checked
  const details = [
    masked ? '' : t.range,
    t.gateway ? 'インターネットにつながるネットワーク' : 'ルーターなし(仮想ネットワークなど)',
    t.narrowed ? `範囲が広いため、${words.self}に近い254台分だけを調べます` : ''
  ]
  return create(
    'label',
    'target',
    input,
    create('span', '', create('b', '', t.interfaceName), create('small', '', details.filter(Boolean).join('　')))
  )
}

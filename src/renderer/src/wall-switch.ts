import type { RigoramaApi } from '../../shared/ipc'
import { showsApps, type WallKind, type WallSettings, type WallState } from '../../shared/wallpaper'
import { element } from './dom'

const UNSUPPORTED = 'Windows 11の24H2から使えます'
const SHOWN = 'デスクトップに表示中'
const ON_BATTERY = '電源をつなぐと表示します'

/** 「壁紙にする」のボタンと、名前が出ることの確認、出せなかったときの知らせ。 */
export class WallSwitch {
  private readonly buttons = [...document.querySelectorAll<HTMLButtonElement>('.wall-set')]
  private readonly ask = element<HTMLDialogElement>('wall-ask')
  private readonly failure = element<HTMLDialogElement>('wall-fail')
  /** 名前が出ることを確かめている間の、選んだ壁紙。 */
  private wanted: WallKind = 'tank'

  constructor(
    private readonly api: RigoramaApi,
    private state: WallState,
    /** ここのほかで、設定が変わった。 */
    private readonly onState: (state: WallState) => void
  ) {
    for (const button of this.buttons) {
      button.addEventListener('click', () => this.press(button.dataset.wall as WallKind))
    }
    element('wall-go').addEventListener('click', () => this.agree({}))
    element('wall-hide').addEventListener('click', () => this.agree({ masked: true }))
    element('wall-no').addEventListener('click', () => this.ask.close())
    element('wall-fail-close').addEventListener('click', () => this.failure.close())
    // ほかの窓を開いている間は出さず、閉じたときに出す。closeは、親の要素には上がってこない
    document.addEventListener(
      'close',
      ({ target }) => {
        if (target !== this.failure) return this.tellFailure()
        this.state = { ...this.state, failed: false }
        api.seeWallFailure().catch((error: unknown) => console.error(error))
      },
      true
    )
    api.onWall((next) => this.receive(next))
    this.receive(state)
  }

  change(change: Partial<WallSettings>): void {
    this.api.changeWall(change).catch((error: unknown) => console.error('壁紙の設定を変えられない:', error))
  }

  /** 見本の間は選べない。 */
  setSample(sample: boolean): void {
    for (const button of this.buttons) button.closest<HTMLElement>('.wall')!.hidden = sample
  }

  private press(kind: WallKind): void {
    const { state } = this
    if (state.kind === kind) this.change({ kind: null })
    else if (showsApps(kind) && !state.told && !state.masked) {
      this.wanted = kind
      this.ask.showModal()
    } else this.change({ kind })
  }

  private agree(change: Partial<WallSettings>): void {
    this.ask.close()
    this.change({ kind: this.wanted, told: true, ...change })
  }

  private receive(state: WallState): void {
    this.state = state
    for (const button of this.buttons) {
      const isOn = button.dataset.wall === state.kind
      button.disabled = !state.supported
      button.setAttribute('aria-pressed', String(isOn))
      const note = button.nextElementSibling as HTMLElement
      note.hidden = state.supported && !isOn
      note.textContent = !state.supported ? UNSUPPORTED : state.onBattery ? ON_BATTERY : SHOWN
    }
    this.onState(state)
    this.tellFailure()
  }

  private tellFailure(): void {
    if (this.state.failed && !document.querySelector('dialog[open]')) this.failure.showModal()
  }
}

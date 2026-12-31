import { DEFAULT_WALL, type WallKind, type WallSettings, type WallState } from '../../shared/wallpaper'
import { Attempts } from './attempts'

/** 壁紙を、デスクトップに出す側。テストでは差し替える。 */
export interface Stage {
  /** 出し始める。途中でだめになったら、WallKeeperのlostを呼ぶ。 */
  open(): void
  close(): void
}

/** どの壁紙を、いつ出すかを決める。 */
export class WallKeeper {
  settings = DEFAULT_WALL
  private failed = false
  private onBattery = false
  /** 出してよい時刻になったか。 */
  private started = false
  private isOpen = false
  /** 最初に出すか、出し直すのを待っている時計。 */
  private timer: NodeJS.Timeout | null = null
  private readonly attempts = new Attempts()

  constructor(
    private readonly supported: boolean,
    private readonly stage: Stage,
    private readonly save: (settings: WallSettings) => void,
    /** 設定か、出しているものが変わった。 */
    private readonly onChange: () => void
  ) {}

  /** 前に選んだ壁紙を出す。waitは、出すまでの時間(ミリ秒)。 */
  begin(settings: WallSettings, wait: number): void {
    this.settings = settings
    this.wait(wait)
    this.update()
  }

  get state(): WallState {
    const { settings, supported, onBattery, failed } = this
    return { ...settings, kind: supported ? settings.kind : null, supported, onBattery, failed }
  }

  /** 出しているか、出し直しているところの壁紙。この間は、値を読む。 */
  get active(): WallKind | null {
    return this.started && !this.onBattery ? this.state.kind : null
  }

  change(settings: WallSettings): void {
    const isNew = settings.kind !== this.settings.kind
    this.settings = settings
    if (isNew) {
      // 本人が選んだら、待っていてもすぐに出す。別のものを映すときは、窓を作り直す
      this.failed = false
      this.attempts.forget()
      this.wait(0)
      if (this.isOpen) this.stage.close()
      this.isOpen = false
    }
    this.save(settings)
    this.update()
  }

  setBattery(on: boolean): void {
    if (on === this.onBattery) return
    this.onBattery = on
    this.update()
  }

  /** 出せなかったか、途中で消えた。少し待って出し直し、くり返すならやめる。 */
  lost(): void {
    if (!this.isOpen) return
    this.isOpen = false
    this.stage.close()
    const wait = this.attempts.fail(Date.now())
    if (wait === null) {
      // 伝える前に終わったら、次に始めたときにもう一度試せるように、まだ保存しない
      this.failed = true
      this.settings = { ...this.settings, kind: null }
    } else this.wait(wait)
    this.update()
  }

  /** 出せなかったことを、本人に伝えた。 */
  seen(): void {
    if (!this.failed) return
    this.failed = false
    this.save(this.settings)
    this.onChange()
  }

  /** アプリを終えるとき。選んだものは変えない。 */
  end(): void {
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    this.started = false
    this.update()
  }

  private wait(milliseconds: number): void {
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    if (!milliseconds) {
      this.started = true
      return
    }
    this.timer = setTimeout(() => {
      this.timer = null
      this.started = true
      this.update()
    }, milliseconds)
  }

  private update(): void {
    const wanted = this.active !== null && !this.timer
    if (wanted !== this.isOpen) {
      this.isOpen = wanted
      if (wanted) this.stage.open()
      else this.stage.close()
    }
    this.onChange()
  }
}

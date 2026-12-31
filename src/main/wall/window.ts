import { powerMonitor, screen, type BrowserWindow, type BrowserWindowConstructorOptions } from 'electron'
import { APP_NAME } from '../../shared/app'
import { CHANNELS } from '../../shared/ipc'
import type { WallScene } from '../../shared/wallpaper'
import type { WallScreen } from '../system'
import { isCovered } from './cover'
import { openDesktop, POWER_MESSAGE, type Desktop } from './desktop'

/** 隠れているかと、外れていないかを確かめる間隔(ミリ秒)。見えたら1秒以内に描き始められるように、少し短くする。 */
const CHECK_INTERVAL = 900
/** これより長く画面の準備ができなければ、出せなかったと見なす(ミリ秒)。 */
const READY_TIMEOUT = 15_000
/**
 * 値を受け取れるようになってから、最初の絵を待つ時間(ミリ秒)。画面が消えているときなどは、絵ができたことが
 * 届かないので、待たずに出す。
 */
const PAINT_TIMEOUT = 1500

export interface WallHooks {
  /** 守りを付けた窓を作り、壁紙の画面を読み込む。 */
  create(options: BrowserWindowConstructorOptions): BrowserWindow
  /** 映すもの。選んでいなければnull。 */
  scene(): Omit<WallScene, 'insets' | 'resting'> | null
  /** 画面が値を受け取れるようになった。 */
  onReady(): void
  onLost(): void
}

/** 壁紙用の窓。デスクトップの中に入れ、見えない間は描くのを休ませる。 */
export class WallWindow implements WallScreen {
  private win: BrowserWindow | null = null
  private handle = 0
  private scale = 1
  /** 画面が、値を受け取れるようになったか。 */
  private isReady = false
  private resting = false
  private locked = false
  private displayOff = false
  private opened: Desktop | null = null
  private checking: NodeJS.Timeout | null = null
  private waiting: NodeJS.Timeout | null = null
  /** 最後に知らせた、タスクバーなどに隠れる幅。 */
  private sentInsets = ''
  private stopWatching: () => void = () => {}

  constructor(private readonly hooks: WallHooks) {
    powerMonitor.on('lock-screen', () => (this.locked = true))
    powerMonitor.on('unlock-screen', () => (this.locked = false))
  }

  open(): void {
    const { bounds } = screen.getPrimaryDisplay()
    const win = this.hooks.create({
      ...bounds,
      title: `${APP_NAME} 壁紙`,
      show: false,
      frame: false,
      thickFrame: false,
      roundedCorners: false,
      hasShadow: false,
      resizable: false,
      focusable: false,
      skipTaskbar: true,
      // 休むかどうかは、下のcheckで決める。Chromiumに任せると、見えているのに止まることがある
      webPreferences: { backgroundThrottling: false }
    })
    this.win = win
    this.handle = Number(win.getNativeWindowHandle().readBigInt64LE())
    this.isReady = this.resting = this.displayOff = false
    const lose = (): void => {
      if (this.win === win) this.hooks.onLost()
    }
    this.waiting = setTimeout(lose, READY_TIMEOUT)
    win.webContents.on('render-process-gone', lose)
    win.on('closed', lose)
    win.once('ready-to-show', () => this.show(win))
  }

  close(): void {
    const { win } = this
    this.win = null
    for (const timer of [this.checking, this.waiting]) if (timer) clearTimeout(timer)
    this.checking = this.waiting = null
    this.stopWatching()
    this.stopWatching = () => {}
    this.opened?.release()
    if (win && !win.isDestroyed()) win.close()
  }

  /** 画面から、受け取る準備ができたと知らせてきた。 */
  ready(): void {
    this.isReady = true
    this.sendScene()
    this.hooks.onReady()
    const { win } = this
    if (!win || this.checking) return
    if (this.waiting) clearTimeout(this.waiting)
    this.waiting = setTimeout(() => this.show(win), PAINT_TIMEOUT)
  }

  /** 映すものを知らせる。 */
  sendScene(): void {
    const scene = this.hooks.scene()
    if (!scene || !this.isReady) return
    try {
      const { insets } = this.desktop.mainScreen()
      this.sentInsets = JSON.stringify(insets)
      this.send(CHANNELS.wallScene, { ...scene, insets, resting: this.resting } satisfies WallScene)
    } catch (error) {
      console.error('壁紙に映すものを決められない:', error)
      this.hooks.onLost()
    }
  }

  send(channel: string, value: unknown): void {
    if (this.win && !this.win.isDestroyed()) this.win.webContents.send(channel, value)
  }

  isFrom(sender: Electron.WebContents): boolean {
    return this.win !== null && !this.win.isDestroyed() && this.win.webContents === sender
  }

  private get desktop(): Desktop {
    return (this.opened ??= openDesktop())
  }

  /**
   * insertやshowInactiveの途中で、窓のresizeやhideなどのイベントが起きることがある。その中でkoffiを呼ぶと、
   * 途中の呼び出しを壊すので、そういう受け手を付けないこと。
   */
  private show(win: BrowserWindow): void {
    if (this.win !== win || this.checking) return
    try {
      const { desktop } = this
      desktop.insert(this.handle)
      win.showInactive()
      desktop.insert(this.handle) // 出したときに、並びが変わることがある
      this.stopWatching = desktop.watchDisplay(this.handle)
      win.hookWindowMessage(POWER_MESSAGE, (kind, detail) => {
        const isOn = desktop.readDisplay(kind, detail)
        if (isOn !== null) this.displayOff = !isOn
      })
    } catch (error) {
      console.error('壁紙を出せない:', error)
      return this.hooks.onLost()
    }
    if (this.waiting) clearTimeout(this.waiting)
    this.waiting = null
    this.scale = screen.getPrimaryDisplay().scaleFactor
    this.checking = setInterval(() => this.check(), CHECK_INTERVAL)
  }

  private check(): void {
    if (screen.getPrimaryDisplay().scaleFactor !== this.scale) {
      // 中に入れた窓には、拡大率が変わったことが届かない
      this.close()
      return this.open()
    }
    try {
      const { desktop } = this
      const { area, insets } = desktop.mainScreen()
      const place = desktop.placeOf(this.handle)
      if (place === 'gone') return this.hooks.onLost()
      // 並びのほか、解像度やメインの画面が変わったときも、ここで合わせ直す
      if (place === 'moved') desktop.insert(this.handle)
      const resting = this.locked || this.displayOff || isCovered(area, desktop.isBare)
      if (resting === this.resting && this.sentInsets === JSON.stringify(insets)) return
      this.resting = resting
      this.sendScene()
    } catch (error) {
      console.error('壁紙を合わせ直せない:', error)
      this.hooks.onLost()
    }
  }
}

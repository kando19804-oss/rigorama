import { powerMonitor, screen, type BrowserWindow, type BrowserWindowConstructorOptions } from 'electron'
import { APP_NAME } from '../../shared/app'
import { CHANNELS } from '../../shared/ipc'
import type { Insets, WallScene } from '../../shared/wallpaper'
import { isCovered, type Area } from './cover'
import { openDesktop, POWER_MESSAGE, type Desktop } from './desktop'
import type { Stage } from './keeper'

/** 隠れているかと、外れていないかを確かめる間隔(ミリ秒)。見えたら1秒以内に描き始められるように、少し短くする。 */
const CHECK_INTERVAL = 900
/** これより長く画面の準備ができなければ、出せなかったと見なす(ミリ秒)。 */
const READY_TIMEOUT = 15_000
/** 画面の大きさなどが変わったときに、落ち着くまで待つ時間(ミリ秒)。 */
const SETTLE = 500

interface Hooks {
  /** 守りを付けた窓を作り、壁紙の画面を読み込む。 */
  create(options: BrowserWindowConstructorOptions): BrowserWindow
  /** 映すもの。選んでいなければnull。 */
  scene(): Omit<WallScene, 'insets' | 'resting'> | null
  /** 画面が値を受け取れるようになった。 */
  onReady(): void
  onLost(): void
}

/** 壁紙用の窓。デスクトップの中に入れ、見えない間は描くのを休ませる。 */
export class WallWindow implements Stage {
  private win: BrowserWindow | null = null
  private handle = 0
  private scale = 1
  private resting = false
  private locked = false
  private displayOff = false
  private desktop: Desktop | null = null
  private checking: NodeJS.Timeout | null = null
  private waiting: NodeJS.Timeout | null = null
  private settling: NodeJS.Timeout | null = null
  private stopWatching: () => void = () => {}

  constructor(private readonly hooks: Hooks) {
    powerMonitor.on('lock-screen', () => (this.locked = true))
    powerMonitor.on('unlock-screen', () => (this.locked = false))
    const settle = (): void => {
      if (this.settling) clearTimeout(this.settling)
      this.settling = setTimeout(() => this.refit(), SETTLE)
    }
    screen.on('display-metrics-changed', settle)
    screen.on('display-added', settle)
    screen.on('display-removed', settle)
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
      skipTaskbar: true
    })
    this.win = win
    this.handle = Number(win.getNativeWindowHandle().readBigInt64LE())
    this.resting = this.displayOff = false
    const lose = (): void => {
      if (this.win === win) this.hooks.onLost()
    }
    this.waiting = setTimeout(lose, READY_TIMEOUT)
    win.webContents.on('render-process-gone', lose)
    win.on('closed', lose) // エクスプローラーが終わると、中に入れた窓も一緒に消える
    win.once('ready-to-show', () => {
      if (this.win === win) this.show(win)
    })
  }

  close(): void {
    const { win } = this
    this.win = null
    for (const timer of [this.checking, this.waiting, this.settling]) if (timer) clearTimeout(timer)
    this.checking = this.waiting = this.settling = null
    this.stopWatching()
    this.stopWatching = () => {}
    if (win && !win.isDestroyed()) win.close()
  }

  /** 画面から、受け取る準備ができたと知らせてきた。 */
  ready(): void {
    this.sendScene()
    this.hooks.onReady()
  }

  /** 映すものを知らせる。 */
  sendScene(): void {
    const scene = this.hooks.scene()
    if (scene) this.send(CHANNELS.wallScene, { ...scene, insets: insets(), resting: this.resting } satisfies WallScene)
  }

  send(channel: string, value: unknown): void {
    if (this.win && !this.win.isDestroyed()) this.win.webContents.send(channel, value)
  }

  isFrom(sender: Electron.WebContents): boolean {
    return this.win !== null && !this.win.isDestroyed() && this.win.webContents === sender
  }

  private show(win: BrowserWindow): void {
    try {
      const desktop = (this.desktop ??= openDesktop())
      desktop.insert(this.handle, area())
      win.showInactive()
      desktop.insert(this.handle, area()) // 出したときに、並びが変わることがある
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
    const { desktop } = this
    if (!desktop) return
    const place = desktop.placeOf(this.handle)
    if (place === 'gone') return this.hooks.onLost()
    if (place === 'moved') this.put(desktop)
    const resting = this.locked || this.displayOff || isCovered(area(), desktop.isBare)
    if (resting === this.resting) return
    this.resting = resting
    this.sendScene()
  }

  /** 解像度、拡大率、タスクバーの場所、メインの画面が変わった。 */
  private refit(): void {
    this.settling = null
    if (!this.checking || !this.desktop) return // まだ出していなければ、出すときに合わせる
    if (screen.getPrimaryDisplay().scaleFactor !== this.scale) {
      // 中に入れた窓には、拡大率が変わったことが届かない
      this.close()
      this.open()
      return
    }
    this.put(this.desktop)
    this.sendScene()
  }

  private put(desktop: Desktop): void {
    try {
      desktop.insert(this.handle, area())
    } catch (error) {
      console.error('壁紙を合わせ直せない:', error)
      this.hooks.onLost()
    }
  }
}

/** メインの画面。Windowsに渡す、拡大する前の大きさ。 */
const area = (): Area => screen.dipToScreenRect(null, screen.getPrimaryDisplay().bounds)

function insets(): Insets {
  const { bounds, workArea } = screen.getPrimaryDisplay()
  return {
    top: workArea.y - bounds.y,
    left: workArea.x - bounds.x,
    right: bounds.x + bounds.width - workArea.x - workArea.width,
    bottom: bounds.y + bounds.height - workArea.y - workArea.height
  }
}

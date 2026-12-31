import { powerMonitor, screen, type BrowserWindow, type Display } from 'electron'
import { APP_NAME } from '../../shared/app'
import { CHANNELS } from '../../shared/ipc'
import type { Insets, WallScene } from '../../shared/wallpaper'
import type { WallScreen } from '../system'
import { isCovered, type Area } from '../wall/cover'
import type { WallHooks } from '../wall/window'
import { openScreen, stayWithDesktop, type Screen } from './screen'

/** 隠れているかと、画面の大きさを確かめる間隔(ミリ秒)。見えたら1秒以内に描き始められるように、少し短くする。 */
const CHECK_INTERVAL = 900
/** これより長く画面の準備ができなければ、出せなかったと見なす(ミリ秒)。 */
const READY_TIMEOUT = 15_000
/** 値を受け取れるようになってから、最初の絵を待つ時間(ミリ秒)。 */
const PAINT_TIMEOUT = 1500

/** 画面の端から、メニューバーとDockに隠れる幅。画面には、実際のピクセルで伝える。 */
export function insetsOf({ bounds, workArea, scaleFactor }: Pick<Display, 'bounds' | 'workArea' | 'scaleFactor'>): Insets {
  const pixels = (length: number): number => Math.max(0, Math.round(length * scaleFactor))
  return {
    top: pixels(workArea.y - bounds.y),
    left: pixels(workArea.x - bounds.x),
    right: pixels(bounds.x + bounds.width - workArea.x - workArea.width),
    bottom: pixels(bounds.y + bounds.height - workArea.y - workArea.height)
  }
}

/** その点が、どれかの窓の中にあるか。 */
export const isInside = (windows: readonly Area[], x: number, y: number): boolean =>
  windows.some((w) => x >= w.x && x < w.x + w.width && y >= w.y && y < w.y + w.height)

/** 壁紙用の窓。元の壁紙の上、デスクトップのアイコンの下に置き、見えない間は描くのを休ませる。 */
export class MacWall implements WallScreen {
  private win: BrowserWindow | null = null
  /** 画面が、値を受け取れるようになったか。 */
  private isReady = false
  private isShown = false
  private resting = false
  private locked = false
  private opened: Screen | null = null
  private checking: NodeJS.Timeout | null = null
  private waiting: NodeJS.Timeout | null = null
  /** 最後に合わせた、画面の場所と大きさ。 */
  private fitted = ''
  /** 最後に知らせた、メニューバーとDockに隠れる幅。 */
  private sentInsets = ''

  constructor(private readonly hooks: WallHooks) {
    powerMonitor.on('lock-screen', () => (this.locked = true))
    powerMonitor.on('unlock-screen', () => (this.locked = false))
  }

  open(): void {
    const { bounds } = screen.getPrimaryDisplay()
    const win = this.hooks.create({
      ...bounds,
      type: 'desktop',
      title: `${APP_NAME} 壁紙`,
      show: false,
      frame: false,
      roundedCorners: false,
      hasShadow: false,
      resizable: false,
      movable: false,
      minimizable: false,
      fullscreenable: false,
      focusable: false,
      enableLargerThanScreen: true,
      // 休むかどうかは、下のcheckで決める。Chromiumに任せると、見えているのに止まることがある
      webPreferences: { backgroundThrottling: false }
    })
    this.win = win
    this.isReady = this.isShown = this.resting = false
    this.fitted = JSON.stringify(bounds)
    win.setIgnoreMouseEvents(true)
    try {
      stayWithDesktop(win.getNativeWindowHandle())
    } catch (error) {
      console.warn('アプリを隠したときに、壁紙も消える:', error)
    }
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
    if (win && !win.isDestroyed()) win.destroy()
  }

  ready(): void {
    this.isReady = true
    this.sendScene()
    this.hooks.onReady()
    const { win } = this
    if (!win || this.isShown) return
    if (this.waiting) clearTimeout(this.waiting)
    this.waiting = setTimeout(() => this.show(win), PAINT_TIMEOUT)
  }

  sendScene(): void {
    const scene = this.hooks.scene()
    if (!scene || !this.isReady) return
    const insets = insetsOf(screen.getPrimaryDisplay())
    this.sentInsets = JSON.stringify(insets)
    this.send(CHANNELS.wallScene, { ...scene, insets, resting: this.resting } satisfies WallScene)
  }

  send(channel: string, value: unknown): void {
    if (this.win && !this.win.isDestroyed()) this.win.webContents.send(channel, value)
  }

  isFrom(sender: Electron.WebContents): boolean {
    return this.win !== null && !this.win.isDestroyed() && this.win.webContents === sender
  }

  private show(win: BrowserWindow): void {
    if (this.win !== win || this.isShown) return
    this.isShown = true
    win.showInactive()
    if (this.waiting) clearTimeout(this.waiting)
    this.waiting = null
    this.checking = setInterval(() => this.check(win), CHECK_INTERVAL)
  }

  /** 画面を替えたときに合わせ直し、すっかり隠れていれば休ませる。 */
  private check(win: BrowserWindow): void {
    if (this.win !== win || win.isDestroyed()) return
    const display = screen.getPrimaryDisplay()
    const place = JSON.stringify(display.bounds)
    if (place !== this.fitted) {
      this.fitted = place
      win.setBounds(display.bounds)
    }
    const resting = this.locked || this.isHidden(display)
    if (resting === this.resting && this.sentInsets === JSON.stringify(insetsOf(display))) return
    this.resting = resting
    this.sendScene()
  }

  private isHidden({ workArea }: Display): boolean {
    try {
      const view = (this.opened ??= openScreen())
      if (view.isAsleep()) return true
      const windows = view.windows()
      // メニューバーとDockの後ろは、いつも少しだけ見えているので、調べない
      return isCovered(workArea, (x, y) => !isInside(windows, x, y))
    } catch (error) {
      console.error('壁紙が隠れているかを調べられない:', error)
      return false
    }
  }
}

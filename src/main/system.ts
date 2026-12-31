import type { BrowserWindow, BrowserWindowConstructorOptions } from 'electron'
import type { DiskHealth } from '../shared/disk'
import type { Platform } from '../shared/platform'
import type { DiskReader } from './pc/disks'
import type { HeatReading, Sources } from './pc/monitor'
import type { ProcessSources } from './pc/processes'
import type { Stage } from './wall/keeper'
import type { WallHooks } from './wall/window'
import { mac } from './mac'
import { windows } from './windows'

/** 壁紙用の窓。 */
export interface WallScreen extends Stage {
  /** 画面から、受け取る準備ができたと知らせてきた。 */
  ready(): void
  /** 映すものを知らせる。 */
  sendScene(): void
  send(channel: string, value: unknown): void
  isFrom(sender: Electron.WebContents): boolean
}

/**
 * OSごとに違う処理の入口。アプリの本体は、どのOSで動いているかを調べずに、ここを通して使う。
 * 別のプログラムとして動く、ドライブの走査(city/worker.ts)と、機器を探すコマンド(scan/commands.ts)は、
 * それぞれの入口で選ぶ。
 */
export interface System {
  readonly platform: Platform
  /** アプリの用意ができる前に、1度だけ呼ぶ。 */
  prepare(): void
  /** アプリの用意ができたときに、1度だけ呼ぶ。openWindowは、操作する窓を前に出す。 */
  ready(openWindow: () => void): void
  /** 窓を出さずに、アイコンだけで始めるか。用意ができてから尋ねる。 */
  startsHidden(): boolean
  /** 使っている部品のライセンスの、ファイルの名前。 */
  readonly notices: string
  /** もう1つ開かれようとしたときに、今の窓を前に出すか。argsは、開かれようとしたほうの引数。 */
  wantsWindow(args: readonly string[]): boolean
  /** OSと一緒に始めるか。 */
  isAutoStart(): boolean
  setAutoStart(on: boolean): void

  /** 操作する窓を作るときに足す設定。 */
  readonly windowOptions: BrowserWindowConstructorOptions
  /** 作ったすべての窓に、すぐに行うこと。 */
  dress(win: BrowserWindow): void
  /** 操作する窓を開いた。最小化のほかに、隠したり出したりする方法があれば、その知らせも伝える。 */
  windowOpened(win: BrowserWindow, onHide: () => void, onShow: () => void): void
  /** 前に出す前に呼ぶ。最小化のほかの方法で隠れていれば、見えるようにする。 */
  reveal(win: BrowserWindow): void
  /** 操作する窓がなくなったか、出さずに始めた。終わる途中では呼ばない。 */
  windowClosed(): void

  readonly tray: {
    /** folderは、アイコンの画像の置き場所。 */
    image(folder: string, health: DiskHealth | null): string
    /** アイコンを押したら、窓を開くか。開かなければ、メニューが出る。 */
    readonly opensOnClick: boolean
  }

  openSources(): Sources
  /** 管理者権限の補助プログラムの場所。使わなければnull。 */
  readonly helper: string | null
  /** 許可なしで読める温度。補助プログラムで読むなら、null。 */
  readonly readSensors: (() => HeatReading | null) | null
  /** ownPidsは、このアプリのプロセスの番号。 */
  processSources(localDrives: ProcessSources['localDrives'], ownPids: ProcessSources['ownPids']): ProcessSources
  openDisks(): DiskReader
  /** OSの入っているドライブの名前。ディスクの欄で、最初に出す。 */
  systemDrive(): string
  /** ドライブの、走査を始める場所。 */
  rootOf(drive: string): string

  /** 動く壁紙を出せるOSか。 */
  canShowWall(): boolean
  createWall(hooks: WallHooks): WallScreen
  /** 電池で動いているかを調べる口。 */
  openPowerCheck(): () => boolean
}

export const system: System = process.platform === 'darwin' ? mac : windows

import type { CityStart, CityUpdate } from './city'
import type { MarkedDisk } from './disk'
import type { Network } from './network'
import type { CaseConfig, PcMetrics } from './pc'
import type { Platform } from './platform'
import type { AppPlace, ProcessDetail, ProcessUpdate } from './processes'
import type { SavedNetwork } from './saved'
import type { ScannedDevice, ScanResult } from './scan-result'
import type { ViewSettings } from './view'
import type { WallScene, WallSettings, WallState } from './wallpaper'

export const CHANNELS = {
  loadSample: 'sample:load',
  hasConsent: 'consent:get',
  giveConsent: 'consent:give',
  listTargets: 'scan:targets',
  startScan: 'scan:start',
  scanUpdate: 'scan:update',
  loadSaved: 'saved:load',
  save: 'saved:save',
  saveExport: 'export:save',
  pcMetrics: 'pc:metrics',
  disks: 'pc:disks',
  watchDisks: 'pc:watch-disks',
  loadCase: 'pc:load-case',
  saveCase: 'pc:save-case',
  showPc: 'pc:show',
  startCity: 'city:start',
  stopCity: 'city:stop',
  cityUpdate: 'city:update',
  startProcesses: 'processes:start',
  stopProcesses: 'processes:stop',
  processUpdate: 'processes:update',
  describeProcesses: 'processes:describe',
  loadView: 'app:load-view',
  saveView: 'app:save-view',
  startSensors: 'sensors:start',
  stopSensors: 'sensors:stop',
  sensorsLost: 'sensors:lost',
  isMeasuring: 'sensors:running',
  openDriverSite: 'sensors:open-driver-site',
  openProjectSite: 'app:open-project-site',
  getAutoStart: 'app:get-auto-start',
  setAutoStart: 'app:set-auto-start',
  loadNotices: 'app:notices',
  loadWall: 'wall:load',
  changeWall: 'wall:change',
  seeWallFailure: 'wall:seen',
  wallState: 'wall:state',
  wallReady: 'wall:ready',
  wallScene: 'wall:scene'
} as const

/** 温度の読み取りを始めた結果。no-driver=PawnIOがない、denied=許可されなかった。 */
export type SensorStatus = 'running' | 'no-driver' | 'denied' | 'failed'

export const EXPORT_FORMATS = ['png', 'webm'] as const
export type ExportFormat = (typeof EXPORT_FORMATS)[number]

/** 選べるネットワーク。 */
export interface TargetSummary {
  /** スキャンを始めるときに渡す印。IPや範囲を自由に指定することはできない。 */
  id: string
  interfaceName: string
  /** つながっている範囲。 */
  subnet: string
  /** そのうち、スキャンする範囲。 */
  range: string
  narrowed: boolean
  gateway: string | null
}

/** レンダラーから使える機能のすべて。window.rigorama として公開する。 */
export interface RigoramaApi {
  readonly platform: Platform
  loadSample(): Promise<Network>
  hasConsent(): Promise<boolean>
  giveConsent(): Promise<void>
  listTargets(): Promise<TargetSummary[]>
  /** 同意の前や、別のスキャンの途中では失敗する。 */
  startScan(targetId: string): Promise<ScanResult>
  /** スキャンの途中経過を受け取る。 */
  onScanUpdate(listener: (devices: ScannedDevice[]) => void): void
  /** 直した内容。keyはnetworkKeyで作る。 */
  loadSaved(key: string): Promise<SavedNetwork>
  save(key: string, saved: SavedNetwork): Promise<void>
  /** 保存先を本人に選んでもらい、書き出す。取りやめたらfalse。 */
  saveExport(format: ExportFormat, data: Uint8Array): Promise<boolean>
  /** このPCの稼働状況を、1秒ごとに受け取る。 */
  onPcMetrics(listener: (metrics: PcMetrics) => void): void
  /** このPCのディスクの状態を、変わるたびに受け取る。 */
  onDisks(listener: (disks: MarkedDisk[]) => void): void
  /** ディスクの通知が押されたので、PCの画面を見せてほしいとき。 */
  onShowPc(listener: () => void): void
  /**
   * ドライブを走査し、街として見せる。volumeIdは、onDisksで受け取った印。
   * 休止しているディスクは、起こしてよいと本人が答えたときだけ、wakeをtrueにする。
   */
  startCity(volumeId: string, wake: boolean): Promise<CityStart>
  stopCity(): Promise<void>
  /** 走査の途中経過と結果を受け取る。 */
  onCityUpdate(listener: (update: CityUpdate) => void): void
  /** 動いているプロセスを、1秒ごとに読み始める。初めの1回分を返す。placeは、見せる場所。 */
  startProcesses(place: AppPlace): Promise<ProcessUpdate>
  stopProcesses(): Promise<void>
  onProcessUpdate(listener: (update: ProcessUpdate) => void): void
  /** 選んだ魚や木の説明文、会社名、サービス。idsは、ProcessStatusで受け取った印。 */
  describeProcesses(ids: number[]): Promise<ProcessDetail>
  /** ケースの中の構成。 */
  loadCase(): Promise<CaseConfig>
  saveCase(config: CaseConfig): Promise<void>
  /** 画面の設定。 */
  loadView(): Promise<ViewSettings>
  saveView(view: ViewSettings): Promise<void>
  /** 温度とファンの読み取りを始める。Windowsの許可画面が出る。 */
  startSensors(): Promise<SensorStatus>
  stopSensors(): Promise<void>
  /** 今、読み取っているか。壁紙のために、窓を閉じても続けていることがある。 */
  isMeasuring(): Promise<boolean>
  /** 読み取りが、止めていないのに終わったとき。 */
  onSensorsLost(listener: () => void): void
  /** PawnIOの公式サイトを、いつものブラウザーで開く。 */
  openDriverSite(): Promise<void>
  /** Rigoramaのページを、いつものブラウザーで開く。 */
  openProjectSite(): Promise<void>
  /** Windowsと一緒に始まるか。Windowsの設定でオフにされていれば、false。 */
  getAutoStart(): Promise<boolean>
  /** 変えた後の、実際の状態を返す。 */
  setAutoStart(on: boolean): Promise<boolean>
  /** 使っている部品のライセンス。 */
  loadNotices(): Promise<string>
  /** 壁紙の設定と、今の様子。 */
  loadWall(): Promise<WallState>
  /** 変えるものだけを渡す。結果は、onWallで届く。 */
  changeWall(change: Partial<WallSettings>): Promise<void>
  onWall(listener: (state: WallState) => void): void
  /** 壁紙を出せなかったことを、本人に伝えた。 */
  seeWallFailure(): Promise<void>
}

/** 壁紙用の窓から使える機能のすべて。window.rigorama として公開する。受け取るだけで、本体には何も頼めない。 */
export interface WallApi {
  readonly platform: Platform
  /** 映すものを受け取る。これを呼ぶと、値も届き始める。 */
  onScene(listener: (scene: WallScene) => void): void
  onPcMetrics(listener: (metrics: PcMetrics) => void): void
  onProcessUpdate(listener: (update: ProcessUpdate) => void): void
}

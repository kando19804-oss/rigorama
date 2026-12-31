import './threads'
import { readFile, writeFile } from 'node:fs/promises'
import { release } from 'node:os'
import { join } from 'node:path'
import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  Notification,
  session,
  shell,
  utilityProcess,
  type BrowserWindowConstructorOptions,
  type IpcMainInvokeEvent
} from 'electron'
import { APP_ID, APP_NAME, TOAST_ID } from '../shared/app'
import { CHANNELS, type ExportFormat } from '../shared/ipc'
import { parseNetwork } from '../shared/network'
import { DEFAULT_CASE, parseCaseConfig, type CaseConfig } from '../shared/pc'
import { APP_PLACES, type ProcessUpdate } from '../shared/processes'
import { bool, oneOf, record } from '../shared/validate'
import { DEFAULT_VIEW, parseViewSettings } from '../shared/view'
import { DEFAULT_WALL, parseWallSettings, showsApps } from '../shared/wallpaper'
import type { WalkReport } from './city/worker'
import { CityService, type LaunchWalk } from './city-service'
import { Consent } from './consent'
import { DiskAlerts, type Alert } from './disk-alerts'
import { saveExport } from './export-file'
import { JsonFile } from './json-file'
import { isDiskWaiting } from './pc/disk-io'
import { DiskMonitor } from './pc/disks'
import { PcMonitor } from './pc/monitor'
import { ProcessMonitor, processSources } from './pc/processes'
import { launchHelper, SensorHelper } from './pc/sensors'
import { readingFor, type Viewers } from './reading'
import { SavedStore } from './saved-store'
import { ScanService } from './scan-service'
import { createVendorLookup } from './scan/mac'
import { findTargets, scan } from './scan/scan'
import { TrayIcon } from './tray'
import { WallKeeper } from './wall/keeper'
import { openPowerCheck } from './wall/power'
import { WallWindow } from './wall/window'

/** 開発中だけ使う、画面を配るサーバー。 */
const DEV_URL = app.isPackaged ? undefined : process.env.ELECTRON_RENDERER_URL

const dataFolder = join(app.getAppPath(), 'data')
const readData = (file: string): Promise<string> => readFile(join(dataFolder, file), 'utf8')

const DRIVER_SITE = 'https://pawnio.eu/'
const PROJECT_SITE = 'https://github.com/kando19804-oss/rigorama'

/** 窓を出さずに、アイコンだけで始める印。Windowsと一緒に始まるときに付く。 */
const HIDDEN = '--hidden'
/** Windowsの起動を遅くしないように、一緒に始まったときは、ディスクを読むのを少し待つ(ミリ秒)。 */
const HIDDEN_START_WAIT = 60_000
/** 同じく、壁紙を出すのを待つ時間(ミリ秒)。 */
const HIDDEN_WALL_WAIT = 10_000
/** 電池で動いているかを確かめる間隔(ミリ秒)。 */
const POWER_INTERVAL = 3000
/** 壁紙を出せる、いちばん古いWindowsの番号。Windows 11の24H2。 */
const WALL_BUILD = 26100

const LOGIN_ITEM = {
  path: process.execPath,
  args: app.isPackaged ? [HIDDEN] : [app.getAppPath(), HIDDEN]
}

/** 管理者権限が要る値だけを読む、別のプログラム。 */
const helperPath = app.isPackaged
  ? join(process.resourcesPath, 'helper', 'Rigorama.Sensors.exe')
  : join(app.getAppPath(), 'helper/bin/Release/net48/win-x64/Rigorama.Sensors.exe')

/** 画面を操作する窓。壁紙用の窓は、含めない。 */
let mainWindow: BrowserWindow | null = null
/** 値を見ている相手。 */
const viewers: Viewers = { window: 'closed', place: null, wall: null }

/** 開いている窓に知らせる。値を読んでいる間に、閉じられていることもある。 */
function notify(channel: string, ...args: unknown[]): void {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(channel, ...args)
}

const sensors = new SensorHelper(launchHelper(helperPath), () => notify(CHANNELS.sensorsLost))
const monitor = new PcMonitor(
  (metrics) => {
    if (viewers.window === 'shown') notify(CHANNELS.pcMetrics, metrics)
    if (viewers.wall === 'pc') wall?.send(CHANNELS.pcMetrics, metrics)
  },
  () => sensors.read()
)
const processes = new ProcessMonitor(
  sendProcesses,
  processSources(
    () => disks.localDrives(),
    () => new Set(app.getAppMetrics().map(({ pid }) => pid))
  )
)

function sendProcesses(update: ProcessUpdate): void {
  if (viewers.window === 'shown' && viewers.place) notify(CHANNELS.processUpdate, update)
  if (showsApps(viewers.wall)) wall?.send(CHANNELS.processUpdate, update)
}

/** 窓か壁紙が見ているものだけを読む。見る相手が変わるたびに呼ぶ。 */
function adjustReading(change: Partial<Viewers>): void {
  Object.assign(viewers, change)
  const reading = readingFor(viewers)
  if (reading.metrics) monitor.start()
  else monitor.stop()
  processes.watchAges(reading.ages)
  processes.watchGpu(reading.gpu)
  if (reading.processes === 'off') processes.stop()
  else if (reading.processes === 'paused') processes.pause()
  else if (processes.isOpen) processes.resume()
  else sendProcesses(processes.join())
  if (!reading.sensors) sensors.stop()
}
const alerts = new DiskAlerts(showNotification)

const launchWalk: LaunchWalk = (request, onReport, onExit) => {
  const child = utilityProcess.fork(join(__dirname, 'city.js'), [], {
    serviceName: `${APP_NAME} ディスクの街`
  })
  child.on('message', (report: WalkReport) => onReport(report))
  child.on('exit', onExit)
  // 動き出す前はkillが効かない。その間に止められたら、調べさせずに終わらせる
  let stopped = false
  child.once('spawn', () => {
    if (stopped) child.kill()
    else child.postMessage(request)
  })
  return () => {
    stopped = true
    child.kill()
  }
}
const cities = new CityService(launchWalk, () => disks.localDrives())

const disks = new DiskMonitor(({ all, shown, located }) => {
  if (shown) notify(CHANNELS.disks, cities.mark(shown))
  tray?.update(all)
  if (located) alerts.check(all) // 通知にはドライブ名を書くので、分かるまで待つ
})

const consent = new Consent(join(app.getPath('userData'), 'consent.json'))
const scans = new ScanService({
  hasConsent: () => consent.given(),
  findTargets,
  scan: async (target, onUpdate, signal) =>
    scan(target, createVendorLookup(await readData('oui.txt')), onUpdate, signal)
})

const savedStore = new SavedStore(join(app.getPath('userData'), 'networks.json'))
const caseFile = new JsonFile(join(app.getPath('userData'), 'case.json'), parseCaseConfig)
const viewFile = new JsonFile(join(app.getPath('userData'), 'view.json'), parseViewSettings)
/** 窓を閉じても動き続けることを、もう知らせたか。 */
const residentFile = new JsonFile(join(app.getPath('userData'), 'resident.json'), (data) =>
  bool(record(data, 'resident').told, 'resident.told')
)
const wallFile = new JsonFile(join(app.getPath('userData'), 'wallpaper.json'), parseWallSettings)

/** 見た目だけの設定なので、読めなくてもアプリは使えるようにする。 */
async function readSettings<T>(file: JsonFile<T>, usual: T, name: string): Promise<T> {
  const settings = await file.read().catch((error: unknown) => {
    console.error(`${name}を読めない:`, error)
    return null
  })
  return settings ?? usual
}
const readCase = (): Promise<CaseConfig> => readSettings(caseFile, DEFAULT_CASE, 'ケースの構成')

/** 壁紙に映す、ケースの構成。 */
let shownCase = DEFAULT_CASE
/** 壁紙用の窓。アプリの準備ができるまではnull。 */
let wall: WallWindow | null = null
const walls = new WallKeeper(
  Number(release().split('.')[2]) >= WALL_BUILD,
  { open: () => wall?.open(), close: () => wall?.close() },
  (settings) =>
    void wallFile.write(settings).catch((error: unknown) => console.error('壁紙の設定を保存できない:', error)),
  showWall
)

/** 壁紙の設定か、出しているものが変わった。 */
function showWall(): void {
  const { active, state } = walls
  adjustReading({ wall: active })
  tray?.setWall(state.kind !== null)
  notify(CHANNELS.wallState, state)
  wall?.sendScene() // だめなら、もう一度ここに来る
}

/** 電池で動いているかを、壁紙に反映する。 */
let checkPower = (): void => {}
/** 前に選んだ壁紙の設定を読み終えたら、済む。 */
let wallLoaded: Promise<void> = Promise.resolve()

async function startWall(wait: number): Promise<void> {
  wall = new WallWindow({
    create: (options) => createGuarded(options, 'wall'),
    scene: () => {
      const { active, settings } = walls
      return active && { kind: active, masked: settings.masked, order: settings.order, config: shownCase }
    },
    onReady: () => {
      if (showsApps(viewers.wall) && processes.latest) wall?.send(CHANNELS.processUpdate, processes.latest)
    },
    onLost: () => walls.lost()
  })
  const isOnBattery = openPowerCheck()
  checkPower = () => walls.setBattery(isOnBattery())
  checkPower()
  setInterval(() => {
    if (walls.state.kind) checkPower()
  }, POWER_INTERVAL)
  const [config, settings] = await Promise.all([readCase(), readSettings(wallFile, DEFAULT_WALL, '壁紙の設定')])
  shownCase = config
  if (!quitting) walls.begin(settings, wait)
}

/** 書いている途中の、画像や動画。保存先を選んでいる間は含めない。 */
const exporting = new Set<Promise<void>>()

async function writeExport(path: string, data: Uint8Array): Promise<void> {
  const writing = writeFile(path, data)
  exporting.add(writing)
  try {
    await writing
  } finally {
    exporting.delete(writing)
  }
}

let tray: TrayIcon | null = null
/** アプリを終える途中か。 */
let quitting = false

/** Windowsの通知。片付けられると、押されたことが分からなくなるので、押されるまで持っておく。 */
const notifications = new Set<Notification>()

function showNotification({ title, body }: Alert, onFailed: () => void): void {
  const notification = new Notification({ title, body })
  notifications.add(notification)
  notification.on('click', () => {
    notifications.delete(notification)
    openWindow()
    notify(CHANNELS.showPc)
  })
  notification.on('failed', (_event, error) => {
    console.error('通知を出せない:', error)
    notifications.delete(notification)
    onFailed()
  })
  notification.show()
}

/** 初めて窓を閉じたときだけ、動き続けていることを知らせる。 */
async function tellResident(): Promise<void> {
  // 記録を読めなければ、まだ知らせていないことにする
  if (await residentFile.read().catch(() => null)) return
  const remember = (told: boolean): void =>
    void residentFile
      .write({ told })
      .catch((error: unknown) => console.error('知らせたことを記録できない:', error))
  showNotification(
    {
      title: `${APP_NAME}は動き続けています`,
      body: 'ディスクに異常があれば知らせます。終わらせるには、画面右下のアイコンを右クリックして「終了」を選びます。'
    },
    () => remember(false) // 次に閉じたときに、もう一度試す
  )
  remember(true)
}

/** 通知領域のアイコンの、「壁紙をやめる」。 */
const endWall = (): void => walls.change({ ...walls.settings, kind: null })

const startsWithWindows = (): boolean =>
  app.getLoginItemSettings(LOGIN_ITEM).executableWillLaunchAtLogin

/** 操作する窓からの頼みだけを受ける。壁紙用の窓からは、値と設定を受け取ること以外、何も頼めない。 */
const isFromMain = (sender: Electron.WebContents): boolean =>
  mainWindow !== null && !mainWindow.isDestroyed() && mainWindow.webContents === sender

function handle(channel: string, answer: (event: IpcMainInvokeEvent, ...args: unknown[]) => unknown): void {
  ipcMain.handle(channel, (event, ...args: unknown[]) => {
    if (!isFromMain(event.sender)) throw new Error(`この窓からは頼めない: ${channel}`)
    return answer(event, ...args)
  })
}

function registerHandlers(): void {
  handle(CHANNELS.loadSample, async () =>
    parseNetwork(JSON.parse(await readData('sample-network.json')))
  )
  handle(CHANNELS.hasConsent, () => consent.given())
  handle(CHANNELS.giveConsent, () => consent.give())
  handle(CHANNELS.loadSaved, (_event, key: unknown) => savedStore.load(key))
  handle(CHANNELS.save, (_event, key: unknown, data: unknown) => savedStore.save(key, data))
  handle(CHANNELS.loadCase, readCase)
  handle(CHANNELS.saveCase, (_event, input: unknown) => {
    const config = parseCaseConfig(input)
    shownCase = config
    wall?.sendScene()
    return caseFile.write(config)
  })
  handle(CHANNELS.loadView, () => readSettings(viewFile, DEFAULT_VIEW, '画面の設定'))
  handle(CHANNELS.saveView, (_event, view: unknown) =>
    viewFile.write(parseViewSettings(view))
  )
  ipcMain.on(CHANNELS.watchDisks, ({ sender }) => {
    if (isFromMain(sender)) disks.announce()
  })
  handle(CHANNELS.startCity, (event, volumeId: unknown, wake: unknown) =>
    cities.start(volumeId, wake, (update) => {
      if (!event.sender.isDestroyed()) event.sender.send(CHANNELS.cityUpdate, update)
    })
  )
  handle(CHANNELS.stopCity, () => cities.stop())
  handle(CHANNELS.startProcesses, (_event, place: unknown) => {
    viewers.place = oneOf(place, APP_PLACES, 'place')
    const reading = readingFor(viewers)
    processes.watchAges(reading.ages)
    processes.watchGpu(reading.gpu)
    const first = processes.join()
    if (reading.processes === 'paused') processes.pause() // 押した直後に、窓が最小化された
    return first
  })
  handle(CHANNELS.stopProcesses, () => adjustReading({ place: null }))
  handle(CHANNELS.describeProcesses, (_event, ids: unknown) => processes.describe(ids))
  handle(CHANNELS.startSensors, () => sensors.start())
  handle(CHANNELS.stopSensors, () => sensors.stop())
  handle(CHANNELS.isMeasuring, () => sensors.running)
  handle(CHANNELS.loadNotices, () => readData('third-party-notices.txt'))
  handle(CHANNELS.openDriverSite, () => shell.openExternal(DRIVER_SITE))
  handle(CHANNELS.openProjectSite, () => shell.openExternal(PROJECT_SITE))
  handle(CHANNELS.saveExport, (event, format: unknown, data: unknown) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    const choose = (known: ExportFormat, fileName: string): Promise<string | null> =>
      choosePath(win, known, fileName)
    return saveExport(format, data, choose, writeExport)
  })
  handle(CHANNELS.getAutoStart, startsWithWindows)
  handle(CHANNELS.setAutoStart, (_event, on: unknown) => {
    app.setLoginItemSettings({ openAtLogin: bool(on, 'on'), name: APP_ID, ...LOGIN_ITEM })
    return startsWithWindows()
  })
  handle(CHANNELS.listTargets, () => scans.listTargets())
  handle(CHANNELS.startScan, (event, targetId: unknown) =>
    scans.start(targetId, (devices) => {
      // スキャンの途中で画面が閉じられていることがある
      if (!event.sender.isDestroyed()) event.sender.send(CHANNELS.scanUpdate, devices)
    })
  )
  handle(CHANNELS.loadWall, async () => {
    await wallLoaded
    return walls.state
  })
  handle(CHANNELS.changeWall, (_event, change: unknown) => {
    checkPower() // 選んでいない間は、確かめていない
    walls.change(parseWallSettings({ ...walls.settings, ...record(change, 'wall') }))
  })
  handle(CHANNELS.seeWallFailure, () => walls.seen())
  ipcMain.on(CHANNELS.wallReady, ({ sender }) => {
    if (wall?.isFrom(sender)) wall.ready()
  })
}

const FORMAT_NAMES: Record<ExportFormat, string> = { png: 'PNG画像', webm: 'WebM動画' }

async function choosePath(
  win: BrowserWindow | null,
  format: ExportFormat,
  fileName: string
): Promise<string | null> {
  const options = {
    defaultPath: join(app.getPath(format === 'png' ? 'pictures' : 'videos'), fileName),
    filters: [{ name: FORMAT_NAMES[format], extensions: [format] }]
  }
  const result = await (win ? dialog.showSaveDialog(win, options) : dialog.showSaveDialog(options))
  return result.canceled ? null : result.filePath
}

/** アプリ自身のファイルか、開発用のサーバーか。file://機器名/ は、共有フォルダーへの通信になる。 */
function isLocal({ protocol, host }: URL): boolean {
  if (protocol === 'devtools:' || (DEV_URL && host === new URL(DEV_URL).host)) return true
  return ['file:', 'data:', 'blob:'].includes(protocol) && !host
}

/** 窓を前に出す。閉じていれば開く。 */
function openWindow(): void {
  if (quitting) return
  const win = mainWindow
  if (!win) return createWindow()
  if (win.isMinimized()) win.restore()
  win.focus()
}

/** 窓を開く前に呼ぶ。隠して始めたときに呼ぶと、画面用のプロセスが動き出し、メモリーを余分に使う。 */
function lockSession(): void {
  // カメラ、位置情報などの権限は使わないので、すべて断る
  session.defaultSession.setPermissionRequestHandler((_wc, _permission, done) => done(false))
  session.defaultSession.setPermissionCheckHandler(() => false)
  // 画面からは通信させない。スキャンはこちら側で行う
  session.defaultSession.webRequest.onBeforeRequest(({ url }, done) => {
    done({ cancel: !isLocal(new URL(url)) })
  })
}

/** 決まった画面だけを読み込み、守りをすべて付けた窓を作る。pageは、画面と、本体との橋渡しの名前。 */
function createGuarded(options: BrowserWindowConstructorOptions, page: 'index' | 'wall'): BrowserWindow {
  lockSession()
  const win = new BrowserWindow({
    ...options,
    backgroundColor: '#07151a',
    webPreferences: {
      ...options.webPreferences,
      preload: join(__dirname, `../preload/${page}.js`),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false
    }
  })
  if (app.isPackaged) win.removeMenu()

  // WebRTCは使わない。下のonBeforeRequestを通らないので、外と直接やり取りできないようにしておく
  win.webContents.setWebRTCIPHandlingPolicy('disable_non_proxied_udp')
  // この画面から別のページや新しいウィンドウは開かせない
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', (event) => {
    if (event.url !== win.webContents.getURL()) event.preventDefault()
  })
  if (DEV_URL) void win.loadURL(`${DEV_URL}/${page}.html`)
  else void win.loadFile(join(__dirname, `../renderer/${page}.html`))
  return win
}

function createWindow(): void {
  const win = createGuarded(
    {
      title: APP_NAME,
      width: 1280,
      height: 800,
      minWidth: 480,
      minHeight: 560,
      show: false,
      autoHideMenuBar: true
    },
    'index'
  )
  mainWindow = win
  win.once('ready-to-show', () => win.show())

  // 窓が見えない間は、ディスクの健康状態と、壁紙に映すものだけを読む
  const startReading = (): void => {
    adjustReading({ window: 'shown' })
    disks.start('detail')
  }
  const stopReading = (window: 'hidden' | 'closed'): void => {
    adjustReading({ window })
    disks.start('health')
  }
  win.webContents.on('did-finish-load', () => {
    viewers.place = null // 読み込み直すと、水槽も森も閉じている
    startReading()
  })
  win.on('minimize', () => stopReading('hidden'))
  win.on('restore', startReading)
  // Windowsの終了のほか、ほかのインストーラーが、アプリを閉じるように頼んできたときにも届く
  win.on('session-end', () => app.quit())
  win.on('closed', () => {
    mainWindow = null
    viewers.place = null
    stopReading('closed')
    scans.cancel()
    cities.stop()
    if (!quitting) void tellResident()
  })
}

app.setAppUserModelId(APP_ID)
app.setToastActivatorCLSID(TOAST_ID)

// 2つ同時に動くと、直した内容を互いに上書きしてしまう。2つ目は開かず、今の窓を前に出す
if (!app.requestSingleInstanceLock()) app.quit()
app.on('second-instance', (_event, args) => {
  if (!args.includes(HIDDEN)) void app.whenReady().then(openWindow)
})

void app.whenReady().then(() => {
  if (!app.hasSingleInstanceLock()) return

  registerHandlers()
  tray = new TrayIcon(dataFolder, { open: openWindow, endWall, quit: () => app.quit() })
  const isHidden = process.argv.includes(HIDDEN)
  wallLoaded = startWall(isHidden ? HIDDEN_WALL_WAIT : 0).catch((error: unknown) =>
    console.error('壁紙の準備ができない:', error)
  )
  if (isHidden) disks.start('health', HIDDEN_START_WAIT)
  else openWindow()
})

// 窓を閉じても、アイコンを残して動き続ける。ここで何か受け取らないと、アプリが終わる
app.on('window-all-closed', () => {})

app.on('before-quit', () => {
  quitting = true
  cities.stop()
  walls.end()
})

let written = false
app.on('will-quit', (event) => {
  if (written) return
  tray?.destroy()
  // 直した直後や、動画を保存している途中でも、書き終えてから終わる
  event.preventDefault()
  const files = [savedStore, caseFile, viewFile, residentFile, wallFile]
  const writing = [...files.map((file) => file.idle()), ...exporting]
  void Promise.allSettled(writing).then(() => {
    written = true
    setImmediate(() => app.quit()) // このイベントが済む前に呼ぶと、無視されて終わらない
  })
})

app.on('quit', () => {
  // ディスクの返事を待っている読み取りがあると、返事が来るまで終われず、その間は開き直せない
  if (disks.stuck || isDiskWaiting()) process.kill(process.pid)
})

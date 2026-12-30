import './threads'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  Notification,
  session,
  shell,
  utilityProcess
} from 'electron'
import { APP_ID, APP_NAME, TOAST_ID } from '../shared/app'
import { CHANNELS, type ExportFormat } from '../shared/ipc'
import { parseNetwork } from '../shared/network'
import { DEFAULT_CASE, parseCaseConfig } from '../shared/pc'
import { bool, record } from '../shared/validate'
import { DEFAULT_VIEW, parseViewSettings } from '../shared/view'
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
import { SavedStore } from './saved-store'
import { ScanService } from './scan-service'
import { createVendorLookup } from './scan/mac'
import { findTargets, scan } from './scan/scan'
import { TrayIcon } from './tray'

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

const LOGIN_ITEM = {
  path: process.execPath,
  args: app.isPackaged ? [HIDDEN] : [app.getAppPath(), HIDDEN]
}

/** 管理者権限が要る値だけを読む、別のプログラム。 */
const helperPath = app.isPackaged
  ? join(process.resourcesPath, 'helper', 'Rigorama.Sensors.exe')
  : join(app.getAppPath(), 'helper/bin/Release/net48/win-x64/Rigorama.Sensors.exe')

/** 開いている画面に知らせる。値を読んでいる間に、窓が閉じられていることもある。 */
function notify(channel: string, ...args: unknown[]): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send(channel, ...args)
  }
}

const sensors = new SensorHelper(launchHelper(helperPath), () => notify(CHANNELS.sensorsLost))
const monitor = new PcMonitor(
  (metrics) => notify(CHANNELS.pcMetrics, metrics),
  () => sensors.read()
)
const processes = new ProcessMonitor(
  (update) => notify(CHANNELS.processUpdate, update),
  processSources(() => disks.localDrives())
)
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

const startsWithWindows = (): boolean =>
  app.getLoginItemSettings(LOGIN_ITEM).executableWillLaunchAtLogin

function registerHandlers(): void {
  ipcMain.handle(CHANNELS.loadSample, async () =>
    parseNetwork(JSON.parse(await readData('sample-network.json')))
  )
  ipcMain.handle(CHANNELS.hasConsent, () => consent.given())
  ipcMain.handle(CHANNELS.giveConsent, () => consent.give())
  ipcMain.handle(CHANNELS.loadSaved, (_event, key: unknown) => savedStore.load(key))
  ipcMain.handle(CHANNELS.save, (_event, key: unknown, data: unknown) => savedStore.save(key, data))
  ipcMain.handle(CHANNELS.loadCase, async () => {
    // 見た目だけの設定なので、読めなくてもアプリは使えるようにする
    const config = await caseFile.read().catch((error: unknown) => {
      console.error('ケースの構成を読めない:', error)
      return null
    })
    return config ?? DEFAULT_CASE
  })
  ipcMain.handle(CHANNELS.saveCase, (_event, config: unknown) =>
    caseFile.write(parseCaseConfig(config))
  )
  ipcMain.handle(CHANNELS.loadView, async () => {
    const view = await viewFile.read().catch((error: unknown) => {
      console.error('画面の設定を読めない:', error)
      return null
    })
    return view ?? DEFAULT_VIEW
  })
  ipcMain.handle(CHANNELS.saveView, (_event, view: unknown) =>
    viewFile.write(parseViewSettings(view))
  )
  ipcMain.on(CHANNELS.watchDisks, () => disks.announce())
  ipcMain.handle(CHANNELS.startCity, (event, volumeId: unknown, wake: unknown) =>
    cities.start(volumeId, wake, (update) => {
      if (!event.sender.isDestroyed()) event.sender.send(CHANNELS.cityUpdate, update)
    })
  )
  ipcMain.handle(CHANNELS.stopCity, () => cities.stop())
  ipcMain.handle(CHANNELS.startProcesses, () => processes.start())
  ipcMain.handle(CHANNELS.stopProcesses, () => processes.stop())
  ipcMain.handle(CHANNELS.describeProcesses, (_event, ids: unknown) => processes.describe(ids))
  ipcMain.handle(CHANNELS.startSensors, () => sensors.start())
  ipcMain.handle(CHANNELS.stopSensors, () => sensors.stop())
  ipcMain.handle(CHANNELS.loadNotices, () => readData('third-party-notices.txt'))
  ipcMain.handle(CHANNELS.openDriverSite, () => shell.openExternal(DRIVER_SITE))
  ipcMain.handle(CHANNELS.openProjectSite, () => shell.openExternal(PROJECT_SITE))
  ipcMain.handle(CHANNELS.saveExport, (event, format: unknown, data: unknown) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    const choose = (known: ExportFormat, fileName: string): Promise<string | null> =>
      choosePath(win, known, fileName)
    return saveExport(format, data, choose, writeExport)
  })
  ipcMain.handle(CHANNELS.getAutoStart, startsWithWindows)
  ipcMain.handle(CHANNELS.setAutoStart, (_event, on: unknown) => {
    app.setLoginItemSettings({ openAtLogin: bool(on, 'on'), name: APP_ID, ...LOGIN_ITEM })
    return startsWithWindows()
  })
  ipcMain.handle(CHANNELS.listTargets, () => scans.listTargets())
  ipcMain.handle(CHANNELS.startScan, (event, targetId: unknown) =>
    scans.start(targetId, (devices) => {
      // スキャンの途中で画面が閉じられていることがある
      if (!event.sender.isDestroyed()) event.sender.send(CHANNELS.scanUpdate, devices)
    })
  )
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
  const [win] = BrowserWindow.getAllWindows()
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

function createWindow(): void {
  lockSession()
  const win = new BrowserWindow({
    title: APP_NAME,
    width: 1280,
    height: 800,
    minWidth: 480,
    minHeight: 560,
    show: false,
    backgroundColor: '#07151a',
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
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

  win.once('ready-to-show', () => win.show())

  // 窓が見えない間は、ディスクの健康状態だけを見張る
  const startReading = (): void => {
    monitor.start()
    processes.resume()
    disks.start('detail')
  }
  const stopReading = (): void => {
    monitor.stop()
    processes.pause()
    disks.start('health')
  }
  win.webContents.on('did-finish-load', () => {
    processes.stop() // 読み込み直すと、水槽は閉じている
    startReading()
  })
  win.on('minimize', stopReading)
  win.on('restore', startReading)
  // Windowsの終了のほか、ほかのインストーラーが、アプリを閉じるように頼んできたときにも届く
  win.on('session-end', () => app.quit())
  win.on('closed', () => {
    stopReading()
    sensors.stop()
    scans.cancel()
    cities.stop()
    processes.stop()
    if (!quitting) void tellResident()
  })

  if (DEV_URL) void win.loadURL(DEV_URL)
  else void win.loadFile(join(__dirname, '../renderer/index.html'))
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
  tray = new TrayIcon(dataFolder, { open: openWindow, quit: () => app.quit() })
  if (process.argv.includes(HIDDEN)) disks.start('health', HIDDEN_START_WAIT)
  else openWindow()
})

// 窓を閉じても、アイコンを残して動き続ける。ここで何か受け取らないと、アプリが終わる
app.on('window-all-closed', () => {})

app.on('before-quit', () => {
  quitting = true
  cities.stop()
})

let written = false
app.on('will-quit', (event) => {
  if (written) return
  tray?.destroy()
  // 直した直後や、動画を保存している途中でも、書き終えてから終わる
  event.preventDefault()
  const files = [savedStore, caseFile, viewFile, residentFile]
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

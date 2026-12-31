import { release } from 'node:os'
import { join } from 'node:path'
import { app } from 'electron'
import { APP_ID, TOAST_ID } from '../shared/app'
import { openDiskIo } from './pc/disk-io'
import { openWindowsDisks } from './pc/disks'
import { openSources } from './pc/monitor'
import { processSources } from './pc/processes'
import type { System } from './system'
import { openPowerCheck } from './wall/power'
import { WallWindow } from './wall/window'

/** 窓を出さずに、アイコンだけで始める印。Windowsと一緒に始まるときに付く。 */
const HIDDEN = '--hidden'
/** 壁紙を出せる、いちばん古いWindowsの番号。Windows 11の24H2。 */
const WALL_BUILD = 26100

const LOGIN_ITEM = {
  path: process.execPath,
  args: app.isPackaged ? [HIDDEN] : [app.getAppPath(), HIDDEN]
}

export const windows: System = {
  platform: 'windows',
  prepare() {
    app.setAppUserModelId(APP_ID)
    app.setToastActivatorCLSID(TOAST_ID)
  },
  ready() {},
  startsHidden: () => process.argv.includes(HIDDEN),
  notices: 'third-party-notices.txt',
  wantsWindow: (args) => !args.includes(HIDDEN),
  isAutoStart: () => app.getLoginItemSettings(LOGIN_ITEM).executableWillLaunchAtLogin,
  setAutoStart: (on) => app.setLoginItemSettings({ openAtLogin: on, name: APP_ID, ...LOGIN_ITEM }),

  windowOptions: { autoHideMenuBar: true },
  dress(win) {
    if (app.isPackaged) win.removeMenu()
  },
  windowOpened() {},
  reveal() {},
  windowClosed() {},

  tray: {
    image(folder, health) {
      const mark = health === 'caution' || health === 'bad' ? `-${health}` : ''
      return join(folder, `tray${mark}.ico`)
    },
    opensOnClick: true
  },

  openSources,
  helper: app.isPackaged
    ? join(process.resourcesPath, 'helper', 'Rigorama.Sensors.exe')
    : join(app.getAppPath(), 'helper/bin/Release/net48/win-x64/Rigorama.Sensors.exe'),
  readSensors: null,
  processSources,
  openDisks: () => openWindowsDisks(openDiskIo()),
  systemDrive: () => process.env.SystemDrive ?? 'C:',
  rootOf: (drive) => `${drive}\\`,

  canShowWall: () => Number(release().split('.')[2]) >= WALL_BUILD,
  createWall: (hooks) => new WallWindow(hooks),
  openPowerCheck
}

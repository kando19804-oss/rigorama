import { join } from 'node:path'
import { app, Menu } from 'electron'
import { APP_NAME } from '../../shared/app'
import type { MemoryUse } from '../../shared/pc'
import type { ProcessSources } from '../pc/processes'
import type { System } from '../system'
import { MAC_RULES } from './apps'
import { openDisks } from './disks'
import { readDrives } from './drives'
import { GpuShare } from './gpu-share'
import { openMemory } from './memory'
import { openPowerCheck } from './power'
import { ProcessTable } from './process-table'
import { openPrograms } from './programs'
import { readSignIn } from './sign-in'
import { openSources, readChip } from './sources'
import { MacWall } from './wall'

/** 印の形で見分ける。名前の最後がTemplateの画像は、メニューバーの明るさに合わせて、macOSが色を付ける。 */
const MARKS = { caution: 'Caution', bad: 'Bad' } as const

const NOTHING: ReadonlySet<number> = new Set()

let readMemory: (() => MemoryUse) | null = null

const processSources: System['processSources'] = (localDrives, ownPids): ProcessSources => {
  const table = new ProcessTable()
  return {
    rules: MAC_RULES,
    counters: () => table,
    programs: () => openPrograms((pid) => table.pathOf(pid)),
    // 固まっているかは、許可なしでは分からない
    hung: () => () => NOTHING,
    memory: () => (readMemory ??= openMemory())(),
    ages: () => table.ages(),
    signIn: readSignIn,
    gpu: () => new GpuShare(),
    ownPids,
    localDrives
  }
}

/** キーボードの決まった操作は、メニューに載っているものだけが効く。 */
function setMenu(openWindow: () => void): void {
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      {
        label: APP_NAME,
        submenu: [
          { label: `${APP_NAME}を開く`, accelerator: 'Command+O', click: openWindow },
          { role: 'close', visible: false },
          { role: 'minimize', visible: false },
          { role: 'hide', visible: false },
          { type: 'separator' },
          { label: '終了', accelerator: 'Command+Q', click: () => app.quit() }
        ]
      },
      {
        label: '編集',
        submenu: [
          { label: '取り消す', role: 'undo' },
          { label: 'やり直す', role: 'redo' },
          { type: 'separator' },
          { label: '切り取り', role: 'cut' },
          { label: 'コピー', role: 'copy' },
          { label: '貼り付け', role: 'paste' },
          { label: 'すべて選択', role: 'selectAll' }
        ]
      }
    ])
  )
}

export const mac: System = {
  platform: 'mac',
  prepare() {},
  ready(openWindow) {
    setMenu(openWindow)
    // Dockのアイコンが押されたか、もう一度開かれた
    app.on('activate', openWindow)
  },
  startsHidden: () => app.getLoginItemSettings().wasOpenedAtLogin,
  notices: 'third-party-notices-mac.txt',
  wantsWindow: () => true,
  isAutoStart: () => app.getLoginItemSettings().openAtLogin,
  setAutoStart: (openAtLogin) => app.setLoginItemSettings({ openAtLogin }),

  windowOptions: {},
  dress() {},
  windowOpened(win, onHide, onShow) {
    void app.dock?.show()
    win.on('hide', onHide)
    win.on('show', onShow)
  },
  reveal(win) {
    if (win.isVisible()) return
    app.show()
    win.show()
  },
  // メニューバーのアイコンだけにする
  windowClosed: () => app.dock?.hide(),

  tray: {
    image: (folder, health) =>
      join(folder, `tray${health === 'caution' || health === 'bad' ? MARKS[health] : ''}Template.png`),
    opensOnClick: false
  },

  openSources,
  helper: null,
  readSensors: readChip,
  processSources,
  openDisks,
  systemDrive() {
    try {
      return readDrives().find((drive) => drive.isStartup)?.name ?? ''
    } catch (error) {
      console.warn('起動ディスクの名前を読めない:', error)
      return ''
    }
  },
  rootOf(name) {
    const drive = readDrives().find((d) => d.name === name)
    if (!drive) throw new Error('選んだドライブがつながっていない')
    return drive.path
  },

  canShowWall: () => true,
  createWall: (hooks) => new MacWall(hooks),
  openPowerCheck
}

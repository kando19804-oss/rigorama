import { Menu, Tray } from 'electron'
import { APP_NAME } from '../shared/app'
import { worstHealth, type DiskStatus } from '../shared/disk'
import { healthSummary } from './disk-alerts'
import type { System } from './system'

interface Actions {
  open(): void
  endWall(): void
  quit(): void
}

/** 通知領域(タスクバーの右下)か、メニューバーのアイコン。 */
export class TrayIcon {
  private readonly tray: Tray
  private state = '読み取り中'
  private hasWall = false

  constructor(
    private readonly folder: string,
    private readonly look: System['tray'],
    private readonly actions: Actions
  ) {
    this.tray = new Tray(look.image(folder, null))
    if (look.opensOnClick) this.tray.on('click', actions.open)
    this.show()
  }

  update(disks: readonly DiskStatus[]): void {
    if (this.tray.isDestroyed()) return // 終わる途中でも、読み取りの結果は届く
    this.tray.setImage(this.look.image(this.folder, worstHealth(disks)))
    this.state = healthSummary(disks)
    this.show()
  }

  /** 壁紙を選んでいるか。 */
  setWall(on: boolean): void {
    if (on === this.hasWall || this.tray.isDestroyed()) return
    this.hasWall = on
    this.show()
  }

  /** 消さずに終わると、マウスを重ねるまでアイコンが残る。 */
  destroy(): void {
    this.tray.destroy()
  }

  private show(): void {
    const label = `ディスク: ${this.state}`
    this.tray.setToolTip(`${APP_NAME}\n${label}`)
    this.tray.setContextMenu(
      Menu.buildFromTemplate([
        { label: `${APP_NAME}を開く`, click: this.actions.open },
        ...(this.hasWall ? [{ label: '壁紙をやめる', click: this.actions.endWall }] : []),
        { label, enabled: false },
        { type: 'separator' },
        { label: '終了', click: this.actions.quit }
      ])
    )
  }
}

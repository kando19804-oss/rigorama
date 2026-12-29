import { join } from 'node:path'
import { Menu, Tray } from 'electron'
import { APP_NAME } from '../shared/app'
import { worstHealth, type DiskHealth, type DiskStatus } from '../shared/disk'
import { healthSummary } from './disk-alerts'

interface Actions {
  open(): void
  quit(): void
}

/** 通知領域(タスクバーの右下)のアイコン。 */
export class TrayIcon {
  private readonly tray: Tray

  constructor(
    private readonly folder: string,
    private readonly actions: Actions
  ) {
    this.tray = new Tray(this.image(null))
    this.tray.on('click', actions.open)
    this.show('読み取り中')
  }

  update(disks: readonly DiskStatus[]): void {
    if (this.tray.isDestroyed()) return // 終わる途中でも、読み取りの結果は届く
    this.tray.setImage(this.image(worstHealth(disks)))
    this.show(healthSummary(disks))
  }

  /** 消さずに終わると、マウスを重ねるまでアイコンが残る。 */
  destroy(): void {
    this.tray.destroy()
  }

  private image(health: DiskHealth | null): string {
    const mark = health === 'caution' || health === 'bad' ? `-${health}` : ''
    return join(this.folder, `tray${mark}.ico`)
  }

  private show(state: string): void {
    const label = `ディスク: ${state}`
    this.tray.setToolTip(`${APP_NAME}\n${label}`)
    this.tray.setContextMenu(
      Menu.buildFromTemplate([
        { label: `${APP_NAME}を開く`, click: this.actions.open },
        { label, enabled: false },
        { type: 'separator' },
        { label: '終了', click: this.actions.quit }
      ])
    )
  }
}

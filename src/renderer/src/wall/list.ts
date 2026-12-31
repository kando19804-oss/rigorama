import type { MemoryUse } from '../../../shared/pc'
import type { Order } from '../../../shared/wallpaper'
import { element } from '../dom'
import type { App } from '../tank/creature'
import { MemoryGauge } from '../tank/gauge'
import { sortApps } from '../tank/list'
import type { TankNames } from '../tank/names'
import { appRow, careRow, put, writeRow, type AppRow, type RowIcons } from '../tank/rows'
import type { Worry } from '../tank/worry'

/** 壁紙の右側の、アプリの一覧。見るだけで、押せない。 */
export class WallList {
  private readonly panel = element('tank-list')
  private readonly count = element('tank-apps-count')
  private readonly place = element('tank-apps')
  private readonly care = element('tank-worry')
  private readonly carePlace = element('tank-worry-rows')
  private readonly gauge = new MemoryGauge()
  private rows = new Map<string, AppRow>()

  constructor(
    private readonly names: TankNames,
    private readonly icons: RowIcons
  ) {}

  showMemory(memory: MemoryUse): void {
    this.panel.hidden = false
    this.gauge.show(memory)
  }

  /** アプリの一覧を消し、PC全体のメモリだけにする。出していた名前も、残しておかない。 */
  clear(): void {
    this.panel.classList.add('bare')
    this.rows.clear()
    this.place.replaceChildren()
    this.carePlace.replaceChildren()
  }

  /** worriesは出すものだけ。mostは、並べるアプリの数の上限。 */
  show(apps: ReadonlyMap<string, App>, worries: readonly Worry[], order: Order, cores: number, most: number): void {
    this.panel.classList.remove('bare')
    this.care.hidden = !worries.length
    this.carePlace.replaceChildren(
      ...worries.map(({ app, reason }) => {
        const row = careRow(app, this.icons)
        put(row.name, this.names.app(app))
        put(row.reason, reason)
        return row.button
      })
    )
    const own = [...apps.values()].filter((app) => app.kind !== 'shrimp')
    put(this.count, `${own.length}種類`)
    const shown = sortApps(own, order, (app) => this.names.app(app)).slice(0, most)
    const before = this.rows
    this.rows = new Map(shown.map((app) => [app.key, before.get(app.key) ?? appRow(app, this.icons)]))
    shown.forEach((app, i) => {
      const row = this.rows.get(app.key)!
      writeRow(row, app, this.names.app(app), cores)
      const old = this.place.children[i]
      if (old !== row.button) this.place.insertBefore(row.button, old ?? null)
    })
    while (this.place.children.length > shown.length) this.place.lastElementChild!.remove()
  }
}

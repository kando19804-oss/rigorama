import type { Creature } from '../../../shared/processes'
import { formatBytes } from '../bytes'
import { rgba, type Rgb } from '../color'
import { create, element } from '../dom'
import type { App } from './creature'
import type { TankNames } from './names'

export type Order = 'cpu' | 'memory'

/** 働いていないエビの、殻の色。 */
const SHELL: Rgb = [130, 180, 188]
/** 行の頭に付ける、生き物の形。 */
const SHAPES: Record<Creature, string> = {
  small: 'M2 10q6-3 12 0q-6 3-12 0zM14 10l4-2.6v5.2z',
  fish: 'M2 10q5-6.5 11 0q-6 6.5-11 0zM13 10l5-4v8z',
  big: 'M1 10q6-8.5 13 0q-7 8.5-13 0zM14 10l5-6.5q-1.8 6.5 0 13z',
  shrimp: 'M3 8q7-6 12 1q2 4-1 7M3 8q3 4 9 3M3 8L1 3M6 11v4M9 11.4v4'
}

/** 並べた順。beforeがあれば、その順のまま、新しいものを後ろに足す。 */
export function sortApps(apps: readonly App[], order: Order, before: readonly string[] | null): App[] {
  const sorted = [...apps].sort(
    (a, b) =>
      (order === 'cpu' ? (b.cpu ?? 0) - (a.cpu ?? 0) : 0) || b.memory - a.memory || (a.key < b.key ? -1 : 1)
  )
  if (!before) return sorted
  const places = new Map(before.map((key, i) => [key, i]))
  return sorted.sort((a, b) => (places.get(a.key) ?? Infinity) - (places.get(b.key) ?? Infinity) || 0)
}

/** PC全体に対する割合。 */
export function cpuShare(cpu: number, cores: number): string {
  const share = cpu / cores
  return share <= 0 ? '0%' : share < 0.1 ? '0.1%未満' : `${share.toFixed(1)}%`
}

interface Part {
  rows: HTMLElement
  count: HTMLElement
  /** Windowsの裏方の側か。 */
  isBack: boolean
  /** 今の並び。畳んでいる間は空。 */
  keys: string[]
}

interface Row {
  button: HTMLButtonElement
  name: HTMLElement
  count: HTMLElement
  cpu: HTMLElement
  memory: HTMLElement
}

const put = (node: HTMLElement, text: string): void => {
  if (node.textContent !== text) node.textContent = text
}

function shapeIcon(kind: Creature): SVGElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  svg.setAttribute('viewBox', '0 0 20 20')
  svg.setAttribute('aria-hidden', 'true')
  const path = document.createElementNS(svg.namespaceURI!, 'path')
  path.setAttribute('d', SHAPES[kind])
  svg.append(path)
  return svg as SVGElement
}

interface Hooks {
  /** 行にマウスを乗せたか、キーで焦点を置いた。離れたらnull。 */
  onHover(key: string | null): void
  onPick(key: string): void
}

/** 水槽の右の、アプリの一覧。 */
export class AppList {
  private readonly panel = element<HTMLDetailsElement>('tank-list')
  private readonly back = element<HTMLDetailsElement>('tank-back')
  private readonly orderButtons = {
    cpu: element<HTMLButtonElement>('tank-by-cpu'),
    memory: element<HTMLButtonElement>('tank-by-memory')
  }
  private readonly parts: Part[] = [
    { rows: element('tank-apps'), count: element('tank-apps-count'), isBack: false, keys: [] },
    { rows: element('tank-back-apps'), count: element('tank-back-count'), isBack: true, keys: [] }
  ]
  private readonly rows = new Map<string, Row>()
  private order: Order = 'memory'
  private apps: ReadonlyMap<string, App> = new Map()
  private cores = 1
  /** 一覧の上にマウスがあるか。 */
  reading = false

  constructor(
    narrow: MediaQueryList,
    private readonly names: TankNames,
    private readonly hooks: Hooks
  ) {
    const fold = (): void => void (this.panel.open = !narrow.matches)
    narrow.addEventListener('change', fold)
    fold()
    this.panel.addEventListener('pointerenter', () => (this.reading = true))
    this.panel.addEventListener('pointerleave', () => (this.reading = false))
    for (const details of [this.panel, this.back]) details.addEventListener('toggle', () => this.render())
    for (const order of ['cpu', 'memory'] as const) {
      this.orderButtons[order].addEventListener('click', () => {
        this.order = order
        for (const part of this.parts) part.keys = [] // 読んでいる間でも並べ直す
        this.render()
      })
    }
    this.showOrder()
  }

  /** 選んだ魚の欄を出している間は、一覧を隠す。 */
  setHidden(hidden: boolean): void {
    this.panel.hidden = hidden
    if (hidden) this.reading = false
  }

  /** 別の水槽を開いたとき。 */
  reset(): void {
    this.apps = new Map()
    this.rows.clear()
    for (const part of this.parts) this.clear(part)
    this.back.open = false
    this.reading = false
  }

  show(apps: ReadonlyMap<string, App>, cores: number): void {
    this.apps = apps
    this.cores = cores
    this.render()
  }

  /** 名前を隠すか、出すかが変わったとき。 */
  rename(): void {
    this.render()
  }

  focusRow(key: string): boolean {
    const row = this.rows.get(key)
    if (!row?.button.isConnected || !this.panel.open) return false
    row.button.focus()
    return document.activeElement === row.button
  }

  private clear(part: Part): void {
    part.keys = []
    part.rows.replaceChildren()
  }

  private render(): void {
    this.showOrder()
    if (this.panel.hidden) return
    for (const part of this.parts) {
      const own = [...this.apps.values()].filter((app) => (app.kind === 'shrimp') === part.isBack)
      put(part.count, `${own.length}種類`)
      if (!this.panel.open || (part.isBack && !this.back.open)) {
        this.clear(part) // 開いたときに、古い並びや、隠す前の名前を見せない
        continue
      }
      // 読んでいる間や、キーで選んでいる間は、並びを動かさない
      const hold = part.keys.length > 0 && (this.reading || part.rows.querySelector(':focus-visible') !== null)
      const sorted = sortApps(own, this.order, hold ? part.keys : null)
      const keys = sorted.map((app) => app.key)
      if (keys.length !== part.keys.length || keys.some((key, i) => key !== part.keys[i])) {
        const focused = document.activeElement
        part.rows.replaceChildren(...sorted.map((app) => this.rowOf(app).button))
        if (focused instanceof HTMLElement && part.rows.contains(focused)) focused.focus({ preventScroll: true })
        part.keys = keys
      }
      for (const app of sorted) this.write(app)
    }
    for (const key of this.rows.keys()) if (!this.apps.has(key)) this.rows.delete(key)
  }

  private showOrder(): void {
    for (const order of ['cpu', 'memory'] as const) {
      this.orderButtons[order].setAttribute('aria-pressed', String(order === this.order))
    }
  }

  private write(app: App): void {
    const row = this.rowOf(app)
    put(row.name, this.names.app(app))
    put(row.count, app.count > 1 ? `×${app.count}` : '')
    put(row.cpu, app.cpu === null ? '―' : cpuShare(app.cpu, this.cores).replace('未満', ''))
    put(row.memory, formatBytes(app.memory))
    row.button.classList.toggle('working', (app.cpu ?? 0) > 0)
  }

  private rowOf(app: App): Row {
    const found = this.rows.get(app.key)
    if (found) return found
    const icon = shapeIcon(app.kind)
    icon.style.color = rgba(app.kind === 'shrimp' ? SHELL : app.look.color, 1)
    const row = {
      name: create('b', ''),
      count: create('i', ''),
      cpu: create('span', 'cpu'),
      memory: create('span', '')
    }
    const button = create('button', '', icon, create('span', 'who', row.name, row.count), row.cpu, row.memory)
    const { key } = app
    button.addEventListener('click', () => this.hooks.onPick(key))
    button.addEventListener('pointerenter', () => this.hooks.onHover(key))
    // マウスで欄を閉じて、焦点が戻っただけのときは、目立たせない
    button.addEventListener('focus', () => button.matches(':focus-visible') && this.hooks.onHover(key))
    for (const type of ['pointerleave', 'blur']) button.addEventListener(type, () => this.hooks.onHover(null))
    this.rows.set(key, { button, ...row })
    return { button, ...row }
  }
}

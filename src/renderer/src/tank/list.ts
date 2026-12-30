import type { Creature } from '../../../shared/processes'
import { formatBytes } from '../bytes'
import { rgba, type Rgb } from '../color'
import { create, element } from '../dom'
import type { App } from './creature'
import type { TankNames } from './names'
import { MAX_WORRIES, type Worry } from './worry'

const ORDERS = ['name', 'cpu', 'memory'] as const
export type Order = (typeof ORDERS)[number]

/** 大文字と小文字は分けず、数字は大きさで比べる。 */
const NAME_ORDER = new Intl.Collator('ja', { numeric: true, sensitivity: 'base' })

/** 働いていないエビの、殻の色。 */
const SHELL: Rgb = [130, 180, 188]
/** 行の頭に付ける、生き物の形。 */
const SHAPES: Record<Creature, string> = {
  small: 'M2 10q6-3 12 0q-6 3-12 0zM14 10l4-2.6v5.2z',
  fish: 'M2 10q5-6.5 11 0q-6 6.5-11 0zM13 10l5-4v8z',
  big: 'M1 10q6-8.5 13 0q-7 8.5-13 0zM14 10l5-6.5q-1.8 6.5 0 13z',
  shrimp: 'M3 8q7-6 12 1q2 4-1 7M3 8q3 4 9 3M3 8L1 3M6 11v4M9 11.4v4'
}

const byKey = (a: App, b: App): number => (a.key < b.key ? -1 : 1)

/** CPUとメモリは多い順に、名前はnameOfが返す、画面に出す名前の順に並べる。CPUが同じなら、メモリの多い順にする。 */
export function sortApps(apps: readonly App[], order: Order, nameOf: (app: App) => string): App[] {
  if (order === 'name') {
    return apps
      .map((app) => ({ app, name: nameOf(app) }))
      .sort((a, b) => NAME_ORDER.compare(a.name, b.name) || byKey(a.app, b.app))
      .map(({ app }) => app)
  }
  return [...apps].sort(
    (a, b) => (order === 'cpu' ? (b.cpu ?? 0) - (a.cpu ?? 0) : 0) || b.memory - a.memory || byKey(a, b)
  )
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

/** 要注意のものの行。 */
interface Care {
  app: App
  button: HTMLButtonElement
  name: HTMLElement
  reason: HTMLElement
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
  /** 要注意の行を押した。 */
  onCare(key: string): void
}

/** 水槽の右の、アプリの一覧。 */
export class AppList {
  private readonly panel = element<HTMLDetailsElement>('tank-list')
  private readonly back = element<HTMLDetailsElement>('tank-back')
  private readonly orderButtons = {
    name: element<HTMLButtonElement>('tank-by-name'),
    cpu: element<HTMLButtonElement>('tank-by-cpu'),
    memory: element<HTMLButtonElement>('tank-by-memory')
  }
  private readonly parts: Part[] = [
    { rows: element('tank-apps'), count: element('tank-apps-count'), isBack: false, keys: [] },
    { rows: element('tank-back-apps'), count: element('tank-back-count'), isBack: true, keys: [] }
  ]
  private readonly rows = new Map<string, Row>()
  private readonly care = element('tank-worry')
  private readonly careRows = element('tank-worry-rows')
  private readonly careCount = element('tank-worry-count')
  /** 要注意のものの、アプリごとの行と、今の並び。 */
  private readonly cares = new Map<string, Care>()
  private careKeys: string[] = []
  private worries: readonly Worry[] = []
  private order: Order = 'memory'
  private apps: ReadonlyMap<string, App> = new Map()
  private cores = 1
  /** 一覧の上にマウスがあるか。 */
  reading = false
  /** 行を押している途中か。このときに行を動かすと、押したことにならない。 */
  private pressed = false
  /** 行を入れ替えている途中か。このときの焦点の動きは、利用者が動かしたものではない。 */
  private arranging = false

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
    this.panel.addEventListener('pointerdown', () => (this.pressed = true))
    for (const type of ['pointerup', 'pointercancel', 'blur']) addEventListener(type, () => (this.pressed = false))
    // 離した知らせが届かなくても、並びが止まったままにならないようにする
    addEventListener('pointermove', ({ buttons }) => buttons || (this.pressed = false), { passive: true })
    for (const details of [this.panel, this.back]) details.addEventListener('toggle', () => this.render())
    for (const order of ORDERS) {
      this.orderButtons[order].addEventListener('click', () => {
        this.order = order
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
    this.worries = []
    this.careKeys = []
    this.cares.clear()
    this.careRows.replaceChildren()
    this.care.hidden = this.careCount.hidden = true
    this.rows.clear()
    for (const part of this.parts) this.clear(part)
    this.back.open = false
    this.reading = this.pressed = false
  }

  /** worriesには、出しきれないものも含める。 */
  show(apps: ReadonlyMap<string, App>, cores: number, worries: readonly Worry[]): void {
    this.apps = apps
    this.worries = worries
    this.cores = cores
    this.render()
  }

  /** 名前を隠すか、出すかが変わったとき。 */
  rename(): void {
    this.render()
  }

  focusRow(key: string): boolean {
    // 裏方を畳んでいれば、「気になるもの」の行に戻す
    const button = [this.rows.get(key), this.cares.get(key)].find((row) => row?.button.isConnected)?.button
    if (!button || !this.panel.open) return false
    button.focus()
    return document.activeElement === button
  }

  private clear(part: Part): void {
    part.keys = []
    part.rows.replaceChildren()
  }

  private render(): void {
    this.showOrder()
    if (this.panel.hidden) return
    this.renderCare()
    for (const part of this.parts) {
      const own = [...this.apps.values()].filter((app) => (app.kind === 'shrimp') === part.isBack)
      put(part.count, `${own.length}種類`)
      if (!this.panel.open || (part.isBack && !this.back.open)) {
        this.clear(part) // 開いたときに、古い並びや、隠す前の名前を見せない
        continue
      }
      if (!this.pressed || !part.keys.length) {
        this.arrange(part, sortApps(own, this.order, (app) => this.names.app(app)))
      }
      for (const app of own) this.write(app)
    }
    // 押している間は、終わったアプリの行もまだ画面に残っている
    if (!this.pressed) for (const key of this.rows.keys()) if (!this.apps.has(key)) this.rows.delete(key)
  }

  /** 読んでいる間も、いつも選んだ順にする。焦点は同じアプリに残す。 */
  private arrange(part: Part, sorted: readonly App[]): void {
    const keys = sorted.map((app) => app.key)
    if (keys.length === part.keys.length && keys.every((key, i) => key === part.keys[i])) return
    const focused = document.activeElement
    this.arranging = true
    sorted.forEach((app, i) => {
      const { button } = this.rowOf(app)
      if (part.rows.children[i] !== button) part.rows.insertBefore(button, part.rows.children[i] ?? null)
    })
    while (part.rows.children.length > sorted.length) part.rows.lastElementChild!.remove()
    if (focused instanceof HTMLElement && part.rows.contains(focused)) focused.focus({ preventScroll: true })
    this.arranging = false
    part.keys = keys
  }

  /** いちばん上に、要注意のものを並べる。 */
  private renderCare(): void {
    const { cares } = this
    const shown = this.worries.slice(0, MAX_WORRIES)
    put(this.careCount, `気になるもの ${shown.length}`)
    this.careCount.hidden = !shown.length
    const keys = shown.map(({ app }) => app.key)
    // 読んでいる間に増減すると、下の行がずれて、別のアプリを押してしまう
    const hold = this.reading || this.panel.querySelector('.tank-rows :focus-visible, #tank-worry :focus-visible') !== null
    if (keys.join('\n') !== this.careKeys.join('\n') && !hold) {
      this.careKeys = keys
      this.careRows.replaceChildren(...shown.map(({ app }) => this.careOf(app).button))
      this.care.hidden = !shown.length
    }
    for (const key of cares.keys()) if (!this.careKeys.includes(key)) cares.delete(key)
    for (const [key, { app, name, reason }] of cares) {
      put(name, this.names.app(app))
      // 行を残している間に収まったら、そう書いておく
      put(reason, this.worries.find((w) => w.app.key === key)?.reason ?? '収まりました')
    }
  }

  private careOf(app: App): Care {
    const { key, kind, look } = app
    const found = this.cares.get(key)
    if (found) return found
    const icon = shapeIcon(kind)
    icon.style.color = rgba(kind === 'shrimp' ? SHELL : look.color, 1)
    const care = { name: create('b', ''), reason: create('i', '') }
    const button = create('button', '', icon, care.name, care.reason)
    button.addEventListener('click', () => this.hooks.onCare(key))
    this.watch(button, key)
    this.cares.set(key, { app, button, ...care })
    return { app, button, ...care }
  }

  private watch(button: HTMLButtonElement, key: string): void {
    button.addEventListener('pointerenter', () => this.hooks.onHover(key))
    button.addEventListener('pointerleave', () => this.hooks.onHover(null))
    // マウスで欄を閉じて、焦点が戻っただけのときは、目立たせない
    button.addEventListener('focus', () => {
      if (!this.arranging && button.matches(':focus-visible')) this.hooks.onHover(key)
    })
    button.addEventListener('blur', () => this.arranging || this.hooks.onHover(null))
  }

  private showOrder(): void {
    for (const order of ORDERS) {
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
    this.watch(button, key)
    this.rows.set(key, { button, ...row })
    return { button, ...row }
  }
}

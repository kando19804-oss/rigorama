import {
  KIND_LABELS,
  LAYERS,
  type Device,
  type DeviceKind,
  type Layer,
  type Network
} from '../../shared/network'
import { emptySaved, type DeviceEdit, type SavedNetwork, type Seat } from '../../shared/saved'
import type { ScannedDevice } from '../../shared/scan-result'

/** 図の中で、インターネットを表す箱のid。機器のidとは重ならない。 */
const INTERNET_ID = 'internet'
const INTERNET_POSITION = { x: -2.8, z: -2.6 }
const ONU_POSITION = { x: 0.2, z: -2.6 }
const CENTER = { x: 0, z: 0 }

/** 種類ごとの箱の大きさ [幅, 高さ, 奥行き] と、名前の表示の優先度。 */
const SHAPES: Record<DeviceKind, readonly [number, number, number, priority: number]> = {
  internet: [1.3, 0.5, 1.3, 1],
  onu: [0.55, 0.75, 0.35, 4],
  router: [1.5, 0.32, 0.95, 1],
  switch: [1.4, 0.28, 0.8, 2],
  accessPoint: [0.85, 0.16, 0.85, 3],
  server: [0.8, 0.95, 0.8, 2],
  pc: [0.75, 1.45, 1.15, 2],
  laptop: [0.95, 0.62, 0.7, 3],
  phone: [0.36, 0.72, 0.1, 3],
  tablet: [0.62, 0.8, 0.1, 3],
  gameConsole: [0.3, 0.8, 0.62, 3],
  printer: [0.95, 0.72, 0.75, 3],
  tv: [1.4, 0.9, 0.14, 3],
  camera: [0.32, 0.55, 0.32, 4],
  appliance: [0.5, 0.5, 0.5, 4],
  // 知らない機器に気づけることが大事なので、名前を優先して出す
  unknown: [0.6, 0.6, 0.6, 2]
}

const WIRELESS_KINDS: ReadonlySet<DeviceKind> = new Set([
  'phone',
  'tablet',
  'laptop',
  'gameConsole',
  'accessPoint',
  'camera',
  'appliance'
])

/** 端に置く機器の、床の中心からの距離。 */
const EDGE = 3.3
/** この間隔より狭く並べるときは、箱も縮める。 */
const FULL_SIZE_SPACING = 1.65

/** 図に置く1台分の材料。手で追加した機器には、スキャンの結果がない。 */
interface Item {
  id: string
  scanned: ScannedDevice | null
  edit: DeviceEdit
  kind: DeviceKind
  layer: Layer
}

interface Point {
  x: number
  z: number
}

/**
 * スキャン結果と、本人が直した内容から、階層、接続、位置を決める。直していないところは推測する。
 * 途中経過を何度渡しても、いちど置いた機器は、階層が変わらない限り同じ場所にとどまる。
 */
export class Layout {
  /** 機器のid → 階層と、その中での席の番号。今は見えていない機器の分も覚えておく。 */
  private readonly seats: Map<string, Seat>
  /**
   * 前のスキャンが終わったときの席。種類が分かるまでは別の階層に置くので、その間に今の席が変わっても、
   * 分かった後で前と同じ席に戻せるように残しておく。
   */
  private readonly remembered: Map<string, Seat>

  /** onWifiは、このPC自身が無線でつながっているか。 */
  constructor(
    private readonly onWifi: boolean,
    seats: Readonly<Record<string, Seat>> = {}
  ) {
    this.seats = new Map(Object.entries(seats))
    this.remembered = new Map(this.seats)
  }

  /** 機器のidが変わったときに、席を引き継ぐ。 */
  rename(from: string, to: string): void {
    for (const seats of [this.seats, this.remembered]) {
      const seat = seats.get(from)
      if (!seat) continue
      seats.delete(from)
      if (!seats.has(to)) seats.set(to, seat)
    }
  }

  /** 機器がtoに移ったので、前の席を、次に並べるときに使う。toに仮に決めた席は、使わない。 */
  follow(from: string, to: string): void {
    const seat = this.seats.get(from) ?? this.remembered.get(from)
    for (const seats of [this.seats, this.remembered]) {
      seats.delete(from)
      seats.delete(to)
    }
    if (seat) this.remembered.set(to, seat)
  }

  /** 保存用の、今の席。 */
  currentSeats(): Record<string, Seat> {
    return Object.fromEntries(this.seats)
  }

  arrange(scanned: readonly ScannedDevice[], saved: SavedNetwork = emptySaved()): Network {
    const items = [
      ...scanned.map((d) => this.toItem(d.id, d, saved)),
      ...saved.added.map((id) => this.toItem(id, null, saved))
    ]
    const gateway = items.find((i) => i.scanned?.isGateway) ?? null
    const roles = {
      gateway,
      onu: onlyOne(items, 'onu', gateway),
      hub: onlyOne(items, 'switch', gateway),
      accessPoint: onlyOne(items, 'accessPoint', gateway)
    }
    const parents = decideParents(items, roles)
    const places = this.decidePlaces(items, roles)
    const known = new Set(saved.known)

    const devices = items.map((item): Device => {
      const { scanned: d, edit, kind, layer } = item
      const { position, scale } = places.get(item.id)!
      const { parent, confirmed } = parents.get(item.id)!
      const [width, height, depth, labelPriority] = SHAPES[kind]
      const isNew = d !== null && !d.isSelf && !known.has(d.id)
      return {
        id: item.id,
        name: edit.name ?? (d ? displayName({ ...d, kind }) : KIND_LABELS[kind]),
        kind,
        ip: d?.ips[0] ?? '',
        layer,
        parent,
        confirmed,
        link: '',
        position,
        size: { width: width * scale, height: height * scale, depth: depth * scale },
        labelPriority: isNew ? 0 : d?.isSelf ? 1 : labelPriority,
        ...(d ? { foundAt: d.foundAt, scanned: d } : { added: true }),
        isNew,
        isSelf: d?.isSelf ?? false
      }
    })
    return { sample: false, devices: gateway ? [internet(), ...devices] : devices }
  }

  private toItem(id: string, scanned: ScannedDevice | null, saved: SavedNetwork): Item {
    const edit = saved.edits[id] ?? {}
    // 手で追加する機器は、自動では見つからないハブがいちばん多い
    const kind = edit.kind ?? scanned?.kind ?? 'switch'
    return { id, scanned, edit, kind, layer: edit.layer ?? this.guessLayer(kind, scanned) }
  }

  private guessLayer(kind: DeviceKind, d: ScannedDevice | null): Layer {
    if (d?.isGateway || kind === 'onu') return 'gateway'
    if (d?.isSelf) return this.onWifi ? 'wireless' : 'wired'
    // ランダムなMACは、Wi-Fiにつなぐときに使われる
    return d?.randomMac || WIRELESS_KINDS.has(kind) ? 'wireless' : 'wired'
  }

  private decidePlaces(items: readonly Item[], roles: Roles): Map<string, Placement> {
    const fixed = new Map<string, Point>()
    const pin = (item: Item | null, layer: Layer, point: Point): void => {
      if (item?.layer === layer) fixed.set(item.id, point)
    }
    pin(roles.gateway, 'gateway', CENTER)
    pin(roles.onu, 'gateway', ONU_POSITION)
    pin(roles.hub, 'wired', CENTER)
    pin(roles.accessPoint, 'wireless', CENTER)
    for (const { id, edit } of items) if (edit.position) fixed.set(id, edit.position)

    const places = new Map<string, Placement>()
    for (const layer of LAYERS) {
      const here = items.filter((i) => i.layer === layer)
      const occupied = here.flatMap((i) => fixed.get(i.id) ?? [])
      if (layer === 'gateway') occupied.push(INTERNET_POSITION)
      const free = here.filter((i) => !fixed.has(i.id)).map((i) => i.id)
      const { grid, seatOf } = this.assignSeats(layer, free, occupied)
      for (const { id } of here) {
        const position = fixed.get(id) ?? grid.seats[seatOf.get(id)!]!
        places.set(id, { position, scale: grid.scale })
      }
    }
    return places
  }

  private assignSeats(
    layer: Layer,
    ids: readonly string[],
    occupied: readonly Point[]
  ): { grid: Grid; seatOf: Map<string, number> } {
    for (let size = SMALLEST_GRID; ; size += 2) {
      const grid = gridOf(size)
      const seatOf = this.trySeats(grid, layer, ids, occupied)
      if (!seatOf) continue
      for (const [id, seat] of seatOf) this.seats.set(id, { layer, seat })
      return { grid, seatOf }
    }
  }

  /** 全員が座れなければnull。 */
  private trySeats(
    grid: Grid,
    layer: Layer,
    ids: readonly string[],
    occupied: readonly Point[]
  ): Map<string, number> | null {
    const seatOf = new Map<string, number>()
    const taken = new Set<number>()
    // 今の席を先に守る。前のスキャンの席に戻すのは、そこが空いているときだけ
    for (const seats of [this.seats, this.remembered]) {
      for (const id of ids) {
        const before = seats.get(id)
        if (seatOf.has(id) || before?.layer !== layer) continue
        if (before.seat >= grid.seats.length || taken.has(before.seat)) continue
        seatOf.set(id, before.seat)
        taken.add(before.seat)
      }
    }
    // 今は見えていない機器の席は、戻ってきたときのためになるべく空けておく
    const reserved = new Set(
      [...this.remembered, ...this.seats]
        .filter(([id, s]) => s.layer === layer && !seatOf.has(id))
        .map(([, s]) => s.seat)
    )
    const usable = grid.seats.flatMap((seat, i) => {
      const crowded = occupied.some((p) => Math.hypot(p.x - seat.x, p.z - seat.z) < grid.spacing * 0.6)
      return taken.has(i) || crowded ? [] : [i]
    })
    const order = [
      ...usable.filter((i) => !reserved.has(i)),
      ...usable.filter((i) => reserved.has(i))
    ].values()
    for (const id of ids) {
      if (seatOf.has(id)) continue
      const next = order.next()
      if (next.done) return null
      seatOf.set(id, next.value)
    }
    return seatOf
  }
}

interface Roles {
  gateway: Item | null
  onu: Item | null
  /** 1台だけのハブ。 */
  hub: Item | null
  /** 1台だけのアクセスポイント。 */
  accessPoint: Item | null
}

/** その種類が1台だけなら返す。2台以上あると、どれを通るかの決め手がない。 */
function onlyOne(items: readonly Item[], kind: DeviceKind, except: Item | null): Item | null {
  const found = items.filter((i) => i.kind === kind && i !== except)
  return found.length === 1 ? found[0]! : null
}

function guessParent(item: Item, { gateway, onu, hub, accessPoint }: Roles): string | null {
  if (!gateway) return null // ルーターが分からなければ、つながり方も分からない
  if (item === gateway) return onu?.id ?? INTERNET_ID
  if (item.kind === 'onu') return INTERNET_ID
  if (item === hub) return gateway.id
  if (item.layer === 'wireless' && item.kind !== 'accessPoint') return (accessPoint ?? gateway).id
  return (hub ?? gateway).id
}

interface Connection {
  parent: string | null
  confirmed: boolean
}

/** 本人が確定した接続を先に決め、残りを推測で埋める。どちらも、輪になるものは採らない。 */
function decideParents(items: readonly Item[], roles: Roles): Map<string, Connection> {
  const ids = new Set(items.map((i) => i.id))
  if (roles.gateway) ids.add(INTERNET_ID)
  const parents = new Map<string, Connection>()
  const makesLoop = (id: string, parent: string | null): boolean => {
    let above: string | null | undefined = parent
    while (above && above !== id) above = parents.get(above)?.parent
    return above === id
  }
  for (const { id, edit } of items) {
    const parent = edit.parent
    if (parent === undefined || !ids.has(parent)) continue // 今は見えない相手
    if (!makesLoop(id, parent)) parents.set(id, { parent, confirmed: true })
  }
  for (const item of items) {
    if (parents.has(item.id)) continue
    // 推測した相手が、確定した接続では自分の下流にいるなら、いちばん上につなぐ
    const guess = guessParent(item, roles)
    const parent = makesLoop(item.id, guess) ? INTERNET_ID : guess
    parents.set(item.id, { parent, confirmed: false })
  }
  return parents
}

interface Placement {
  position: Point
  scale: number
}

interface Grid {
  seats: Point[]
  spacing: number
  scale: number
}

const SMALLEST_GRID = 5
const grids = new Map<number, Grid>()

function gridOf(size: number): Grid {
  let grid = grids.get(size)
  if (!grid) grids.set(size, (grid = createGrid(size)))
  return grid
}

/** 方眼に席を並べる。中央はケーブルが通るので空ける。 */
function createGrid(size: number): Grid {
  const half = (size - 1) / 2
  const spacing = EDGE / half
  const seats: Point[] = []
  // 外側の輪から順に使う
  for (let ring = half; ring >= 1; ring--) {
    const cells: [number, number][] = []
    for (let i = -ring; i < ring; i++) cells.push([i, -ring], [ring, i], [-i, ring], [-ring, -i])
    cells.sort((a, b) => Math.atan2(a[1], a[0]) - Math.atan2(b[1], b[0]))
    // 隣同士を続けて使わず、離れた席へ飛びながら埋める
    const step = coprimeStep(cells.length)
    for (let i = 0; i < cells.length; i++) {
      const [x, z] = cells[(i * step) % cells.length]!
      seats.push({ x: x * spacing, z: z * spacing })
    }
  }
  return { seats, spacing, scale: Math.min(1, spacing / FULL_SIZE_SPACING) }
}

/** 全部の席をちょうど1回ずつ回れる歩幅。 */
function coprimeStep(count: number): number {
  const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a)
  let step = Math.max(1, Math.round(count * 0.382))
  while (gcd(step, count) !== 1) step++
  return step
}

function internet(): Device {
  const [width, height, depth, labelPriority] = SHAPES.internet
  return {
    id: INTERNET_ID,
    name: 'インターネット',
    kind: 'internet',
    ip: '',
    layer: 'gateway',
    parent: null,
    confirmed: false,
    link: '',
    position: INTERNET_POSITION,
    size: { width, height, depth },
    labelPriority
  }
}

/** 名乗らない機器は、メーカー名から「Nintendoのゲーム機」のような呼び名を作る。 */
export function displayName(d: ScannedDevice): string {
  if (d.name) return d.name
  if (d.isGateway) return KIND_LABELS.router
  const vendor = d.vendor && shortVendor(d.vendor)
  if (!vendor) return KIND_LABELS[d.kind]
  return d.kind === 'unknown' ? `${vendor}製の機器` : `${vendor}の${KIND_LABELS[d.kind]}`
}

const COMPANY_SUFFIX =
  /[\s,.]+(co|ltd|inc|corp|corporation|company|limited|llc|gmbh|ag|products|technologies|technology|industries|electronics|international)\.?$/i

/** 「Nintendo Co.,Ltd」→「Nintendo」 */
function shortVendor(vendor: string): string {
  let name = vendor
  while (COMPANY_SUFFIX.test(name)) name = name.replace(COMPANY_SUFFIX, '')
  return name.length > 20 ? `${name.slice(0, 19).trimEnd()}…` : name
}

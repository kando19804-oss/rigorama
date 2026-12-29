import { clamp, mix, rgba, type Rgb } from '../color'
import { GlowSprites } from '../scene/glow'
import { Album, type Sticker } from './album'
import { Brush, shrimpPlace } from './brush'
import { BUBBLE_LIFE, type Bubble } from './bubbles'
import type { App, Dweller, Fish, Shrimp } from './creature'
import type { TankModel } from './model'
import type { TankNames } from './names'
import { DEPTH, SURFACE, WATER_LINE, type TankSpace } from './space'

const FOAM: Rgb = [190, 245, 250]
const GLINT: Rgb = [130, 225, 238]
const LINE: Rgb = [98, 214, 240]
const WHITE: Rgb = [255, 255, 255]
const FONT = '"IBM Plex Sans JP", system-ui, sans-serif'
const CIRCLE = Math.PI * 2

/** ゆっくりした魚は1秒に15回、エビは8回ほど描き直す(1秒60コマのとき)。 */
const FISH_TURNS = 4
const SHRIMP_TURNS = 8
/** 体の長さの何倍を1秒に進むと、毎回描き直すか。 */
const LIVELY_SPEED = 1.1
/** ためておく、にじむ光の画像の枚数。アプリがどれだけ多くても、使う色はおよそ1100色に収まる。 */
const GLOWS = 1500
/** 水はゆっくり動くので、何コマかに1回だけ描き直す。 */
const WATER_TURNS = 2
/** 水面の裏に見える、光の筋の列の数。 */
const GLINT_ROWS = 9
/** 押したと見なす、最小の広さ(ピクセル)。 */
const TOUCH = [17, 15] as const

/** 水面の高さの揺れ。 */
const wave = (x: number, z: number, time: number): number =>
  0.075 * Math.sin(x * 1.1 + time * 1.15 + z * 0.6) +
  0.05 * Math.sin(x * 2.3 - time * 1.6 + z) +
  0.03 * Math.sin(x * 4.1 + time * 2.2)

interface Placed {
  dweller: Dweller
  sticker: Sticker<Fish> | Sticker<Shrimp>
}

const TAG_HEIGHT = 22

interface TagPlace {
  x: number
  y: number
  /** 幅の半分。 */
  half: number
}

/** 名札を置いてよい、左右の範囲(ピクセル)。 */
export type ClearRange = readonly [left: number, right: number]

/** 水槽を、正面から見た絵にする。 */
export class TankView {
  /** 選んでいる1匹と、一覧でマウスを乗せているアプリ。 */
  chosen: Dweller | null = null
  hovered: App | null = null
  private readonly g: CanvasRenderingContext2D
  private readonly brush: Brush
  private readonly fishAlbum: Album<Fish>
  private readonly shrimpAlbum: Album<Shrimp>
  private readonly backdrop = document.createElement('canvas')
  /** 描いておいた水。 */
  private readonly scenery = document.createElement('canvas').getContext('2d')!
  /** 水を描き直すまでの、残りのコマ数。 */
  private waterTurn = 0
  private readonly ray = sunRay()
  private placed: Placed[] = []

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly space: TankSpace,
    private readonly names: TankNames
  ) {
    this.g = canvas.getContext('2d')!
    this.brush = new Brush(this.g, space, new GlowSprites(GLOWS))
    this.fishAlbum = new Album(FISH_TURNS, this.brush, (fish) => this.brush.fish(fish))
    this.shrimpAlbum = new Album(SHRIMP_TURNS, this.brush, (shrimp) => this.brush.shrimp(shrimp))
  }

  resize(width: number, height: number, ratio: number): void {
    this.space.resize(width, height)
    for (const canvas of [this.canvas, this.backdrop, this.scenery.canvas]) {
      canvas.width = Math.max(1, Math.round(width * ratio))
      canvas.height = Math.max(1, Math.round(height * ratio))
    }
    for (const g of [this.g, this.scenery]) g.setTransform(ratio, 0, 0, ratio, 0, 0)
    this.paintBackdrop(ratio)
    this.waterTurn = 0
    this.fishAlbum.forget(this.placed.flatMap(({ dweller }) => (dweller.type === 'fish' ? [dweller] : [])))
    this.shrimpAlbum.forget(this.placed.flatMap(({ dweller }) => (dweller.type === 'shrimp' ? [dweller] : [])))
  }

  /** stillなら、水も動かさない。 */
  draw(model: TankModel, still: boolean, range: ClearRange): void {
    const time = still ? 0 : model.time
    const { brush, space } = this
    brush.time = time
    brush.focus = { chosen: this.chosen, app: this.hovered }
    if (this.waterTurn-- <= 0) {
      this.paintWater(time)
      this.waterTurn = WATER_TURNS - 1
    }
    this.g.drawImage(this.scenery.canvas, 0, 0, space.width, space.height)
    this.ripples(model)
    this.specks(model)

    const fish = [...model.fish.values(), ...model.leaving.filter((d) => d.type === 'fish')].map((f) => this.fishSticker(f))
    const shrimps = [...model.shrimps.values(), ...model.leaving.filter((d) => d.type === 'shrimp')].map((s) =>
      this.shrimpSticker(s)
    )
    this.fishAlbum.prepare(fish)
    this.shrimpAlbum.prepare(shrimps)
    const layers: { z: number; draw: () => void }[] = [
      ...fish.map((s) => ({ z: s.item.z, draw: () => this.fishAlbum.stick(s) })),
      ...shrimps.map((s) => ({ z: s.item.z, draw: () => this.shrimpAlbum.stick(s) })),
      ...model.water.bubbles.map((b) => ({ z: b.z, draw: () => this.bubble(b) }))
    ]
    for (const layer of layers.sort((a, b) => b.z - a.z)) layer.draw()
    this.placed = [
      ...fish.flatMap((sticker) => (model.fish.get(sticker.item.key) === sticker.item ? [{ dweller: sticker.item, sticker }] : [])),
      ...shrimps.flatMap((sticker) =>
        model.shrimps.get(sticker.item.key) === sticker.item ? [{ dweller: sticker.item, sticker }] : []
      )
    ]

    this.surface(time)
    for (const d of model.water.drops) {
      this.g.fillStyle = rgba(FOAM, clamp(1 - d.age * 1.4))
      this.g.beginPath()
      this.g.arc(space.screenX(d.x, d.z), space.screenY(d.y, d.z), 1.7 * space.scaleAt(d.z) + 0.4, 0, CIRCLE)
      this.g.fill()
    }
    this.tags(model, range)
  }

  /** その場所にいる生き物。重なっていれば、真ん中に近いもの。 */
  dwellerAt(x: number, y: number): Dweller | null {
    let best: Dweller | null = null
    let least = 1
    for (const { dweller, sticker } of this.placed) {
      if (dweller.type === 'fish' && dweller.waiting > 0) continue
      const { spot } = sticker
      const wide = Math.max(TOUCH[0], spot.size * 0.55 * Math.max(0.4, Math.abs(Math.cos(dweller.yaw))))
      const high = Math.max(TOUCH[1], spot.size * (dweller.type === 'shrimp' ? 0.5 : dweller.app.look.girth * 1.5))
      const away = Math.hypot((x - spot.x) / wide, (y - spot.y) / high) + dweller.z * 0.004
      if (away >= least) continue
      least = away
      best = dweller
    }
    return best
  }

  /** アプリの1匹。できれば、メニューや一覧に隠れていないものから、いちばん働いているものを選ぶ。 */
  chiefOf(model: TankModel, key: string, [left, right]: ClearRange): Dweller | null {
    const dwellers = model.dwellersOf(key)
    const here = dwellers.filter((d) => d.type === 'shrimp' || d.waiting <= 0)
    const all = here.length ? here : dwellers // 飛び込む順番を待っていても、選べるようにする
    const isClear = (d: Dweller): boolean => {
      const x = this.space.screenX(d.x, d.z)
      return x > left + 20 && x < right - 20
    }
    return all.find(isClear) ?? all[0] ?? null
  }

  private fishSticker(item: Fish): Sticker<Fish> {
    const { space } = this
    const size = item.length * space.fit * space.scaleAt(item.z) * space.unit
    const room = [size * 0.9, size * 0.8, size * 0.9, size * 0.8] as const
    const lively =
      item.app.kind === 'big' ||
      item === this.chosen ||
      item.diving > 0 ||
      item.waiting > 0 ||
      item.speed / (item.length * space.fit) > LIVELY_SPEED
    return { item, lively, spot: { x: space.screenX(item.x, item.z), y: space.screenY(item.y, item.z), size, room } }
  }

  private shrimpSticker(item: Shrimp): Sticker<Shrimp> {
    const { x, y, size } = shrimpPlace(item, this.space)
    const room = [size * 1.1, size * 0.95, size * 1.1, size * 0.4] as const
    const lively =
      item === this.chosen || item.activity > 0.05 || item.rise > 0 || item.flick > 0 || Math.abs(item.face) < 0.95
    return { item, lively, spot: { x, y, size, room } }
  }

  /** 動かない背景。窓の大きさが変わったときだけ描く。 */
  private paintBackdrop(ratio: number): void {
    const { width, height } = this.space
    const g = this.backdrop.getContext('2d')!
    g.setTransform(ratio, 0, 0, ratio, 0, 0)
    const deep = g.createLinearGradient(0, 0, 0, height)
    deep.addColorStop(0, '#15434d')
    deep.addColorStop(0.28, '#0d2f38')
    deep.addColorStop(0.68, '#07191f')
    deep.addColorStop(1, '#050f13')
    g.fillStyle = deep
    g.fillRect(0, 0, width, height)
    const [x, y] = [width / 2, height * 0.36]
    const bright = g.createRadialGradient(x, y, 0, x, y, Math.max(width, height) * 0.62)
    bright.addColorStop(0, 'rgba(40,120,134,.3)')
    bright.addColorStop(1, 'rgba(5,17,21,0)')
    g.fillStyle = bright
    g.fillRect(0, 0, width, height)
    this.paintFloor(g)
  }

  /** 底の線。 */
  private paintFloor(g: CanvasRenderingContext2D): void {
    const { space } = this
    g.lineWidth = 1
    for (let i = 0; i <= 6; i++) {
      const y = space.screenY(0, (DEPTH * i) / 6)
      g.strokeStyle = rgba(LINE, 0.13 * (1 - i * 0.1))
      g.beginPath()
      g.moveTo(0, y)
      g.lineTo(space.width, y)
      g.stroke()
    }
    g.strokeStyle = rgba(LINE, 0.07)
    g.beginPath()
    const gap = 1.6
    const count = Math.ceil(space.half / space.scaleAt(DEPTH) / gap)
    for (let i = -count; i <= count; i++) {
      g.moveTo(space.screenX(i * gap, 0), space.screenY(0, 0))
      g.lineTo(space.screenX(i * gap, DEPTH), space.screenY(0, DEPTH))
    }
    g.stroke()
  }

  /** 水面から差す光、底で揺れる光、水面の裏の光の筋。生き物より後ろのもの。 */
  private paintWater(time: number): void {
    const { scenery: g, space, brush } = this
    const { width, height } = space
    g.drawImage(this.backdrop, 0, 0, width, height)
    // 水面から差す光。少し斜めに傾ける
    g.save()
    g.globalCompositeOperation = 'lighter'
    for (let i = 0; i < 6; i++) {
      const x = width * (0.06 + i * 0.18 + 0.05 * Math.sin(time * 0.07 + i * 1.7))
      const wide = width * (0.035 + 0.02 * Math.sin(i * 3.3))
      g.save()
      g.globalAlpha = 0.072 + 0.067 * Math.sin(time * 0.21 + i * 2.1)
      g.transform(wide / RAY_WIDTH, 0, (-width * 0.12) / RAY_HEIGHT, (height * 0.8) / RAY_HEIGHT, x, height * WATER_LINE)
      g.drawImage(this.ray, 0, 0)
      g.restore()
    }
    g.restore()

    const before = brush.g
    brush.g = g
    for (let i = 0; i < 22; i++) {
      const z = (i * 3.7) % DEPTH
      const x = ((i * 2.93 + time * 0.12 * (1 + (i % 3) * 0.4)) % 2) - 1
      const radius = space.scaleAt(z) * space.unit * (1 + 0.35 * Math.sin(time * 0.5 + i))
      g.save()
      g.translate(space.screenX(x * space.reach(z), z), space.screenY(0, z))
      g.scale(1, 0.2)
      brush.shine(0, 0, [90, 200, 215], radius, 0.05 + 0.05 * Math.sin(time * 0.9 + i * 1.9))
      g.restore()
    }
    brush.g = before
    for (let row = 0; row < GLINT_ROWS; row++) this.glints(g, row, time)
  }

  /** 裏から見た水面。ところどころだけが光る。 */
  private glints(g: CanvasRenderingContext2D, row: number, time: number): void {
    const { space } = this
    const z = DEPTH * (1 - row / GLINT_ROWS)
    const half = space.half / space.scaleAt(z) + 0.3
    g.strokeStyle = rgba(GLINT, 0.1 + (0.2 * row) / GLINT_ROWS)
    g.lineWidth = 1.2
    g.lineCap = 'round'
    g.beginPath()
    let drawing = false
    for (let x = -half; x <= half + 0.3; x += 0.28) {
      const lit = Math.sin(x * 1.15 + row * 2.4 + time * 0.32) + Math.sin(x * 0.47 - row * 1.3 - time * 0.21) > 0.55
      if (lit) {
        const [px, py] = [space.screenX(x, z), space.screenY(SURFACE + wave(x, z, time) * 1.3, z)]
        if (drawing) g.lineTo(px, py)
        else g.moveTo(px, py)
      }
      drawing = lit
    }
    g.stroke()
  }

  /** いちばん手前の水面。ここより上は空気なので、暗くする。 */
  private surface(time: number): void {
    const { g, space } = this
    const line = new Path2D()
    const step = 0.3
    const first = -space.half - step
    for (let x = first; x <= space.half + step * 2; x += step) {
      const [px, py] = [space.screenX(x, 0), space.screenY(SURFACE + wave(x, 0, time), 0)]
      if (x === first) line.moveTo(px, py)
      else line.lineTo(px, py)
    }
    const air = new Path2D(line)
    air.lineTo(space.width + 40, 0)
    air.lineTo(-40, 0)
    air.closePath()
    g.fillStyle = 'rgba(4,13,17,.66)'
    g.fill(air)
    g.strokeStyle = rgba(FOAM, 0.7)
    g.lineWidth = 1.7
    g.stroke(line)
  }

  private ripples(model: TankModel): void {
    const { g, space } = this
    g.lineWidth = 1.4
    for (const { x, z, radius, age } of model.water.ripples) {
      for (let i = 0; i < 3; i++) {
        const since = age - i * 0.3
        if (since < 0) continue
        const wide = (0.25 + since * 1.15) * radius * space.scaleAt(z) * space.unit * 1.5
        g.strokeStyle = rgba(FOAM, 0.55 * clamp(1 - since / 2))
        g.beginPath()
        g.ellipse(space.screenX(x, z), space.screenY(SURFACE, z), wide, wide * 0.17, 0, 0, CIRCLE)
        g.stroke()
      }
    }
  }

  private specks(model: TankModel): void {
    const { g, space } = this
    for (const { x, y, z, size } of model.water.specks) {
      g.fillStyle = rgba([170, 225, 230], 0.1 * (1 - (z / DEPTH) * 0.6))
      const side = Math.max(0.7, space.scaleAt(z) * size)
      g.fillRect(space.screenX(x * space.reach(z), z), space.screenY(y, z), side, side)
    }
  }

  private bubble(b: Bubble): void {
    const { g, space } = this
    const [x, y] = [space.screenX(b.x, b.z), space.screenY(b.y, b.z)]
    const radius = b.radius * space.scaleAt(b.z) * space.unit
    const age = clamp((BUBBLE_LIFE - b.age) * 0.6) * clamp((SURFACE - b.y) * 3)
    const alpha = age * (1 - (b.z / DEPTH) * 0.5) * (this.chosen || this.hovered ? 0.4 : 1)
    g.strokeStyle = rgba(b.color ?? FOAM, alpha * 0.75)
    g.lineWidth = Math.max(0.6, radius * 0.16)
    g.beginPath()
    g.arc(x, y, radius, 0, CIRCLE)
    g.stroke()
    if (radius > 2) {
      g.fillStyle = rgba(WHITE, alpha * 0.7)
      g.beginPath()
      g.arc(x - radius * 0.35, y - radius * 0.35, radius * 0.2, 0, CIRCLE)
      g.fill()
    }
    if (b.color) this.brush.shine(x, y, b.color, radius * 2.4, alpha * 0.4)
  }

  /** 選んだ魚か、一覧で乗せているアプリと、いちばん重いアプリに、名札を付ける。 */
  private tags(model: TankModel, range: ClearRange): void {
    const { hovered, chosen } = this
    const main = chosen ?? (hovered && this.chiefOf(model, hovered.key, range))
    const placed = main && this.tag(main, true, range, null)
    const { busiest } = model
    if (!busiest || busiest === (chosen?.app ?? hovered)) return
    const [worker] = model.dwellersOf(busiest.key)
    if (worker) this.tag(worker, false, range, placed)
  }

  /** 置いた場所を返す。otherは、重ねたくない、もう1つの名札。 */
  private tag(dweller: Dweller, bright: boolean, [left, right]: ClearRange, other: TagPlace | null): TagPlace | null {
    const { g, space } = this
    const { spot } = this.placed.find((p) => p.dweller === dweller)?.sticker ?? {}
    if (!spot || (dweller.type === 'fish' && dweller.waiting > 0)) return null
    const { app } = dweller
    const text = this.names.app(app)
    const body = spot.size * (dweller.type === 'shrimp' ? 0.5 : app.look.girth)
    g.font = `600 ${bright ? 15 : 14}px ${FONT}`
    g.textAlign = 'center'
    const half = g.measureText(text).width / 2 + 16
    const x = Math.max(left + half, Math.min(right - half, spot.x))
    const above = spot.y - body - 26 > space.height * WATER_LINE + 10
    let y = above ? spot.y - body - 26 : spot.y + body + 34
    if (other && Math.abs(y - other.y) < TAG_HEIGHT && Math.abs(x - other.x) < half + other.half) {
      y = other.y + (y < other.y ? -TAG_HEIGHT : TAG_HEIGHT)
    }
    const color = app.look.color
    g.strokeStyle = rgba(color, 0.7)
    g.lineWidth = 1
    g.beginPath()
    const isAbove = y < spot.y
    g.moveTo(spot.x, spot.y + (isAbove ? -body - 6 : body + 6))
    g.lineTo(x, y + (isAbove ? 6 : -14))
    g.stroke()
    g.lineJoin = 'round'
    g.lineWidth = 5
    g.strokeStyle = 'rgba(5,17,21,.85)'
    g.strokeText(text, x, y)
    g.fillStyle = bright ? '#fff' : rgba(mix(color, WHITE, 0.55), 1)
    g.fillText(text, x, y)
    return { x, y, half }
  }
}

const RAY_WIDTH = 64
const RAY_HEIGHT = 256

/** 上と真ん中ほど明るい、光の帯。 */
function sunRay(): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = RAY_WIDTH
  canvas.height = RAY_HEIGHT
  const g = canvas.getContext('2d')!
  const down = g.createLinearGradient(0, 0, 0, RAY_HEIGHT)
  down.addColorStop(0, 'rgba(120,225,235,.55)')
  down.addColorStop(1, 'rgba(120,225,235,0)')
  g.fillStyle = down
  g.fillRect(0, 0, RAY_WIDTH, RAY_HEIGHT)
  g.globalCompositeOperation = 'destination-in'
  const across = g.createLinearGradient(0, 0, RAY_WIDTH, 0)
  across.addColorStop(0, 'rgba(0,0,0,0)')
  across.addColorStop(0.5, '#000')
  across.addColorStop(1, 'rgba(0,0,0,0)')
  g.fillStyle = across
  g.fillRect(0, 0, RAY_WIDTH, RAY_HEIGHT)
  return canvas
}

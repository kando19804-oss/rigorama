import type { CityBuilding } from '../../../shared/city'
import { formatStorage } from '../bytes'
import { clamp, lighten, mix, rgba, type Rgb } from '../color'
import { Camera, NARROW_WIDTH, type Margins, type Projected } from '../scene/camera'
import { easeOut } from '../scene/geometry'
import { Painter, type Spot } from '../scene/painter'
import { FONT } from '../scene/view'
import { genreColor, NEON, neonOf } from './genres'
import { CityLooks, scatter, type Site, type Wall } from './looks'
import type { CityModel, Tower } from './model'
import type { CityNames } from './names'
import { ISLAND_HALF, ROAD, type Area, type PlacedBlock } from './plan'

const CYAN: Rgb = [98, 222, 240]
/** 街区ごとの色。 */
const BLOCK_COLORS: readonly Rgb[] = [CYAN, [122, 186, 255], [112, 232, 206], [186, 226, 240]]
const HIGHLIGHT: Rgb = [255, 106, 85]
const FENCE: Rgb = [255, 190, 110]
/** 面に足す、背景になじませるための色。 */
const FACE_TINT: Rgb = [4, 16, 20]

const ISLAND_THICKNESS = 0.3
const FENCE_HEIGHT = 0.2
/** 階の高さ。窓の灯りの行の間隔になる。 */
const FLOOR_HEIGHT = 0.13
const MAX_FLOORS = 46
/** これより高いビルだけ、面を下から上へ明るくし、光をにじませる。 */
const TALL = 0.55
const MAX_FOOTPRINT = 0.5
/** これより低いビルは、種類の色だけを付ける。 */
const MIN_LOOK_HEIGHT = 0.12
/** 夜空へ光を振るカジノの、高さの下限と数。 */
const BEAM_HEIGHT = 1
const MAX_BEAMS = 2
/** 道路を走る光の間隔の下限と、同じ場所を1秒に通る数の上限。 */
const LIGHT_GAP = 1.5
const MAX_PASSES = 2
/** 動きを止めた図で使う時刻(秒)。 */
const STILL_TIME = 7
/** 細かい所まで描く街区の数。広いものから順に数え、残りは、名前、敷地の区切り、道路の光を省く。 */
const DETAILED_BLOCKS = 80

const WIDE_MARGINS: Margins = { top: 92, bottom: 98, labelTop: 4, labelBottom: 78 }
const NARROW_MARGINS: Margins = { top: 120, bottom: 98, labelTop: 4, labelBottom: 78 }

const face = (c: Rgb, k: number, alpha: number): string =>
  rgba([c[0] * k + FACE_TINT[0], c[1] * k + FACE_TINT[1], c[2] * k + FACE_TINT[2]], alpha)

/** 敷地の幅に対する、ビルの幅の半分。 */
const footprint = (size: number): number => Math.min(MAX_FOOTPRINT, size * 0.38)

type Point = readonly [x: number, y: number]
type Box = [left: number, top: number, right: number, bottom: number]

interface HitArea {
  id: number
  box: Box
}

/** 地面に文字を書く向き。alongは文字の進む向き、outは手前の向き。 */
interface Side {
  along: Point
  out: Point
}

export class CityView {
  readonly camera = new Camera()
  selectedId: number | null = null
  /** 名札を置かない場所。見出しや右の欄の分。 */
  reserved: Box[] = []

  private readonly g: CanvasRenderingContext2D
  private readonly painter: Painter
  private readonly looks: CityLooks
  private hitAreas: HitArea[] = []
  /** いちばん高いカジノの看板の場所。名札を重ねない。 */
  private chiefSign: Box | null = null

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly names: CityNames
  ) {
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Canvas 2Dを使えない')
    this.g = context
    this.painter = new Painter(context, this.camera)
    this.looks = new CityLooks(this.painter, this.camera, this.corners.bind(this))
  }

  resize(width: number, height: number, ratio: number): void {
    this.canvas.width = width * ratio
    this.canvas.height = height * ratio
    this.g.setTransform(ratio, 0, 0, ratio, 0, 0)
    this.camera.resize(width, height, width < NARROW_WIDTH ? NARROW_MARGINS : WIDE_MARGINS)
  }

  /** coverは、画面の見え具合(0〜1)。stillなら、動きを止めた図を描く。 */
  draw(model: CityModel, cover: number, still: boolean): void {
    const { g, camera, painter } = this
    // 島の全体と、いちばん高いビルが収まる大きさにする。街が狭ければ、街に寄る
    const reach = clamp((model.side + 2.4) / (ISLAND_HALF * 2), 0.5, 1)
    const above = model.headroom * 0.75 + 0.35
    camera.setExtent({ width: 11.2 * reach, height: 4.93 * reach + above, drop: above / 2 })
    camera.closeUp = model.closeUp * (0.75 + 0.25 * cover)
    camera.update(1)
    painter.background()
    g.lineCap = g.lineJoin = 'round'
    this.hitAreas = []

    this.drawIsland(model, still)
    const busy = new Set(model.growing.map((b) => b.block))
    const casinos = model.towers
      .filter((t) => t.building.genre?.name === 'game')
      .sort((a, b) => b.height - a.height)
    const strips = new Set(casinos.map((t) => t.block))
    model.blocks.forEach((b, i) => {
      const shown = this.drawBlock(model, b)
      if (shown === 1 && i < DETAILED_BLOCKS) this.detailBlock(model, b, busy.has(b.block.id), strips.has(b), still)
    })
    const giants = casinos.filter((t) => t.height > BEAM_HEIGHT)
    if (this.selectedId === null) this.drawBeams(model, giants.slice(0, MAX_BEAMS), still)
    this.chiefSign = null
    const depth = ({ area }: Tower): number => camera.project([area.x, 0, area.z])[2]
    const towers = [...model.towers].sort((a, b) => depth(a) - depth(b))
    const tops = new Map<Tower, Point>()
    for (const t of towers) {
      const top =
        t.building.kind === 'locked' ? this.drawFence(model, t, still) : this.drawTower(model, t, t === giants[0], still)
      if (top) tops.set(t, top)
    }
    this.drawLabels(model, tops, still)
  }

  /** 画面上の位置にあるビル。重なっていれば、手前のもの。 */
  buildingAt(x: number, y: number): number | null {
    const hit = this.hitAreas.findLast(
      ({ box: [left, top, right, bottom] }) => x >= left && x <= right && y >= top && y <= bottom
    )
    return hit?.id ?? null
  }

  private colorOf(t: Tower): Rgb {
    if (t.building.id === this.selectedId) return HIGHLIGHT
    if (t.building.kind === 'locked') return FENCE
    const { genre, id } = t.building
    if (genre) return genreColor(genre.name, id)
    const color = blockColor(t.block)
    return t.building.kind === 'rest' ? mix([0, 0, 0], color, 0.6) : color
  }

  /** ほかのビルを選んでいる間は、薄くする。 */
  private isFaded(t: Tower): boolean {
    return this.selectedId !== null && t.building.id !== this.selectedId
  }

  /** 四角形の角。奥の左から時計回り。 */
  private corners(x: number, z: number, halfWidth: number, halfDepth: number, y = 0): Projected[] {
    const { camera } = this
    return [
      camera.project([x - halfWidth, y, z - halfDepth]),
      camera.project([x + halfWidth, y, z - halfDepth]),
      camera.project([x + halfWidth, y, z + halfDepth]),
      camera.project([x - halfWidth, y, z + halfDepth])
    ]
  }

  private drawIsland(model: CityModel, still: boolean): void {
    const { g, camera, painter } = this
    const shown = still ? 1 : easeOut(model.time / 1.1)
    if (!shown) return
    const half = ISLAND_HALF * (0.7 + 0.3 * shown)
    painter.glow(camera.project([0, -1.4, 0]), [40, 120, 140], ISLAND_HALF * 2.1 * camera.scale, 0.5 * shown)
    const top = this.corners(0, 0, half, half)
    const bottom = this.corners(0, 0, half, half, -ISLAND_THICKNESS)
    const middle = camera.project([0, 0, 0])[2]
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4
      if ((top[i]![2] + top[j]![2]) / 2 <= middle) continue
      const side = [top[i]!, top[j]!, bottom[j]!, bottom[i]!]
      painter.polygon(side, face(CYAN, 0.13, shown), rgba(CYAN, 0.3 * shown))
    }
    painter.polygon(top, rgba([9, 32, 39], 0.94 * shown), rgba(CYAN, 0.75 * shown), 1.5)
    this.drawGrid(half, shown)

    const { used, total } = model.drive
    const edge = model.side / 2
    if (shown === 1) {
      g.setLineDash([3, 6])
      painter.trace(this.corners(0, 0, edge, edge))
      g.strokeStyle = rgba(CYAN, 0.28)
      g.lineWidth = 1
      g.stroke()
      g.setLineDash([])
      // 空きが減るほど、街が島の端に迫る。書く場所がなくなったら、数字は書かない
      const shore = ISLAND_HALF - edge
      if (shore > 0.42) {
        const text = `空き ${formatStorage(total - used)}`
        const area = { x: 0, z: 0, width: model.side, depth: model.side }
        const alpha = still ? 0.5 : 0.5 * easeOut((model.time - 1) / 0.8)
        this.writeOnGround(text, area, shore * 0.5 + 0.15, Math.min(0.5, shore * 0.55), rgba(CYAN, alpha))
      }
    }
    if (still) return
    for (const at of model.rings) this.drawRing(top, model.time - at)
  }

  private drawGrid(half: number, shown: number): void {
    const { g, camera } = this
    g.strokeStyle = rgba(CYAN, 0.055 * shown)
    g.lineWidth = 1
    g.beginPath()
    for (let i = -6; i <= 6; i++) {
      const at = (i / 7) * half
      for (const [from, to] of [
        [camera.project([at, 0, -half]), camera.project([at, 0, half])],
        [camera.project([-half, 0, at]), camera.project([half, 0, at])]
      ] as const) {
        g.moveTo(from[0], from[1])
        g.lineTo(to[0], to[1])
      }
    }
    g.stroke()
  }

  /** 始まりと終わりに、島の中心から広がる光の輪。 */
  private drawRing(outline: readonly Projected[], time: number): void {
    const { g, camera, painter } = this
    const radius = time * 4.2
    if (radius <= 0 || radius > 8) return
    const [x, y] = camera.project([0, 0, 0])
    g.save()
    painter.trace(outline)
    g.clip()
    for (let i = 0; i < 6; i++) {
      const r = (radius - i * 0.16) * camera.scale
      if (r <= 0) continue
      g.strokeStyle = rgba(CYAN, (1 - i / 6) * (1 - radius / 8) * 0.8)
      g.lineWidth = i ? camera.baseScale * 0.13 : 2.5
      g.beginPath()
      g.ellipse(x, y, r, r * camera.tilt, 0, 0, 7)
      g.stroke()
    }
    g.restore()
  }

  /** 区切られていく進み具合(0〜1)を返す。 */
  private drawBlock(model: CityModel, b: PlacedBlock): number {
    const shown = model.shownBlock(b)
    if (!shown) return 0
    const color = groundColor(b)
    const area = this.corners(b.x, b.z, (b.width / 2) * shown, (b.depth / 2) * shown)
    this.painter.polygon(area, face(color, 0.12, 0.9 * shown), rgba(color, 0.42 * shown))
    return shown
  }

  /** 空いている敷地の区切り、名前、道路の光。 */
  private detailBlock(model: CityModel, b: PlacedBlock, busy: boolean, strip: boolean, still: boolean): void {
    const { g } = this
    const color = groundColor(b)
    g.strokeStyle = rgba(color, 0.13)
    g.lineWidth = 1
    g.beginPath()
    for (const p of b.plots) {
      if (p.building !== null) continue
      this.corners(p.x, p.z, p.width * 0.36, p.depth * 0.36).forEach(([x, y], i) => {
        if (i) g.lineTo(x, y)
        else g.moveTo(x, y)
      })
      g.closePath()
    }
    g.stroke()
    this.writeOnGround(this.names.block(b.block), b, ROAD * 0.72, 0.23, rgba(lighten(color, 0.25), 0.85))
    if (still) return
    if (strip) this.drawRoadLights(model.time, b, busy, NEON, 9)
    else this.drawRoadLights(model.time, b, busy, [color], busy ? 3 : 1)
  }

  /** 街区の周りを走る光。調べている間は速く、カジノのある街区ではネオンの色にする。 */
  private drawRoadLights(
    time: number,
    b: PlacedBlock,
    busy: boolean,
    colors: readonly Rgb[],
    most: number
  ): void {
    const { camera, painter } = this
    const [width, depth] = [b.width + ROAD / 2, b.depth + ROAD / 2]
    const [left, top] = [b.x - width / 2, b.z - depth / 2]
    const around = 2 * (width + depth)
    const bright = busy || colors.length > 1
    // 小さい街区でも、同じ場所を通る光は1秒に2つまでにする
    const count = Math.min(most, Math.max(1, Math.floor(around / LIGHT_GAP)))
    const speed = Math.min(busy ? 3 : 0.7, (MAX_PASSES * around) / count)
    for (let i = 0; i < count; i++) {
      let at = (time * speed + (i / count) * around + (b.x + ISLAND_HALF) * 3) % around
      let [x, z] = [left, top]
      if (at < width) x += at
      else if ((at -= width) < depth) [x, z] = [left + width, top + at]
      else if ((at -= depth) < width) [x, z] = [left + width - at, top + depth]
      else z = top + depth - (at - width)
      const color = colors[i % colors.length]!
      painter.glow(camera.project([x, 0.02, z]), color, bright ? 9 : 6, bright ? 1 : 0.55)
    }
  }

  /** 高いカジノの屋上から、夜空へ振る光。ビルの後ろに描く。 */
  private drawBeams(model: CityModel, towers: readonly Tower[], still: boolean): void {
    const { camera } = this
    const time = still ? STILL_TIME : model.time
    towers.forEach((t, i) => {
      const top = camera.project([t.area.x, model.shownHeight(t), t.area.z])
      this.looks.neon.beams(top, neonOf(t.building.id), Math.max(260, camera.height * 0.75), time, i * 2)
    })
  }

  /** 手前を向いた辺。 */
  private nearSide(): Side {
    const depth = (x: number, z: number): number => this.camera.project([x, 0, z])[2]
    const sides: Side[] = [
      { along: [1, 0], out: [0, 1] },
      { along: [0, -1], out: [1, 0] },
      { along: [-1, 0], out: [0, -1] },
      { along: [0, 1], out: [-1, 0] }
    ]
    return sides.reduce((a, b) => (depth(...b.out) > depth(...a.out) ? b : a))
  }

  /** 手前の辺の外側に、地面に寝かせた文字を書く。辺に収まらなければ書かない。 */
  private writeOnGround(text: string, area: Area, gap: number, size: number, color: string): void {
    const { g, camera } = this
    const { along, out } = this.nearSide()
    const length = along[0] ? area.width : area.depth
    if (length * camera.scale < 30) return
    const edge = (out[0] ? area.width : area.depth) / 2 + gap
    const x = area.x + out[0] * edge - (along[0] * length) / 2
    const z = area.z + out[1] * edge - (along[1] * length) / 2
    const origin = camera.project([x, 0, z])
    const right = camera.project([x + along[0], 0, z + along[1]])
    const down = camera.project([x + out[0], 0, z + out[1]])
    const unit = 100 // 小さい文字の大きさは丸められるので、大きく書いてから縮める
    g.save()
    g.transform(
      (right[0] - origin[0]) / unit,
      (right[1] - origin[1]) / unit,
      (down[0] - origin[0]) / unit,
      (down[1] - origin[1]) / unit,
      origin[0],
      origin[1]
    )
    g.font = `600 ${size * unit}px ${FONT}`
    g.textAlign = 'left'
    g.fillStyle = color
    if (g.measureText(text).width < length * unit) g.fillText(text, 0, 0)
    g.restore()
  }

  /** 透ける面、光る縁、灯りのついた窓でビルを描く。名札を付ける、屋上のいちばん上の位置を返す。 */
  private drawTower(model: CityModel, t: Tower, chief: boolean, still: boolean): Point | null {
    const { g, camera, painter } = this
    const { time } = model
    const height = model.shownHeight(t)
    if (height <= 0) return null
    const { area, building } = t
    const faded = this.isFaded(t)
    const alpha = faded ? 0.34 : 1
    const color = this.colorOf(t)
    const [w, d] = [footprint(area.width), footprint(area.depth)]
    const base = this.corners(area.x, area.z, w, d)
    const roof = this.corners(area.x, area.z, w, d, height)
    const middle = camera.project([area.x, 0, area.z])
    const tall = t.height > TALL
    const genre = height > MIN_LOOK_HEIGHT ? (building.genre?.name ?? null) : null
    const neon = genre === 'game'

    if (t.height > 0.2) {
      const radius = (w + d + 0.35 + Math.min(1, t.height * 0.2) * (neon ? 1.7 : 1)) * camera.scale
      painter.glow(middle, color, radius, (neon ? 0.62 : 0.26) * alpha)
    }
    if (t.heat > 0.02 && !still) {
      painter.glow(middle, color, (0.5 + (1 - t.heat) * 0.9) * camera.scale, t.heat * 0.6)
    }

    g.globalAlpha = alpha
    // 奥の縁も、薄く透けて見える
    const hidden = base.flatMap((p, i) => (p[2] > middle[2] ? [] : [p, roof[i]!]))
    painter.segments(hidden, rgba(color, 0.17), 1)

    const walls = this.raiseWalls(t, base, roof, color, genre !== null)
    const site: Site = {
      id: building.id,
      color,
      area,
      height,
      halfWidth: w,
      halfDepth: d,
      base,
      roof,
      walls,
      chief,
      time: still ? STILL_TIME : time
    }
    if (genre) this.looks.drawWalls(genre, site)
    else this.drawWindows(site, still)
    // 伸びている間は、屋上が白く光る
    const heat = still ? 0 : t.heat
    const edge = rgba(lighten(color, heat * 0.8), 0.98)
    painter.polygon(roof, face(lighten(color, heat * 0.6), genre ? 0.42 : 0.6, 0.9), edge, heat > 0.3 ? 2 : 1.2)
    const topping = genre && this.looks.drawRoof(genre, site)
    g.globalAlpha = 1
    if (heat > 0.3 && tall) {
      const center = camera.project([area.x, height, area.z])
      painter.glow(center, lighten(color, 0.4), (w + d + 0.2) * camera.scale, heat * 0.55 * alpha)
    }
    // 中のフォルダーごとに分かれた瞬間の光
    const flash = t.splitAt === null ? 0 : 1 - (time - t.splitAt) / 0.9
    if (!still && flash > 0 && flash < 1) {
      const center = camera.project([area.x, height * 0.6, area.z])
      painter.glow(center, color, (1 + (1 - flash) * 2.6) * camera.scale, flash * 0.9)
    }
    const top: Point = [middle[0], Math.min(topping?.top ?? Infinity, ...roof.map((p) => p[1]))]
    this.addHitArea(building.id, [...base, ...roof, top], 3)
    if (topping?.sign) {
      this.hitAreas.push({ id: building.id, box: topping.sign })
      if (chief) this.chiefSign = topping.sign
    }
    return top
  }

  /** 手前を向いた壁の、面と縁を描く。 */
  private raiseWalls(
    { building, area, height }: Tower,
    base: readonly Projected[],
    roof: readonly Projected[],
    color: Rgb,
    known: boolean
  ): Wall[] {
    const middle = this.camera.project([area.x, 0, area.z])[2]
    const walls: Wall[] = []
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4
      const [a, b, c, e] = [base[i]!, base[j]!, roof[j]!, roof[i]!]
      if ((a[2] + b[2]) / 2 <= middle) continue // 裏を向いた面
      const isSide = i % 2 === 1
      const fill = this.faceFill(color, isSide, height > TALL, known, a, b, c, e)
      this.painter.polygon([a, b, c, e], fill, rgba(color, 0.6))
      const [left, right, over] = a[0] < b[0] ? [a, b, e] : [b, a, c]
      walls.push({
        corners: [i, j],
        half: footprint(isSide ? area.depth : area.width),
        front: i % 2 === building.id % 2,
        at: (u, v) => [
          left[0] + (right[0] - left[0]) * u + (over[0] - left[0]) * v,
          left[1] + (right[1] - left[1]) * u + (over[1] - left[1]) * v
        ]
      })
    }
    return walls
  }

  /** 種類の分からないビルの、階の線と、まばらな窓の灯り。 */
  private drawWindows({ id, color, height, walls, time }: Site, still: boolean): void {
    if (height <= 0.18) return
    const { painter, camera } = this
    const floors = Math.min(MAX_FLOORS, Math.floor(height / FLOOR_HEIGHT))
    const seams: Spot[] = []
    const lamps: Spot[] = []
    for (const { at, half, corners } of walls) {
      const columns = clamp(Math.round((half * camera.scale) / 7), 2, 6)
      for (let f = 0; f < floors; f++) {
        seams.push(at(0, (f + 1) / floors), at(1, (f + 1) / floors))
        for (let q = 0; q < columns; q++) {
          const r = scatter(id * 13 + f * 7.3 + q * 31 + corners[0] * 97)
          if (r > 0.4 || (!still && Math.sin(time * (0.4 + r) + r * 60) < -0.88)) continue
          lamps.push(at((q + 0.24) / columns, (f + 0.5) / floors), at((q + 0.76) / columns, (f + 0.5) / floors))
        }
      }
    }
    painter.segments(seams, rgba(color, 0.13), 1)
    painter.segments(lamps, rgba(lighten(color, 0.62), 0.85), clamp(camera.scale / 42, 1.1, 2.6))
  }

  private faceFill(
    color: Rgb,
    isSide: boolean,
    tall: boolean,
    known: boolean,
    a: Projected,
    b: Projected,
    c: Projected,
    e: Projected
  ): string | CanvasGradient {
    if (!tall) return face(color, isSide ? 0.22 : 0.36, 0.76)
    const fill = this.g.createLinearGradient(0, Math.max(a[1], b[1]), 0, Math.min(c[1], e[1]))
    // 種類の分かるビルは壁に描くものが多いので、面を暗く、透けにくくする
    const dim = known ? 0.6 : 1
    fill.addColorStop(0, face(color, isSide ? 0.1 : 0.17, known ? 0.82 : 0.66))
    fill.addColorStop(1, face(color, (isSide ? 0.36 : 0.52) * dim, known ? 0.86 : 0.74))
    return fill
  }

  /** 読めないフォルダー。柵で囲み、高さは付けない。 */
  private drawFence(model: CityModel, t: Tower, still: boolean): Point | null {
    const { g, camera, painter } = this
    const grown = still ? 1 : easeOut((model.time - t.bornAt) / 0.5)
    if (!grown) return null
    const { x, z } = t.area
    const [w, d] = [t.area.width * 0.4, t.area.depth * 0.4]
    const color = this.colorOf(t)
    const height = FENCE_HEIGHT * grown
    g.globalAlpha = this.isFaded(t) ? 0.4 : 1
    const base = this.corners(x, z, w, d)
    painter.polygon(base, face(color, 0.1, 0.8))
    const outline: Point[] = [[-w, -d], [w, -d], [w, d], [-w, d]]
    const rails: Projected[] = []
    outline.forEach(([fromX, fromZ], i) => {
      const [toX, toZ] = outline[(i + 1) % 4]!
      const posts = clamp(Math.round(Math.hypot(toX - fromX, toZ - fromZ) / 0.16), 2, 12)
      for (let j = 0; j < posts; j++) {
        const [px, pz] = [x + fromX + ((toX - fromX) * j) / posts, z + fromZ + ((toZ - fromZ) * j) / posts]
        rails.push(camera.project([px, 0, pz]), camera.project([px, height, pz]))
      }
      for (const y of [height * 0.45, height * 0.9]) {
        rails.push(camera.project([x + fromX, y, z + fromZ]), camera.project([x + toX, y, z + toZ]))
      }
    })
    painter.segments(rails, rgba(color, 0.8), 1.2)
    g.globalAlpha = 1
    this.addHitArea(t.building.id, base, 6)
    const top = camera.project([x, height, z])
    return [top[0], top[1]]
  }

  private addHitArea(id: number, points: readonly Spot[], reach: number): void {
    const xs = points.map((p) => p[0])
    const ys = points.map((p) => p[1])
    this.hitAreas.push({
      id,
      box: [Math.min(...xs) - reach, Math.min(...ys) - reach, Math.max(...xs) + reach, Math.max(...ys) + reach]
    })
  }

  /** 大きい順に、重ならない範囲で名札を出す。 */
  private drawLabels(model: CityModel, tops: Map<Tower, Point>, still: boolean): void {
    const { g, camera } = this
    const { width, height, narrow, margins } = camera
    const used = [...this.reserved]
    if (this.chiefSign) used.push(this.chiefSign)
    const isSelected = (t: Tower): boolean => t.building.id === this.selectedId
    const hasLabel = (t: Tower): boolean =>
      isSelected(t) ||
      (t.building.kind !== 'rest' &&
        t.building.kind !== 'locked' &&
        t.height > 0.3 &&
        (still || model.time > t.bornAt + 0.35))
    const shown = [...tops.keys()]
      .filter(hasLabel)
      .sort((a, b) => Number(isSelected(b)) - Number(isSelected(a)) || b.building.size - a.building.size)
      .slice(0, narrow ? 7 : 16)
    const most = this.selectedId === null ? Infinity : 6
    const fontSize = narrow ? 12 : 13
    const nameFont = `600 ${fontSize}px ${FONT}`
    const sizeFont = `400 ${fontSize - 1}px ${FONT}`
    let count = 0
    for (const t of shown) {
      if (count >= most) break
      const [x, y] = tops.get(t)!
      const name = this.names.building(t.building)
      const size = sizeText(t.building)
      g.font = nameFont
      let textWidth = g.measureText(name).width
      g.font = sizeFont
      textWidth = Math.max(textWidth, g.measureText(size).width)
      const boxHeight = fontSize * 2 + 8
      const left = Math.max(camera.left + 8, Math.min(width - textWidth - 8, x - textWidth / 2))
      const top = y - boxHeight - 9
      const box: Box = [left - 4, top, left + textWidth + 4, top + boxHeight]
      const overlaps = used.some((u) => box[0] < u[2] && box[2] > u[0] && box[1] < u[3] && box[3] > u[1])
      if (top < margins.labelTop || box[3] > height - margins.labelBottom - camera.foot || overlaps) continue
      used.push(box)
      count++

      g.globalAlpha = still ? 1 : easeOut((model.time - t.bornAt - 0.35) / 0.4)
      g.fillStyle = 'rgba(5,17,21,.76)'
      g.fillRect(box[0], box[1], box[2] - box[0], boxHeight)
      g.strokeStyle = rgba(this.colorOf(t), 0.6)
      g.lineWidth = 1
      g.beginPath()
      g.moveTo(x, box[3])
      g.lineTo(x, y - 1)
      g.stroke()
      g.textAlign = 'left'
      g.fillStyle = '#eefaf9'
      g.font = nameFont
      g.fillText(name, left, top + fontSize + 1)
      g.fillStyle = '#a9c9ce'
      g.font = sizeFont
      g.fillText(size, left, top + fontSize * 2 + 3)
      g.globalAlpha = 1
    }
  }
}

const blockColor = ({ block }: PlacedBlock): Rgb => BLOCK_COLORS[block.id % BLOCK_COLORS.length]!
const groundColor = (b: PlacedBlock): Rgb => (b.block.locked ? FENCE : blockColor(b))

/** 容量。読めないフォルダーは、0ではなく「不明」と書く。 */
export const sizeText = ({ kind, size }: CityBuilding): string =>
  kind === 'locked' ? '容量は不明' : formatStorage(size)

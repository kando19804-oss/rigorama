import type { Genre } from '../../../shared/city-genre'
import { clamp, lighten, mix, rgba, type Rgb } from '../color'
import type { Camera, Projected } from '../scene/camera'
import { easeOut } from '../scene/geometry'
import type { Painter, Spot } from '../scene/painter'
import { neonOf } from './genres'
import { Neon, type SignBox } from './neon'
import type { Area } from './plan'

/** 種類ごとの、ビルの壁と屋上。本気のネオンはゲームだけにし、ほかは形と控えめな灯りで分ける。 */

/** 手前を向いた壁。 */
export interface Wall {
  /** 壁の上の位置。uは画面の左から右、vは下から上(0〜1)。 */
  at(u: number, v: number): Spot
  /** 幅の半分(街の中での長さ)。 */
  half: number
  /** 両端の角の番号。 */
  corners: readonly [number, number]
  /** 目立つものを描く側か。向かい合う2面だけがそうなので、街が回っても隣の壁へ飛び移らない。 */
  front: boolean
}

/** 建てるビルの形。 */
export interface Site {
  id: number
  color: Rgb
  area: Area
  height: number
  /** 幅と奥行きの半分。 */
  halfWidth: number
  halfDepth: number
  base: readonly Projected[]
  roof: readonly Projected[]
  walls: readonly Wall[]
  /** 街でいちばん高いカジノか。 */
  chief: boolean
  /** 動きの時刻(秒)。止めた図では、いつも同じ値。 */
  time: number
}

/** 屋上に足したもの。topは、画面での上の端。 */
export interface Topping {
  top: number
  /** カジノの看板の場所。ビルより広いことがある。 */
  sign?: SignBox
}

/** 地面と平行な四角形の角。奥の左から時計回り。 */
export type Corners = (x: number, z: number, halfWidth: number, halfDepth: number, y?: number) => Projected[]

const WARM: Rgb = [255, 214, 150]
const METER_PEAK: Rgb = [255, 244, 150]
const WARNING: Rgb = [255, 96, 72]
/** スクリーンの色。順に、ゆっくり移る。 */
const SCREEN_COLORS: readonly Rgb[] = [
  [120, 205, 255],
  [255, 150, 190],
  [255, 220, 140],
  [150, 255, 214]
]
const screenColor = (i: number): Rgb => SCREEN_COLORS[i % SCREEN_COLORS.length]!
/** 看板を立てる高さの下限。 */
const SIGN_HEIGHT = 0.5

const shade = (c: Rgb, k: number, alpha: number): string =>
  rgba([c[0] * k + 4, c[1] * k + 16, c[2] * k + 20], alpha)
/** 番号から決まる、ばらばらな値(0〜1)。コマごとに変わらない。 */
export const scatter = (n: number): number => {
  const v = Math.sin(n * 127.1 + 3.7) * 43758.5453
  return v - Math.floor(v)
}
const tile = (at: Wall['at'], left: number, bottom: number, right: number, top: number): Spot[] => [
  at(left, bottom),
  at(right, bottom),
  at(right, top),
  at(left, top)
]
/** 高さに合わせた、段の数。 */
const rowsOf = (height: number, step: number, min: number, max: number): number =>
  clamp(Math.round(height / step), min, max)

export class CityLooks {
  readonly neon: Neon

  constructor(
    private readonly painter: Painter,
    private readonly camera: Camera,
    private readonly corners: Corners
  ) {
    this.neon = new Neon(painter)
  }

  /** 壁に描く。面と縁は、先に描いてある。 */
  drawWalls(genre: Genre, site: Site): void {
    const draw: Record<Genre, (site: Site) => void> = {
      game: this.casino,
      video: this.cinema,
      music: this.meter,
      docs: this.office,
      tool: this.factory,
      store: this.warehouse
    }
    draw[genre].call(this, site)
  }

  /** 屋上に足す。屋上より上に出なければnullを返す。 */
  drawRoof(genre: Genre, site: Site): Topping | null {
    switch (genre) {
      case 'game':
        return this.casinoSign(site)
      case 'music':
        this.record(site)
        return null
      case 'docs':
        return { top: this.penthouse(site) }
      case 'tool':
        return { top: this.chimneys(site) }
      case 'store':
        return { top: this.gable(site) }
      case 'video':
        return null
    }
  }

  private columns(wall: Wall, width: number, min: number, max: number): number {
    return clamp(Math.round((wall.half * this.camera.scale) / width), min, max)
  }

  /** カジノ。壁の山形の光が上へ流れ、縁を電球が走る。 */
  private casino({ id, color, height, base, roof, walls, time }: Site): void {
    const { painter, neon, camera } = this
    const other = neonOf(id + 1)
    for (const wall of walls) {
      if (wall.front && height > 0.45) {
        this.chevrons(wall, height, color, other, time)
        continue
      }
      const rows = rowsOf(height, 0.15, 1, 30)
      const columns = this.columns(wall, 7, 2, 5)
      const lamps: [Spot[][], Spot[][], Spot[][]] = [[], [], []]
      for (let r = 0; r < rows; r++) {
        for (let q = 0; q < columns; q++) {
          const level = Math.round(1 + Math.cos(r * 0.8 + q * 1.7 - time * 2.6))
          const spots = tile(wall.at, (q + 0.18) / columns, (r + 0.2) / rows, (q + 0.82) / columns, (r + 0.75) / rows)
          lamps[level]!.push(spots)
        }
      }
      painter.tiles(lamps[0], rgba(color, 0.3))
      painter.tiles(lamps[1], rgba(other, 0.62))
      painter.tiles(lamps[2], rgba(lighten(other, 0.6), 0.95))
    }
    const posts = [...new Set(walls.flatMap((w) => w.corners))].map((i) => [roof[i]!, base[i]!] as const)
    for (const post of posts) neon.tube(post, color, 1.5)
    neon.tube(roof, other, 1.6, 1, true)
    const edges = roof.map((from, i) => [from, roof[(i + 1) % 4]!] as const)
    const gap = clamp(camera.scale * 0.11, 5, 11)
    neon.chase([...posts, ...edges], gap, other, clamp(camera.scale / 40, 1.2, 2.4), time)
  }

  private chevrons({ at }: Wall, height: number, color: Rgb, other: Rgb, time: number): void {
    const count = rowsOf(height, 0.25, 3, 15)
    for (let i = 0; i < count; i++) {
      const v = ((i + 0.2) / count) * 0.95
      const bright = 0.25 + 0.75 * (0.5 + 0.5 * Math.cos(i * 0.95 - time * 3)) ** 2
      const path = [at(0.2, v), at(0.5, v + 0.55 / count), at(0.8, v)]
      this.neon.tube(path, i % 2 ? other : color, 1.5, bright)
    }
  }

  private casinoSign(site: Site): Topping | null {
    const { id, color, area, height, halfWidth, halfDepth, chief, time } = site
    if (height < SIGN_HEIGHT) return null
    const at = this.camera.project([area.x, height, area.z])
    const width = (halfWidth + halfDepth) * this.camera.scale
    const sign = this.neon.sign({ id, at, color, width, chief }, time)
    return { top: sign[1], sign }
  }

  /** 映画館。広い壁に大きなスクリーン、もう片方にフィルム。 */
  private cinema({ color, height, walls, time }: Site): void {
    for (const wall of walls) {
      if (wall.front) this.screen(wall, height, color, time)
      else this.film(wall, height, color, time)
    }
  }

  private screen({ at, half }: Wall, height: number, color: Rgb, time: number): void {
    const { g } = this.painter
    const { scale } = this.camera
    const width = half * 2
    const turn = time * 0.22
    const index = Math.floor(turn)
    const moved = easeOut(clamp((turn - index) * 3))
    const [from, to] = [
      mix(screenColor(index), screenColor(index + 1), moved),
      mix(screenColor(index + 2), screenColor(index + 3), moved)
    ]
    const top = 1 - 0.05 * Math.min(1, width / height)
    const bottom = top - Math.min(height * 0.8, width * 1.15) / height
    const shape = tile(at, 0.07, bottom, 0.93, top)
    const [start, , end] = shape as [Spot, Spot, Spot]
    const fill = g.createLinearGradient(start[0], start[1], end[0], end[1])
    fill.addColorStop(0, rgba(from, 0.95))
    fill.addColorStop(1, rgba(to, 0.95))
    this.painter.polygon(shape, fill, 'rgba(255,255,255,.95)', 1.6)
    // 再生の三角
    const middle = (top + bottom) / 2
    const size = (top - bottom) * 0.2
    this.painter.tiles([[at(0.38, middle - size), at(0.38, middle + size), at(0.68, middle)]], 'rgba(12,24,48,.78)')
    // にじむ光の色は、画像を使い回せるように、決まった色だけを重ねて移す
    const radius = width * scale * 0.85
    this.painter.shine(at(0.5, middle), screenColor(index), radius, 0.3 * (1 - moved))
    this.painter.shine(at(0.5, middle), screenColor(index + 1), radius, 0.3 * moved)

    const under = bottom - 0.03
    const rows = Math.min(12, Math.floor((under * height) / 0.16))
    const lamps: Spot[] = []
    for (let r = 0; r < rows; r++) {
      const v = ((r + 0.5) / rows) * under
      lamps.push(at(0.16, v), at(0.84, v))
    }
    this.painter.segments(lamps, rgba(lighten(color, 0.45), 0.5), clamp(scale / 50, 1, 1.8))
  }

  private film({ at }: Wall, height: number, color: Rgb, time: number): void {
    const count = rowsOf(height, 0.24, 2, 18)
    const moved = time * 0.35
    const step = Math.floor(moved)
    const frames: [Spot[][], Spot[][]] = [[], []]
    const holes: Spot[][] = []
    for (let r = -1; r < count; r++) {
      const start = r + moved - step
      const [bottom, top] = [clamp((start + 0.12) / count), clamp((start + 0.88) / count)]
      if (top - bottom > 0.004) frames[Math.abs(r - step) % 2]!.push(tile(at, 0.24, bottom, 0.76, top))
      for (const offset of [0.2, 0.7]) {
        const v = (start + offset) / count
        if (v <= 0 || v >= 0.97) continue
        for (const u of [0.05, 0.85]) holes.push(tile(at, u, v, u + 0.1, Math.min(1, v + 0.2 / count)))
      }
    }
    this.painter.tiles(frames[0], rgba(color, 0.5))
    this.painter.tiles(frames[1], rgba(lighten(color, 0.35), 0.62))
    this.painter.tiles(holes, rgba(lighten(color, 0.75), 0.9))
  }

  /** 音の大きさを示すメーターのように、壁の灯りが上下する。実際の音とは関係ない。 */
  private meter({ id, color, height, walls, time }: Site): void {
    const [low, high]: [Spot[][], Spot[][]] = [[], []]
    const rows = rowsOf(height, 0.1, 4, 34)
    for (const wall of walls) {
      const columns = this.columns(wall, 6, 3, 6)
      for (let q = 0; q < columns; q++) {
        const x = q + wall.corners[0] * 6 + id
        const wave =
          0.22 * Math.sin(time * 2.1 + x * 1.9) +
          0.16 * Math.sin(time * 3.7 + x * 4.3) +
          0.1 * Math.sin(time * 5.3 + x * 2.7)
        const lit = Math.round(clamp(0.52 + wave, 0.12, 0.98) * rows)
        for (let r = 0; r < lit; r++) {
          const spots = tile(wall.at, (q + 0.16) / columns, (r + 0.2) / rows, (q + 0.84) / columns, (r + 0.82) / rows)
          ;(r > rows * 0.7 ? high : low).push(spots)
        }
      }
    }
    this.painter.tiles(low, rgba(color, 0.78))
    this.painter.tiles(high, rgba(METER_PEAK, 0.95))
  }

  /** 屋上で回るレコード。 */
  private record({ area, height, halfWidth, halfDepth, color, time }: Site): void {
    const { painter, camera } = this
    const { g } = painter
    const [x, y] = camera.project([area.x, height, area.z])
    const radius = Math.min(halfWidth, halfDepth) * 0.8 * camera.scale
    g.fillStyle = 'rgba(6,16,18,.9)'
    g.strokeStyle = rgba(color, 0.85)
    g.lineWidth = 1
    for (const part of [1, 0.72, 0.3]) {
      g.beginPath()
      g.ellipse(x, y, radius * part, radius * part * camera.tilt, 0, 0, 7)
      if (part === 1) g.fill()
      g.stroke()
    }
    const [dx, dy] = [Math.cos(time * 1.4) * radius, Math.sin(time * 1.4) * radius * camera.tilt]
    const shineLine: Spot[] = [[x + dx * 0.3, y + dy * 0.3], [x + dx, y + dy]]
    painter.segments(shineLine, rgba(lighten(color, 0.7), 0.95), 1.6)
  }

  /** オフィスビル。白い窓が、すき間なく並ぶ。 */
  private office({ id, color, height, walls }: Site): void {
    const [lit, dark]: [Spot[][], Spot[][]] = [[], []]
    const rows = rowsOf(height, 0.12, 2, 40)
    for (const wall of walls) {
      const columns = this.columns(wall, 6, 3, 6)
      for (let r = 0; r < rows; r++) {
        for (let q = 0; q < columns; q++) {
          const isDark = scatter(id * 7 + r * 5.1 + q * 17 + wall.corners[0] * 53) < 0.14
          const spots = tile(wall.at, (q + 0.14) / columns, (r + 0.22) / rows, (q + 0.86) / columns, (r + 0.74) / rows)
          ;(isDark ? dark : lit).push(spots)
        }
      }
    }
    this.painter.tiles(dark, rgba(color, 0.14))
    this.painter.tiles(lit, rgba(lighten(color, 0.4), 0.82))
  }

  private penthouse({ area, height, halfWidth, halfDepth, color }: Site): number {
    const { painter, corners } = this
    const [w, d] = [halfWidth / 2, halfDepth / 2]
    const base = corners(area.x, area.z, w, d, height)
    const roof = corners(area.x, area.z, w, d, height + Math.min(0.16, 0.05 + height * 0.06))
    const middle = this.camera.project([area.x, height, area.z])[2]
    base.forEach((a, i) => {
      const j = (i + 1) % 4
      const b = base[j]!
      if ((a[2] + b[2]) / 2 > middle) {
        painter.polygon([a, b, roof[j]!, roof[i]!], shade(color, 0.4, 0.92), rgba(color, 0.8))
      }
    })
    painter.polygon(roof, shade(color, 0.7, 0.95), rgba(color, 0.95))
    return Math.min(...roof.map((p) => p[1]))
  }

  /** 工場。配管と、まばらな灯り。 */
  private factory({ id, color, height, walls }: Site): void {
    const pipes: Spot[] = []
    const lamps: Spot[][] = []
    const rows = rowsOf(height, 0.2, 1, 24)
    for (const { at, corners } of walls) {
      for (const u of [0.14, 0.24, 0.86]) pipes.push(at(u, 0), at(u, 0.92))
      for (let r = 0; r < rows; r++) {
        pipes.push(at(0, (r + 1) / rows), at(1, (r + 1) / rows))
        if (scatter(id * 11 + r * 3.3 + corners[0] * 29) < 0.6) {
          lamps.push(tile(at, 0.36, (r + 0.3) / rows, 0.74, (r + 0.62) / rows))
        }
      }
    }
    this.painter.segments(pipes, rgba(color, 0.34), 1)
    this.painter.tiles(lamps, rgba(WARM, 0.72))
  }

  /** 煙突と煙、ゆっくり明滅する赤い灯り。 */
  private chimneys({ id, area, height, halfWidth, halfDepth, color, time }: Site): number {
    const { painter, camera } = this
    const { g } = painter
    const { scale } = camera
    const rise = Math.min(0.42, 0.1 + height * 0.3)
    const thickness = clamp(Math.min(halfWidth, halfDepth) * scale * 0.34, 2, 8)
    const pair = halfWidth * scale > 13
    let highest = Infinity
    for (const i of pair ? [0, 1] : [0]) {
      const x = area.x + (pair ? (i ? 0.45 : -0.45) * halfWidth : 0)
      const z = area.z + (i ? -0.3 : 0.3) * halfDepth
      const foot = camera.project([x, height, z])
      const top = camera.project([x, height + rise * (i ? 0.72 : 1), z])
      const band: Spot = [foot[0] + (top[0] - foot[0]) * 0.72, foot[1] + (top[1] - foot[1]) * 0.72]
      g.lineCap = 'butt'
      painter.segments([foot, top], shade(color, 0.55, 1), thickness)
      painter.segments([band, top], rgba(color, 0.95), thickness)
      g.lineCap = 'round'
      if (height > 0.16) {
        for (let j = 0; j < 3; j++) {
          const age = (time * 0.28 + j / 3 + scatter(id + i)) % 1
          const puff: Spot = [top[0] + age * age * scale * 0.22, top[1] - age * scale * 0.42]
          painter.shine(puff, color, (0.05 + 0.15 * age) * scale, (1 - age) * 0.3 * Math.min(1, age * 6))
        }
      }
      const blink = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(time * 2.4 + id + i * 2))
      painter.shine(top, WARNING, clamp(scale * 0.12, 5, 12), blink * 0.95)
      highest = Math.min(highest, top[1])
    }
    return highest
  }

  /** 窓のない倉庫。同じ箱を積み上げる。 */
  private warehouse({ id, color, height, walls }: Site): void {
    const tiers = rowsOf(height, 0.36, 1, 16)
    const [ribs, seams]: [Spot[], Spot[]] = [[], []]
    const shaded: Spot[][] = []
    for (const { at, corners } of walls) {
      for (let r = 0; r < tiers; r++) {
        if ((r + corners[0] + id) % 2) shaded.push(tile(at, 0, r / tiers, 1, (r + 1) / tiers))
        for (let i = 1; i < 9; i++) ribs.push(at(i / 9, (r + 0.12) / tiers), at(i / 9, (r + 0.88) / tiers))
        seams.push(at(0, (r + 1) / tiers), at(1, (r + 1) / tiers))
      }
    }
    this.painter.tiles(shaded, 'rgba(6,14,16,.42)')
    this.painter.segments(ribs, rgba(color, 0.36), 1)
    this.painter.segments(seams, rgba(color, 0.85), 1.5)
  }

  /** 三角の屋根。 */
  private gable({ area, height, halfWidth, halfDepth, color, roof }: Site): number {
    const top = height + Math.min(0.2, Math.min(halfWidth, halfDepth) * 0.7)
    const left = this.camera.project([area.x - halfWidth, top, area.z])
    const right = this.camera.project([area.x + halfWidth, top, area.z])
    const [a, b, c, d] = roof as [Projected, Projected, Projected, Projected]
    const parts: [Projected[], number][] = [
      [[a, b, right, left], 0.62],
      [[d, c, right, left], 0.5],
      [[a, d, left], 0.36],
      [[b, c, right], 0.3]
    ]
    const depth = (points: Projected[]): number => points.reduce((sum, p) => sum + p[2], 0) / points.length
    for (const [points, bright] of parts.sort((p, q) => depth(p[0]) - depth(q[0]))) {
      this.painter.polygon(points, shade(color, bright, 0.96), rgba(color, 0.9), 1.1)
    }
    return Math.min(left[1], right[1])
  }
}

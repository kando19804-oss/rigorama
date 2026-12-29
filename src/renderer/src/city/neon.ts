import { clamp, lighten, rgba, type Rgb } from '../color'
import type { Painter, Spot } from '../scene/painter'
import { NEON, neonOf } from './genres'

/** カジノの電飾。管、電球、屋上の看板、夜空へ振る光。 */

const BULB = '#fff6d8'
/** 電球の並びが1つ進む回数(1秒あたり)。3つに1つが消えるので、1つの電球は1秒に1回明滅する。 */
const CHASE = 3
/** 看板の大きさに対する、「777」の枠の幅と高さの半分。 */
const MAIN_WIDTH = 2.5
const MAIN_HEIGHT = 1.25

type Shape = readonly Spot[]
export type SignBox = [left: number, top: number, right: number, bottom: number]

/** 円の上に並べた点。 */
const round = (count: number, radius: (i: number) => number): Shape =>
  Array.from({ length: count }, (_, i) => {
    const angle = (i / count) * Math.PI * 2
    return [Math.sin(angle) * radius(i), -Math.cos(angle) * radius(i)] as const
  })
const mirrored = (half: Shape): Shape => [...half, ...half.map(([x, y]) => [-x, y] as const).reverse()]

/** 看板の絵。中心が0で、幅と高さが約2。星、ダイヤ、スペード、王冠、チップ。 */
const SIGNS: readonly (readonly Shape[])[] = [
  [round(10, (i) => (i % 2 ? 0.45 : 1.08))],
  [round(4, (i) => (i % 2 ? 0.8 : 1.1)), round(4, (i) => (i % 2 ? 0.4 : 0.55))],
  [mirrored([[0, -1.05], [0.5, -0.45], [0.95, 0.1], [0.8, 0.55], [0.35, 0.6], [0.1, 0.4], [0.3, 1.05]])],
  [[[-1, 0.75], [-1.05, -0.6], [-0.45, 0.05], [0, -0.95], [0.45, 0.05], [1.05, -0.6], [1, 0.75]]],
  [round(14, () => 1), round(14, () => 0.6)]
]
const SEVEN: Shape = [[-0.8, -0.95], [0.8, -0.95], [0.8, -0.55], [0.05, 1], [-0.45, 1], [0.25, -0.45], [-0.8, -0.45]]

/** 屋上のいちばん上の真ん中。 */
export interface Rooftop {
  id: number
  at: Spot
  color: Rgb
  /** 画面の上での、屋上のおよその幅。 */
  width: number
  /** 街でいちばん高いカジノか。 */
  chief: boolean
}

export class Neon {
  constructor(private readonly painter: Painter) {}

  /** ネオン管。にじむ光の上に、明るい芯を重ねる。 */
  tube(path: Shape, color: Rgb, width: number, alpha = 1, closed = false): void {
    const { g } = this.painter
    g.beginPath()
    path.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)))
    if (closed) g.closePath()
    for (const [spread, shade, strength] of [
      [4.5, color, 0.2],
      [2.2, color, 0.4],
      [1, lighten(color, 0.68), 1]
    ] as const) {
      g.strokeStyle = rgba(shade, strength * alpha)
      g.lineWidth = width * spread
      g.stroke()
    }
  }

  /** 線に沿って電球を並べ、灯りを走らせる。 */
  chase(lines: readonly (readonly [Spot, Spot])[], gap: number, color: Rgb, size: number, time: number): void {
    const [lit, dim]: [Spot[], Spot[]] = [[], []]
    const beat = Math.floor(time * CHASE)
    let index = 0
    for (const [from, to] of lines) {
      const count = clamp(Math.round(Math.hypot(to[0] - from[0], to[1] - from[1]) / gap), 2, 30)
      for (let i = 0; i < count; i++) {
        const at = [from[0] + ((to[0] - from[0]) * i) / count, from[1] + ((to[1] - from[1]) * i) / count] as const
        ;((index++ + beat) % 3 ? dim : lit).push(at)
      }
    }
    this.bulbs(dim, rgba(color, 0.6), size * 0.65)
    this.bulbs(lit, BULB, size)
  }

  /** 屋上の看板。名札を重ねない場所を返す。 */
  sign({ id, at: [x, base], color, width, chief }: Rooftop, time: number): SignBox {
    const { painter } = this
    const other = neonOf(id + 1)
    const size = clamp(width * 0.42, 10, 24) * (chief ? 1.25 : 1)
    const y = base - size * (chief ? 1.75 : 1.7)
    const post = size * (chief ? 1.6 : 0.35)
    const posts: Spot[] = [-post, post].flatMap((dx): Spot[] => [[x + dx, base], [x + dx, y + size * 0.9]])
    painter.segments(posts, rgba(color, 0.7), 1.5)
    painter.shine([x, y], color, size * (chief ? 4.2 : 2.8), 0.42)
    if (chief) this.mainSign(x, y, size, color, other, time)
    else {
      SIGNS[id % SIGNS.length]!.forEach((shape, i) => {
        this.tube(shape.map(([dx, dy]) => [x + dx * size, y + dy * size]), i ? other : color, clamp(size / 8, 1.3, 2.6), 1, true)
      })
    }
    const [halfWidth, halfHeight] = chief ? [MAIN_WIDTH + 0.1, MAIN_HEIGHT + 0.15] : [1.2, 1.2]
    return [x - halfWidth * size, y - halfHeight * size, x + halfWidth * size, y + halfHeight * size]
  }

  /** 屋上から夜空へ振る、2本の光。lengthは画面の上での長さ。 */
  beams([x, y]: Spot, color: Rgb, length: number, time: number, phase: number): void {
    const { g } = this.painter
    g.globalCompositeOperation = 'lighter'
    for (const side of [-1, 1]) {
      const angle = side * (0.3 + 0.2 * Math.sin(time * 0.45 + phase + side)) + 0.05
      const [dx, dy] = [Math.sin(angle), -Math.cos(angle)]
      const [endX, endY] = [x + dx * length, y + dy * length]
      const spread = length * 0.075
      const fill = g.createLinearGradient(x, y, endX, endY)
      fill.addColorStop(0, rgba(lighten(color, 0.4), 0.34))
      fill.addColorStop(0.5, rgba(color, 0.1))
      fill.addColorStop(1, rgba(color, 0))
      const outline = [
        [x - 1.5, y],
        [endX + dy * spread, endY - dx * spread],
        [endX - dy * spread, endY + dx * spread],
        [x + 1.5, y]
      ] as const
      this.painter.polygon(outline, fill)
    }
    g.globalCompositeOperation = 'source-over'
  }

  /** いちばん高いカジノだけの、電球で囲んだ大きな「777」。 */
  private mainSign(x: number, y: number, size: number, color: Rgb, other: Rgb, time: number): void {
    const { g } = this.painter
    const [w, h] = [size * MAIN_WIDTH, size * MAIN_HEIGHT]
    g.fillStyle = 'rgba(12,6,20,.82)'
    g.fillRect(x - w, y - h, w * 2, h * 2)
    const frame = (gap: number): Spot[] => [
      [x - w - gap, y - h - gap],
      [x + w + gap, y - h - gap],
      [x + w + gap, y + h + gap],
      [x - w - gap, y + h + gap]
    ]
    this.tube(frame(0), color, 1.8, 1, true)
    for (const place of [-1, 0, 1]) {
      const digit = SEVEN.map(([dx, dy]) => [x + (place * 1.5 + dx * 0.62) * size, y + dy * size * 0.72] as const)
      this.tube(digit, NEON[2], clamp(size / 11, 1.3, 2.4), 1, true)
    }
    const corners = frame(4)
    const edges = corners.map((from, i) => [from, corners[(i + 1) % 4]!] as const)
    this.chase(edges, size * 0.4, other, 1.9, time)
  }

  private bulbs(spots: readonly Spot[], color: string, size: number): void {
    const { g } = this.painter
    g.fillStyle = color
    g.beginPath()
    for (const [x, y] of spots) g.rect(x - size, y - size, size * 2, size * 2)
    g.fill()
  }
}

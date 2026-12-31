import { clamp, mix, rgba, type Rgb } from '../color'
import { between, seeded } from '../tank/dice'
import type { ForestSpace } from './space'

const CIRCLE = Math.PI * 2
/** 遠くの木の列の、距離、本数、色。 */
const ROWS: readonly { d: number; count: number; tone: Rgb }[] = [
  { d: 72, count: 9, tone: [30, 80, 90] },
  { d: 56, count: 12, tone: [24, 68, 78] },
  { d: 45, count: 15, tone: [19, 56, 65] },
  { d: 37, count: 18, tone: [15, 46, 54] }
]
const TUFTS = 816
/** 左右それぞれの、手前のシダの数。 */
const FERNS = 8
/** 月明かりの当たる、草地の真ん中の距離。 */
export const GLADE = 12.6
const GRASS: Rgb = [44, 120, 122]
const LIT_GRASS: Rgb = [190, 245, 215]

/** あまり動かない背景。奥の森、地面、手前のシダの3枚。 */
export class Scenery {
  private readonly back = newPage()
  private readonly ground = newPage()
  private readonly front = newPage()
  /** 描いてあるときの、森の深さ。まだなら-1。 */
  private painted = -1
  private ratio = 1

  constructor(
    private readonly space: ForestSpace,
    /** 壁紙か。アイコンの文字が読めるように、左の端を暗くする。 */
    private readonly shaded: boolean
  ) {}

  resize(ratio: number): void {
    this.ratio = ratio
    this.painted = -1
  }

  /** 紙を小さくして、使っていたメモリを返す。 */
  release(): void {
    this.painted = -1
    for (const { canvas } of [this.back, this.ground, this.front]) canvas.width = canvas.height = 1
  }

  /**
   * 森の深さが変わっていれば描き直し、trueを返す。深さを変えても、前からあるものの場所は変わらない。
   */
  prepare(depth: number): boolean {
    const step = Math.round(depth * 40) / 40
    if (step === this.painted) return false
    this.painted = step
    const { width, height } = this.space
    for (const g of [this.back, this.ground, this.front]) {
      fitPage(g, width, height, this.ratio)
      g.lineCap = g.lineJoin = 'round'
    }
    this.paintBack(step)
    this.paintGround(step)
    this.paintFront(step)
    return true
  }

  drawBack(g: CanvasRenderingContext2D): void {
    this.put(g, this.back)
  }

  drawGround(g: CanvasRenderingContext2D): void {
    this.put(g, this.ground)
  }

  drawFront(g: CanvasRenderingContext2D): void {
    this.put(g, this.front)
  }

  private put(g: CanvasRenderingContext2D, { canvas }: CanvasRenderingContext2D): void {
    g.drawImage(canvas, 0, 0, this.space.width, this.space.height)
  }

  /** 空と、奥の森と、その間の霧。 */
  private paintBack(depth: number): void {
    const { back: g, space } = this
    const { width, height } = space
    const sky = g.createLinearGradient(0, 0, 0, height)
    for (const [at, color] of [[0, '#061319'], [0.42, '#0a222a'], [0.6, '#123a42'], [0.66, '#0c2a31'], [1, '#050f13']] as const) {
      sky.addColorStop(at, color)
    }
    g.fillStyle = sky
    g.fillRect(0, 0, width, height)
    const random = seeded(20261231)
    const shown = 0.15 + 0.85 * depth
    ROWS.forEach(({ d, count, tone }, row) => {
      const scale = space.scaleAt(d)
      const y = space.screenY(0, d)
      const trees = Math.round((count * 1.47 * width) / height / 1.6)
      for (let i = 0; i < trees; i++) {
        const x = ((i + between(random, 0.1, 0.9)) / trees) * width * 1.1 - width * 0.05
        const tall = between(random, 17, 24) * scale
        const wide = between(random, 0.24, 0.46) * scale
        const lean = between(random, -0.03, 0.03) * tall
        const own = seeded(Math.floor(random() * 2 ** 32))
        g.globalAlpha = clamp((shown - random()) * 12) // 深くなるにつれて、1本ずつ現れる
        if (!g.globalAlpha) continue
        g.fillStyle = rgba(tone, 0.5 + row * 0.1)
        g.beginPath()
        g.moveTo(x - wide, y + 2)
        g.quadraticCurveTo(x - wide * 0.4, y - tall * 0.4, x + lean - wide * 0.25, y - tall)
        g.lineTo(x + lean + wide * 0.25, y - tall)
        g.quadraticCurveTo(x + wide * 0.4, y - tall * 0.4, x + wide, y + 2)
        g.fill()
        for (let j = 0; j < 9; j++) {
          const [angle, away] = [own() * CIRCLE, own() * 0.24 * tall]
          const [cx, cy] = [x + lean + Math.cos(angle) * away, y - tall * 0.88 + Math.sin(angle) * away * 0.7]
          const radius = between(own, 0.16, 0.28) * tall
          const crown = g.createRadialGradient(cx, cy, 0, cx, cy, radius)
          crown.addColorStop(0, rgba(tone, 0.22))
          crown.addColorStop(1, rgba(tone, 0))
          g.fillStyle = crown
          g.fillRect(cx - radius, cy - radius, radius * 2, radius * 2)
        }
      }
      g.globalAlpha = 1
      const mist = g.createLinearGradient(0, y - height * 0.16, 0, y + 6)
      mist.addColorStop(0, 'rgba(60,140,150,0)')
      mist.addColorStop(1, `rgba(60,140,150,${0.02 + depth * 0.13})`)
      g.fillStyle = mist
      g.fillRect(0, y - height * 0.16, width, height * 0.16 + 6)
    })
  }

  /** 地面と、月明かりの当たる草地と、下草。 */
  private paintGround(depth: number): void {
    const { ground: g, space } = this
    const { width, height } = space
    const top = space.screenY(0, 40) - 4
    const soil = g.createLinearGradient(0, top, 0, height)
    soil.addColorStop(0, 'rgba(18,54,62,0)')
    soil.addColorStop(0.06, 'rgba(15,46,53,.95)')
    soil.addColorStop(0.45, 'rgba(9,30,36,1)')
    soil.addColorStop(1, 'rgba(4,13,17,1)')
    g.fillStyle = soil
    g.fillRect(0, top, width, height - top)
    g.save()
    g.translate(width / 2, space.screenY(0, GLADE))
    g.scale(1, 0.2)
    const glade = g.createRadialGradient(0, 0, 0, 0, 0, width * 0.36)
    glade.addColorStop(0, 'rgba(120,205,200,.26)')
    glade.addColorStop(0.55, 'rgba(90,180,182,.11)')
    glade.addColorStop(1, 'rgba(90,180,182,0)')
    g.fillStyle = glade
    g.fillRect(-width, -width, width * 2, width * 2)
    g.restore()

    const random = seeded(77)
    const tufts = Array.from({ length: TUFTS }, () => ({
      ...{ d: 5.2 + random() ** 1.5 * 28, u: between(random, -1.05, 1.05), size: random(), order: random() }
    }))
    const shown = 0.14 + 0.86 * depth
    for (const { d, u, size, order } of tufts.sort((a, b) => b.d - a.d)) {
      const alpha = clamp((shown - order) * 12)
      if (!alpha) continue
      const scale = space.scaleAt(d)
      const [x, y] = [space.screenU(u), space.screenY(0, d)]
      const lit = clamp(1 - Math.hypot(u / 0.5, (d - GLADE) / 7))
      const length = (0.08 + size * 0.13) * (0.75 + depth * 0.75) * scale * (lit > 0.3 ? 0.75 : 1)
      g.strokeStyle = rgba(mix(GRASS, LIT_GRASS, lit * 0.6), (0.16 + lit * 0.42) * (1 - clamp((d - 10) / 26) * 0.6) * alpha)
      g.lineWidth = clamp(scale / 110, 0.5, 1.3)
      g.beginPath()
      for (let j = 0; j < 4; j++) {
        const lean = (j - 1.5) * 0.3 + (size - 0.5) * 0.3
        const root = x + j * 1.6
        g.moveTo(root, y)
        g.quadraticCurveTo(root + lean * length * 0.3, y - length * 0.6, root + lean * length, y - length * (1 - Math.abs(lean) * 0.3))
      }
      g.stroke()
    }
  }

  /** いちばん手前の、暗いシダと、画面の端の暗がり。 */
  private paintFront(depth: number): void {
    const { front: g, space } = this
    const { width, height } = space
    const random = seeded(15)
    const size = 0.55 + depth * 0.75
    for (let i = FERNS - 1; i >= 0; i--) {
      const grown = clamp(1 + 7 * depth - i)
      for (const side of [0, 1]) {
        const x = 0.02 + (0.36 * i) / FERNS + between(random, 0, 0.03)
        const [low, length, lean] = [between(random, 4, 26), between(random, 0.1, 0.17), between(random, -0.2, 0.35)]
        if (grown <= 0) continue
        fern(g, width * (side ? 1 - x : x), height + low, height * length * size * grown, side ? -lean : lean)
      }
    }
    const edge = g.createRadialGradient(width / 2, height * 0.5, height * 0.45, width / 2, height * 0.5, Math.max(width, height) * 0.75)
    edge.addColorStop(0, 'rgba(3,10,13,0)')
    edge.addColorStop(1, 'rgba(3,10,13,.55)')
    g.fillStyle = edge
    g.fillRect(0, 0, width, height)
    if (!this.shaded) return
    const shade = g.createLinearGradient(0, 0, width * 0.2, 0)
    shade.addColorStop(0, 'rgba(3,10,13,.62)')
    shade.addColorStop(0.45, 'rgba(3,10,13,.42)')
    shade.addColorStop(1, 'rgba(3,10,13,0)')
    g.fillStyle = shade
    g.fillRect(0, 0, width * 0.2, height)
  }
}

/** シダの一株。7本の葉に、左右の小さな葉が並ぶ。 */
function fern(g: CanvasRenderingContext2D, x: number, y: number, length: number, lean: number): void {
  for (let i = 0; i < 7; i++) {
    const angle = lean + (i - 3) * 0.3
    const long = length * (1 - Math.abs(i - 3) * 0.09)
    const [cx, cy] = [x + Math.sin(angle) * long * 0.5, y - Math.cos(angle) * long * 0.75]
    const [ex, ey] = [x + Math.sin(angle) * long, y - Math.cos(angle) * long * 0.8]
    g.strokeStyle = 'rgba(70,150,150,.3)'
    g.lineWidth = 1
    g.beginPath()
    g.moveTo(x, y)
    g.quadraticCurveTo(cx, cy, ex, ey)
    g.stroke()
    g.fillStyle = 'rgba(6,20,25,.96)'
    g.strokeStyle = 'rgba(76,160,158,.26)'
    g.lineWidth = 0.8
    for (let j = 1; j < 13; j++) {
      const t = j / 13
      const v = 1 - t
      const [px, py] = [v * v * x + 2 * t * v * cx + t * t * ex, v * v * y + 2 * t * v * cy + t * t * ey]
      const wide = length * 0.15 * (1 - t * 0.85)
      for (const side of [-1, 1]) {
        const out = angle + side * 1.15
        const to = (turn: number, reach: number): [number, number] => [px + Math.sin(turn) * wide * reach, py - Math.cos(turn) * wide * reach]
        g.beginPath()
        g.moveTo(px, py)
        g.quadraticCurveTo(...to(out - 0.3 * side, 0.7), ...to(out, 1))
        g.quadraticCurveTo(...to(out + 0.4 * side, 0.5), px, py)
        g.fill()
        g.stroke()
      }
    }
  }
}

/** 紙を、画面の大きさと細かさに合わせる。中身は消える。 */
export function fitPage(g: CanvasRenderingContext2D, width: number, height: number, ratio: number): void {
  g.canvas.width = Math.max(1, Math.round(width * ratio))
  g.canvas.height = Math.max(1, Math.round(height * ratio))
  g.setTransform(ratio, 0, 0, ratio, 0, 0)
}

const newPage = (): CanvasRenderingContext2D => {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 1
  return canvas.getContext('2d')!
}

import { clamp, mix, rgba, type Rgb } from '../color'
import { hash, seeded } from '../tank/dice'
import type { Tree } from './plants'
import { shapeOf, type Branch, type Shape } from './shape'

/** 遠くのものがなじんでいく、霧の色と、月明かりになじませる色。 */
export const HAZE: Rgb = [30, 78, 88]
const MOONLIT: Rgb = [104, 176, 182]
/** 枯れ木の色と、幹の中の色。 */
const BARE: Rgb = [120, 136, 140]
const BARK: Rgb = [9, 30, 36]
const PALE: Rgb = [235, 250, 245]
const LIGHT: Rgb = [240, 255, 246]
const CIRCLE = Math.PI * 2
/** 葉の明るさの段。同じ段のものは、まとめて1回で塗る。 */
const TONES = [0.24, 0.4, 0.6, 0.86] as const
/** 絵の周りに残す幅(ピクセル)。 */
const EDGE = 13
const ROOT = 16

/** ためておく、木の絵。 */
export interface TreeArt {
  canvas: HTMLCanvasElement
  /** 絵の大きさと、その中の根元の位置(ピクセル)。 */
  width: number
  height: number
  rootX: number
  rootY: number
  /** 描いたときの、木の高さ(ピクセル)と、そのときの茂り方。 */
  tall: number
  rich: number
  /** 高さに対する、葉の広がり。 */
  wide: number
}

interface Pair {
  leafy: TreeArt | null
  withered: TreeArt | null
}

/** 木の絵を持っておく棚。大きな絵が多いので、使わなくなったものはすぐに捨て、メモリを返す。 */
export class TreeShelf {
  private readonly pairs = new Map<Tree, Pair>()

  get(tree: Tree): Pair {
    let pair = this.pairs.get(tree)
    if (!pair) this.pairs.set(tree, (pair = { leafy: null, withered: null }))
    return pair
  }

  put(tree: Tree, look: keyof Pair, art: TreeArt | null): void {
    const pair = this.get(tree)
    discard(pair[look])
    pair[look] = art
  }

  /** ここにない木の絵を捨てる。 */
  keep(trees: ReadonlySet<unknown>): void {
    for (const [tree, pair] of this.pairs) {
      if (trees.has(tree)) continue
      discard(pair.leafy)
      discard(pair.withered)
      this.pairs.delete(tree)
    }
  }
}

function discard(art: TreeArt | null): void {
  if (art) art.canvas.width = art.canvas.height = 0
}

/** 茂り方は、プロセスの数が少し変わっただけでは、描き直さない。 */
export const richStep = (processes: number): number => Math.round(Math.log2(Math.max(1, processes)) * 2)

/** 奥にあるものほど、霧に近い色にする度合い。 */
const hazeAt = (d: number): number => clamp((d - 9) / 26) * 0.62

/** tallは、画面での高さ(ピクセル)。viewは、画面の高さ。witheredなら、葉を落とした姿にする。 */
export function paintTree(tree: Tree, tall: number, view: number, ratio: number, withered: boolean): TreeArt {
  const { app, d } = tree
  const key = app.name.toLowerCase()
  const shape = shapeOf(key, app.kind, app.count, clamp((tall / view) * 5, 0.8, 2.6))
  const width = Math.ceil(shape.wide * tall * 2 + EDGE * 2)
  const height = Math.ceil(tall * 1.05 + ROOT * 2)
  const canvas = document.createElement('canvas')
  canvas.width = Math.ceil(width * ratio)
  canvas.height = Math.ceil(height * ratio)
  const g = canvas.getContext('2d')!
  g.lineCap = g.lineJoin = 'round'
  const [rootX, rootY] = [width / 2, height - ROOT]
  g.setTransform(ratio, 0, 0, ratio, rootX * ratio, rootY * ratio)

  const far = hazeAt(d)
  const color = mix(withered ? BARE : mix(app.look.color, MOONLIT, 0.4), HAZE, far)
  const dim = 1 - far * 0.55
  const pen = clamp(tall / 330, 0.55, 1.5)
  paintShadow(g, tall)
  if (!withered) paintHaze(g, shape, tall, color, dim)
  const edge = mix(color, PALE, 0.18)
  for (const branch of shape.branches) {
    if (branch.from * tall > 2.2) paintTrunk(g, branch, tall, { edge, color, inside: mix(BARK, HAZE, far * 0.5), dim, pen, key })
    else paintTwig(g, branch, tall, rgba(edge, (branch.order > 3 ? 0.42 : 0.62) * dim))
  }
  g.strokeStyle = rgba(color, (withered ? 0.5 : 0.34) * dim)
  g.lineWidth = pen * 0.7
  g.beginPath()
  for (const [x0, y0, x1, y1, x2, y2] of shape.strands) {
    g.moveTo(x0 * tall, -y0 * tall)
    g.quadraticCurveTo(x1 * tall, -y1 * tall, x2 * tall, -y2 * tall)
  }
  g.stroke()
  if (!withered) {
    paintLeaves(g, shape, tall, view, color, dim)
    if (app.kind === 'big') paintLanterns(g, shape, tall, color, key)
  }
  return { canvas, width, height, rootX, rootY, tall, rich: richStep(app.count), wide: shape.wide }
}

/** 根元の影。 */
function paintShadow(g: CanvasRenderingContext2D, tall: number): void {
  g.fillStyle = 'rgba(2,9,12,.42)'
  g.beginPath()
  g.ellipse(0, 1, tall * 0.085 + 3, tall * 0.014 + 1.5, 0, 0, CIRCLE)
  g.fill()
}

/** 葉のかたまりの、にじむ光。 */
function paintHaze(g: CanvasRenderingContext2D, { leaves }: Shape, tall: number, color: Rgb, dim: number): void {
  const cells = new Map<number, { x: number; y: number; count: number }>()
  for (const { x, y } of leaves) {
    const key = Math.round(x * 7) * 1000 + Math.round(y * 7)
    const cell = cells.get(key)
    if (!cell) cells.set(key, { x, y, count: 1 })
    else {
      cell.x += x
      cell.y += y
      cell.count++
    }
  }
  const radius = tall * 0.13
  const glow = g.createRadialGradient(0, 0, 0, 0, 0, radius)
  glow.addColorStop(0, rgba(color, 1))
  glow.addColorStop(1, rgba(color, 0))
  g.fillStyle = glow
  for (const { x, y, count } of cells.values()) {
    const [cx, cy] = [(x / count) * tall, (-y / count) * tall]
    g.globalAlpha = 0.085 * dim * Math.min(1, count / 6)
    g.translate(cx, cy)
    g.fillRect(-radius, -radius, radius * 2, radius * 2)
    g.translate(-cx, -cy)
  }
  g.globalAlpha = 1
}

interface Bark {
  edge: Rgb
  color: Rgb
  inside: Rgb
  dim: number
  pen: number
  key: string
}

/** 太い幹と枝。両側の縁を光らせる。 */
function paintTrunk(g: CanvasRenderingContext2D, branch: Branch, tall: number, { edge, color, inside, dim, pen, key }: Bark): void {
  const { curve, from, to, order } = branch
  const [x0, y0, x1, y1, x2, y2] = curve
  const steps = 9
  const left: [number, number][] = []
  const right: [number, number][] = []
  for (let i = 0; i <= steps; i++) {
    const t = i / steps
    const v = 1 - t
    const x = v * v * x0 + 2 * t * v * x1 + t * t * x2
    const y = v * v * y0 + 2 * t * v * y1 + t * t * y2
    const [dx, dy] = [2 * v * (x1 - x0) + 2 * t * (x2 - x1), 2 * v * (y1 - y0) + 2 * t * (y2 - y1)]
    const size = Math.hypot(dx, dy) || 1
    const flare = order ? 1 : 1 + 1.15 * v ** 5 // 根元は広がる
    const half = ((from + (to - from) * t) * tall * flare) / 2
    left.push([x * tall - (dy / size) * half, -y * tall - (dx / size) * half])
    right.push([x * tall + (dy / size) * half, -y * tall + (dx / size) * half])
  }
  const trace = (points: readonly [number, number][]): void => points.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)))
  g.beginPath()
  trace(left)
  for (const [x, y] of [...right].reverse()) g.lineTo(x, y)
  g.closePath()
  g.fillStyle = rgba(inside, 0.96)
  g.fill()
  g.lineWidth = pen * (order ? 0.9 : 1.15)
  for (const [side, lit] of [[left, 0.55], [right, 0.95]] as const) {
    g.beginPath()
    trace(side)
    g.strokeStyle = rgba(edge, lit * dim)
    g.stroke()
  }
  if (order || from * tall <= 7) return
  // 樹皮の筋
  const random = seeded(hash(key))
  g.strokeStyle = rgba(color, 0.26 * dim)
  g.lineWidth = pen * 0.7
  g.beginPath()
  for (let j = -1; j <= 1; j++) {
    for (let i = 0; i <= 7; i++) {
      const at = Math.round((0.04 + (i / 7) * 0.86) * steps)
      const [a, b] = [left[at]!, right[at]!]
      const x = a[0] + (b[0] - a[0]) * (0.5 + j * 0.24 + (random() - 0.5) * 0.1)
      const y = a[1] + (b[1] - a[1]) * (0.5 + j * 0.24)
      if (i) g.lineTo(x, y)
      else g.moveTo(x, y)
    }
  }
  g.stroke()
}

function paintTwig(g: CanvasRenderingContext2D, { curve, from }: Branch, tall: number, style: string): void {
  const [x0, y0, x1, y1, x2, y2] = curve
  g.beginPath()
  g.moveTo(x0 * tall, -y0 * tall)
  g.quadraticCurveTo(x1 * tall, -y1 * tall, x2 * tall, -y2 * tall)
  g.strokeStyle = style
  g.lineWidth = Math.max(0.5, from * tall * 0.8)
  g.stroke()
}

/** 上のほうと、右の葉ほど明るい。 */
function paintLeaves(
  g: CanvasRenderingContext2D,
  { leaves }: Shape,
  tall: number,
  view: number,
  color: Rgb,
  dim: number
): void {
  const largest = 2.6 + view / 420
  const paths = TONES.map(() => new Path2D())
  for (const { x, y, size, angle, tone } of leaves) {
    const lit = clamp(tone * 0.62 + y * 0.34 + x * 0.16)
    const path = paths[Math.min(TONES.length - 1, Math.floor(lit * TONES.length))]!
    const length = clamp(size * tall, 0.9, largest)
    const [cx, cy] = [x * tall, -y * tall]
    if (length < 2.1) {
      path.moveTo(cx + length * 0.5, cy)
      path.arc(cx, cy, length * 0.5, 0, CIRCLE)
      continue
    }
    const [dx, dy] = [Math.cos(angle) * length, Math.sin(angle) * length]
    path.moveTo(cx - dx, cy - dy)
    path.quadraticCurveTo(cx - dy * 0.62, cy + dx * 0.62, cx + dx, cy + dy)
    path.quadraticCurveTo(cx + dy * 0.62, cy - dx * 0.62, cx - dx, cy - dy)
  }
  paths.forEach((path, i) => {
    g.fillStyle = rgba(mix(color, LIGHT, i === TONES.length - 1 ? 0.42 : i * 0.07), TONES[i]! * dim)
    g.fill(path)
  })
}

/** ゲームの大きな木に下がる、灯り。 */
function paintLanterns(g: CanvasRenderingContext2D, { leaves }: Shape, tall: number, color: Rgb, key: string): void {
  const random = seeded(hash(`${key}灯`))
  const radius = tall * 0.0085
  for (let i = 0; i < 16; i++) {
    const leaf = leaves[Math.floor(random() * leaves.length)]
    if (!leaf) return
    const [x, y] = [leaf.x * 0.92 * tall, -leaf.y * 0.9 * tall]
    const low = y + tall * (0.02 + 0.04 * random())
    g.strokeStyle = rgba(color, 0.4)
    g.lineWidth = 0.7
    g.beginPath()
    g.moveTo(x, y)
    g.lineTo(x, low)
    g.stroke()
    const glow = g.createRadialGradient(x, low, 0, x, low, radius * 5)
    glow.addColorStop(0, 'rgba(255,246,196,.75)')
    glow.addColorStop(0.25, 'rgba(255,236,170,.35)')
    glow.addColorStop(1, 'rgba(255,236,170,0)')
    g.fillStyle = glow
    g.fillRect(x - radius * 5, low - radius * 5, radius * 10, radius * 10)
  }
}

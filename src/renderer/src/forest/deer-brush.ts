import { clamp, mix, rgba, type Rgb } from '../color'
import { figureOf, type Figure, type Point3, type Tube } from './figure'
import type { Deer } from './gait'

const LINE: Rgb = [214, 240, 236]
const BODY: Rgb = [22, 60, 66]
const GLOW: Rgb = [120, 225, 230]
const HORN: Rgb = [236, 246, 232]
const SPOT: Rgb = [244, 250, 238]
const CIRCLE = Math.PI * 2
/** 肩の高さの何倍まで、絵が広がるか。上には角がある分、少し広くする。 */
const REACH = 1.75
const LIFT = 1.12
/** 紙を広げる単位(ピクセル)。近づくたびに、少しずつ作り直さないようにする。 */
const PAGE_STEP = 256

/** 森の座標から、画面の位置と、その距離での1の長さを求める。 */
export type Project = (x: number, y: number, d: number) => readonly [x: number, y: number, scale: number]

/** 画面での、断面の真ん中と太さ。 */
type Disc = readonly [x: number, y: number, radius: number]

/** 鹿を、光る線と、暗い体で描く。 */
export class DeerBrush {
  /** 体を描いておく紙。輪郭の中を抜くので、画面には直に描けない。 */
  private readonly g = document.createElement('canvas').getContext('2d')!
  private pen = 1

  release(): void {
    this.g.canvas.width = this.g.canvas.height = 1
  }

  /** ratioは、画面の細かさ。 */
  draw(target: CanvasRenderingContext2D, deer: Deer, project: Project, alpha: number, ratio: number): void {
    const { g } = this
    const { canvas } = g
    const [cx, cy, scale] = project(deer.x, 0.9, deer.d)
    const reach = Math.ceil(scale * REACH)
    const side = Math.ceil(reach * 2 * ratio)
    if (canvas.width < side) canvas.width = canvas.height = Math.ceil(side / PAGE_STEP) * PAGE_STEP
    g.setTransform(1, 0, 0, 1, 0, 0)
    g.globalCompositeOperation = 'source-over'
    g.clearRect(0, 0, canvas.width, canvas.height)
    g.setTransform(ratio, 0, 0, ratio, (reach - cx) * ratio, (reach * LIFT - cy) * ratio)
    g.lineCap = g.lineJoin = 'round'
    this.pen = clamp(scale * 0.0135, 0.9, 2.2)
    this.paint(figureOf(deer), deer, project, scale)

    target.save()
    target.globalAlpha = alpha
    target.shadowColor = rgba(GLOW, 0.55)
    target.shadowBlur = scale * 0.1 * ratio
    target.drawImage(canvas, 0, 0, side, side, cx - reach, cy - reach * LIFT, reach * 2, reach * 2)
    target.restore()
  }

  private paint(figure: Figure, deer: Deer, project: Project, scale: number): void {
    const { g } = this
    const { yaw, look } = deer
    const discs = (tubes: readonly Tube[]): Disc[][] =>
      tubes.map((tube) =>
        tube.map(([x, y, d, radius]) => {
          const [px, py, size] = project(x, y, d)
          return [px, py, radius * size]
        })
      )
    // 体の左右のうち、手前にあるほうを後に描く
    const near = Math.cos(yaw) > 0 ? 0 : 1
    const nearHead = Math.cos(yaw + look) > 0 ? 0 : 1
    const [far, farHead] = [1 - near, 1 - nearHead]
    this.solid(discs(figure.legs[far]!), 0.42)
    this.horns(figure.antlers[farHead]!, project, scale, 0.62)
    this.ear(figure.ears[farHead]!, project, scale, 0.6)
    this.solid(discs([figure.tail]), 0.95)
    this.solid(discs([...figure.body, ...figure.legs[near]!]), 1)

    // 上から月の光が当たるように、下ほど暗くする
    g.globalCompositeOperation = 'source-atop'
    const [x, top] = project(deer.x, 1.25, deer.d)
    const [, bottom] = project(deer.x, 0, deer.d)
    const light = g.createLinearGradient(0, top, 0, bottom)
    light.addColorStop(0, 'rgba(220,255,246,.26)')
    light.addColorStop(0.45, rgba(GLOW, 0.05))
    light.addColorStop(1, 'rgba(4,16,20,.45)')
    g.fillStyle = light
    g.fillRect(x - scale * 2, top - scale * 2, scale * 4, scale * 6)
    g.globalCompositeOperation = 'source-over'

    for (const { at, normal, radius } of figure.spots) {
      const facing = -normal[2]
      if (facing < 0.12) continue
      const [px, py, size] = project(...at)
      g.fillStyle = rgba(SPOT, clamp((facing - 0.12) * 2.2) * 0.85)
      g.beginPath()
      g.ellipse(px, py, radius * size * (0.55 + 0.45 * Math.abs(Math.cos(yaw))), radius * size * 0.85, 0, 0, CIRCLE)
      g.fill()
    }
    this.horns(figure.antlers[nearHead]!, project, scale, 1)
    this.ear(figure.ears[nearHead]!, project, scale, 1)
    figure.eyes.forEach((eye, i) => {
      const facing = -Math.cos(yaw + look) * (i ? 1 : -1) - 0.25 * Math.sin(yaw + look)
      if (facing >= 0.1) this.dot(project(...eye), 0.0135, 0.9, '#f4fff6')
    })
    this.dot(project(...figure.nose), 0.013, 0.8, rgba(LINE, 0.95))
  }

  private dot([x, y, scale]: readonly [number, number, number], radius: number, least: number, style: string): void {
    const { g } = this
    g.fillStyle = style
    g.beginPath()
    g.arc(x, y, Math.max(least, scale * radius), 0, CIRCLE)
    g.fill()
  }

  /** 線の色で太めに塗ってから、中を抜く。部品の継ぎ目に、線が出ない。 */
  private solid(tubes: readonly Disc[][], light: number): void {
    const { g, pen } = this
    g.fillStyle = rgba(mix([GLOW[0] * 0.45, GLOW[1] * 0.45, GLOW[2] * 0.45], LINE, light), 1)
    g.fill(hull(tubes, pen / 2))
    g.globalCompositeOperation = 'destination-out'
    g.fillStyle = '#000'
    g.fill(hull(tubes, -pen / 2))
    g.globalCompositeOperation = 'source-over'
    g.fillStyle = rgba(BODY, 0.9)
    g.fill(hull(tubes, 0.35 - pen / 2))
  }

  private ear(points: readonly Point3[], project: Project, scale: number, light: number): void {
    const { g, pen } = this
    const [a, b, c] = points.map((point) => project(...point)) as unknown as [Disc, Disc, Disc]
    const length = Math.hypot(c[0] - a[0], c[1] - a[1]) || 1
    const wide = Math.max(scale * 0.045, length * 0.24) / length
    const [nx, ny] = [(c[1] - a[1]) * wide, -(c[0] - a[0]) * wide]
    g.beginPath()
    g.moveTo(a[0], a[1])
    g.quadraticCurveTo(b[0] + nx, b[1] + ny, c[0], c[1])
    g.quadraticCurveTo(b[0] - nx * 0.9, b[1] - ny * 0.9, a[0], a[1])
    g.fillStyle = rgba(BODY, 0.95)
    g.fill()
    g.strokeStyle = rgba(LINE, light)
    g.lineWidth = pen * 0.9
    g.stroke()
  }

  private horns(branches: readonly Point3[][], project: Project, scale: number, light: number): void {
    const { g } = this
    g.strokeStyle = rgba(HORN, light)
    for (const branch of branches) {
      const points = branch.map((point) => project(...point))
      const isMain = points.length > 3
      for (let i = 0; i + 1 < points.length; i++) {
        const [from, to, share] = isMain ? [0.03, 0.013, i / (points.length - 1)] : [0.018, 0.01, i / 2]
        g.lineWidth = Math.max(0.8, scale * (from + (to - from) * share))
        g.beginPath()
        g.moveTo(points[i]![0], points[i]![1])
        g.lineTo(points[i + 1]![0], points[i + 1]![1])
        g.stroke()
      }
    }
  }
}

/** 太さの違う丸をつないだ、なめらかな筒の形。growは、太らせる幅。 */
function hull(tubes: readonly Disc[][], grow: number): Path2D {
  const path = new Path2D()
  for (const tube of tubes) {
    for (let i = 0; i + 1 < tube.length; i++) {
      const [ax, ay, a] = tube[i]!
      const [bx, by, b] = tube[i + 1]!
      const [from, to] = [Math.max(0.2, a + grow), Math.max(0.2, b + grow)]
      const length = Math.hypot(bx - ax, by - ay) || 1e-6
      const [ux, uy] = [(bx - ax) / length, (by - ay) / length]
      const slope = clamp((from - to) / length, -0.98, 0.98)
      const out = Math.sqrt(1 - slope * slope)
      const [lx, ly] = [ux * slope - uy * out, uy * slope + ux * out]
      const [rx, ry] = [ux * slope + uy * out, uy * slope - ux * out]
      // 丸と同じ回り方でそろえる。逆だと、重なったところが抜ける
      path.moveTo(ax + rx * from, ay + ry * from)
      path.lineTo(bx + rx * to, by + ry * to)
      path.lineTo(bx + lx * to, by + ly * to)
      path.lineTo(ax + lx * from, ay + ly * from)
      path.closePath()
      if (!i) circle(path, ax, ay, from)
      circle(path, bx, by, to)
    }
  }
  return path
}

function circle(path: Path2D, x: number, y: number, radius: number): void {
  path.moveTo(x + radius, y)
  path.arc(x, y, radius, 0, CIRCLE)
}

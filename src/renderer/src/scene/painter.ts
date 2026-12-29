import { rgba, type Rgb } from '../color'
import type { Camera, Projected } from './camera'
import type { Vec3 } from './geometry'

/** 画面上の位置。奥行きが付いていてもよい。 */
export type Spot = readonly [x: number, y: number, ...rest: number[]]

/** 立体図の中の位置を渡して、線、面、光を描く道具。 */
export class Painter {
  private readonly glows = new Map<string, HTMLCanvasElement>()

  constructor(
    readonly g: CanvasRenderingContext2D,
    readonly camera: Camera
  ) {}

  /** 真ん中がほのかに明るい、暗い背景。 */
  background(): void {
    const { g } = this
    const { width, height } = this.camera
    const [x, y] = [width / 2, height * 0.5]
    const gradient = g.createRadialGradient(x, y, 0, x, y, Math.max(width, height) * 0.7)
    gradient.addColorStop(0, '#10313a')
    gradient.addColorStop(1, '#07151a')
    g.fillStyle = gradient
    g.fillRect(0, 0, width, height)
  }

  line(path: readonly Vec3[], color: string, width: number): void {
    const { g } = this
    g.strokeStyle = color
    g.lineWidth = width
    g.beginPath()
    path.forEach((point, i) => {
      const [x, y] = this.camera.project(point)
      if (i) g.lineTo(x, y)
      else g.moveTo(x, y)
    })
    g.stroke()
  }

  trace(points: readonly Spot[]): void {
    const { g } = this
    g.beginPath()
    points.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)))
    g.closePath()
  }

  polygon(
    points: readonly Spot[],
    fill: string | CanvasGradient,
    stroke?: string,
    width = 1
  ): void {
    const { g } = this
    this.trace(points)
    g.fillStyle = fill
    g.fill()
    if (!stroke) return
    g.strokeStyle = stroke
    g.lineWidth = width
    g.stroke()
  }

  /** 2点ずつ組にした線を、まとめて引く。 */
  segments(points: readonly Spot[], color: string, width: number): void {
    if (!points.length) return
    const { g } = this
    g.strokeStyle = color
    g.lineWidth = width
    g.beginPath()
    points.forEach((p, i) => (i % 2 ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])))
    g.stroke()
  }

  /** 同じ色の面を、まとめて塗る。 */
  tiles(shapes: readonly (readonly Spot[])[], color: string): void {
    if (!shapes.length) return
    const { g } = this
    g.fillStyle = color
    g.beginPath()
    for (const shape of shapes) {
      shape.forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])))
      g.closePath()
    }
    g.fill()
  }

  /** 重ねるほど明るくなる、にじんだ光。今の濃さに掛け合わせる。 */
  shine([x, y]: Spot, color: Rgb, radius: number, alpha: number): void {
    const { g } = this
    const before = g.globalAlpha
    g.globalAlpha = before * alpha
    g.globalCompositeOperation = 'lighter'
    g.drawImage(this.sprite(color), x - radius, y - radius, radius * 2, radius * 2)
    g.globalCompositeOperation = 'source-over'
    g.globalAlpha = before
  }

  /** にじんだ光。描いた後は、元の濃さに戻す。 */
  glow([x, y]: Projected, color: Rgb, radius: number, alpha: number): void {
    const { g } = this
    const before = g.globalAlpha
    g.globalAlpha = alpha
    g.drawImage(this.sprite(color), x - radius, y - radius, radius * 2, radius * 2)
    g.globalAlpha = before
  }

  /** にじんだ光の画像。毎回グラデーションを作ると重いので、色ごとに使い回す。 */
  private sprite(color: Rgb): HTMLCanvasElement {
    const key = color.map(Math.trunc).join()
    const cached = this.glows.get(key)
    if (cached) return cached
    const sprite = document.createElement('canvas')
    sprite.width = sprite.height = 64
    const g = sprite.getContext('2d')!
    const gradient = g.createRadialGradient(32, 32, 0, 32, 32, 32)
    gradient.addColorStop(0, 'rgba(255,255,255,1)')
    gradient.addColorStop(0.15, rgba(color, 0.9))
    gradient.addColorStop(0.45, rgba(color, 0.22))
    gradient.addColorStop(1, rgba(color, 0))
    g.fillStyle = gradient
    g.fillRect(0, 0, 64, 64)
    // 自分のPCの色は少しずつ変わり続けるので、ためすぎないようにする
    if (this.glows.size >= 200) this.glows.clear()
    this.glows.set(key, sprite)
    return sprite
  }
}

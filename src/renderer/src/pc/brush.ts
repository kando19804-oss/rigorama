import { clamp, mix, rgba, type Rgb } from '../color'
import { PcCamera, type PcMargins, type PcPose } from './camera'

export type Vec3 = readonly [x: number, y: number, z: number]
export type Point = readonly [x: number, y: number]

export const WHITE: Rgb = [225, 245, 246]
export const DARK: Rgb = [7, 24, 30]
/** 値が取れない部分の、消灯した色。 */
export const OFF: Rgb = [86, 112, 118]
export const FONT = '"IBM Plex Sans JP",sans-serif'

/** 立体の模型を描く道具。何を描くかは、それぞれの模型で決める。 */
export abstract class FigureBrush {
  readonly camera: PcCamera
  protected readonly g: CanvasRenderingContext2D
  private readonly glows = new Map<string, HTMLCanvasElement>()

  constructor(
    private readonly canvas: HTMLCanvasElement,
    pose?: PcPose
  ) {
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Canvas 2Dを使えない')
    this.g = context
    this.camera = new PcCamera(pose)
  }

  resize(width: number, height: number, ratio: number, margins: PcMargins): void {
    this.canvas.width = width * ratio
    this.canvas.height = height * ratio
    this.g.setTransform(ratio, 0, 0, ratio, 0, 0)
    this.camera.resize(width, height, margins)
  }

  protected project(x: number, y: number, z: number): Point {
    return this.camera.project(x, y, z)
  }

  protected drawBackground(color: Rgb, hot: number): void {
    const { g } = this
    const { centerX: x, centerY: y, width, height } = this.camera
    const gradient = g.createRadialGradient(x, y, 0, x, y, Math.max(width, height) * 0.65)
    gradient.addColorStop(0, rgba(mix([16, 49, 58], color, hot * 0.2), 1))
    gradient.addColorStop(1, '#07151a')
    g.fillStyle = gradient
    g.fillRect(0, 0, width, height)
  }

  protected label(text: string, at: Vec3, dx: number, dy: number): void {
    const { g, camera } = this
    const [px, py] = this.project(...at)
    g.font = `600 13px ${FONT}`
    const width = g.measureText(text).width
    const x = clamp(px + dx, camera.left + 8, camera.width - width - 16)
    const y = py + dy
    g.strokeStyle = 'rgba(225,245,246,.55)'
    g.lineWidth = 1
    g.beginPath()
    g.moveTo(px, py)
    g.lineTo(x + width / 2 + 4, y)
    g.stroke()
    g.fillStyle = 'rgba(5,17,21,.82)'
    g.fillRect(x, y - 11, width + 8, 22)
    g.fillStyle = '#eefaf9'
    g.textAlign = 'left'
    g.fillText(text, x + 4, y + 5)
  }

  /** 直方体。見えている横の面と、上と手前だけを描く。 */
  protected box(
    x0: number,
    x1: number,
    y0: number,
    y1: number,
    z0: number,
    z1: number,
    color: Rgb,
    brightness: number,
    edge: number
  ): void {
    const P = this.project.bind(this)
    const fill = (n: number): string => rgba(mix(DARK, color, brightness * n), 1)
    const stroke = rgba(color, edge)
    const x = this.camera.sinYaw > 0 ? x1 : x0
    this.face([P(x, y0, z0), P(x, y1, z0), P(x, y1, z1), P(x, y0, z1)], fill(0.55), stroke)
    this.face([P(x0, y1, z0), P(x1, y1, z0), P(x1, y1, z1), P(x0, y1, z1)], fill(1.35), stroke)
    this.face([P(x0, y0, z1), P(x1, y0, z1), P(x1, y1, z1), P(x0, y1, z1)], fill(0.9), stroke)
  }

  protected trace(path: readonly Vec3[], activity: number, color: Rgb, time: number, still: boolean): void {
    this.line(path, rgba(color, 0.28), 1.5)
    if (still) return
    const count = Math.ceil(activity * 4)
    for (let j = 0; j < count; j++) {
      const u = ((time * (0.5 + activity) + j / count) % 1) * (path.length - 1)
      const i = Math.floor(u)
      const [x, y, z] = mix(path[i]!, path[i + 1]!, u - i)
      this.glow(x, y, z, 0.12, color, 1)
    }
  }

  protected trackPath(points: readonly Point[], close: boolean): void {
    const { g } = this
    g.beginPath()
    points.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)))
    if (close) g.closePath()
  }

  protected face(points: readonly Point[], fill: string, stroke?: string, width = 1): void {
    const { g } = this
    this.trackPath(points, true)
    g.fillStyle = fill
    g.fill()
    if (!stroke) return
    g.strokeStyle = stroke
    g.lineWidth = width
    g.stroke()
  }

  protected line(path: readonly Vec3[], color: string, width: number): void {
    this.stroke(path.map((p) => this.project(...p)), color, width)
  }

  protected stroke(points: readonly Point[], color: string, width: number): void {
    const { g } = this
    this.trackPath(points, false)
    g.strokeStyle = color
    g.lineWidth = width
    g.stroke()
  }

  protected glow(x: number, y: number, z: number, radius: number, color: Rgb, alpha: number): void {
    const { g, camera } = this
    const [px, py] = this.project(x, y, z)
    const r = radius * camera.scale
    g.globalAlpha = clamp(alpha)
    g.drawImage(this.glowImage(color), px - r, py - r, r * 2, r * 2)
    g.globalAlpha = 1
  }

  /** 色が少しずつ変わり続けるので、近い色をまとめて、画像を作りすぎないようにする。 */
  private glowImage(color: Rgb): HTMLCanvasElement {
    const rounded = color.map((v) => Math.round(v / 12) * 12)
    const key = rounded.join()
    const cached = this.glows.get(key)
    if (cached) return cached
    const image = document.createElement('canvas')
    image.width = image.height = 64
    const g = image.getContext('2d')!
    const gradient = g.createRadialGradient(32, 32, 0, 32, 32, 32)
    gradient.addColorStop(0, rgba(rounded, 0.9))
    gradient.addColorStop(0.35, rgba(rounded, 0.35))
    gradient.addColorStop(1, rgba(rounded, 0))
    g.fillStyle = gradient
    g.fillRect(0, 0, 64, 64)
    this.glows.set(key, image)
    return image
  }
}

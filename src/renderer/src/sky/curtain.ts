import { clamp } from '../color'
import { noise } from './noise'
import type { SkySpace } from './space'

/** オーロラを描く小さな紙。引き伸ばすと、にじんで見える。 */
const WIDTH = 300
const HEIGHT = 150
/** 縦の光を並べる間隔と、光の幅。 */
const STEP = 1
const RAY = 2
/** 揺れはゆっくりなので、何コマかに1回だけ描き直す。 */
const TURNS = 2

/** 縦の光の、下から上への色。 */
const COLORS = [
  [0, 'rgba(150,90,255,0)'],
  [0.25, 'rgba(140,105,255,.22)'],
  [0.55, 'rgba(60,200,215,.42)'],
  [0.82, 'rgba(70,245,170,.8)'],
  [0.93, 'rgba(130,255,205,.85)'],
  [1, 'rgba(80,255,180,0)']
] as const

/** オーロラの幕を3枚、重ねて描く。 */
export class Curtain {
  private readonly g: CanvasRenderingContext2D
  private readonly ray = rayStrip()
  private turn = 0

  constructor() {
    this.g = document.createElement('canvas').getContext('2d')!
    this.g.canvas.width = WIDTH
    this.g.canvas.height = HEIGHT
  }

  /** powerは濃さ(0〜1)。 */
  draw(target: CanvasRenderingContext2D, { width, horizon }: SkySpace, time: number, power: number): void {
    if (power < 0.01) {
      this.turn = 0
      return
    }
    if (this.turn-- <= 0) {
      this.paint(time)
      this.turn = TURNS - 1
    }
    target.save()
    target.globalCompositeOperation = 'lighter'
    target.globalAlpha = power * 0.95
    target.imageSmoothingQuality = 'high'
    target.drawImage(this.g.canvas, 0, 0, width, horizon)
    target.restore()
  }

  private paint(time: number): void {
    const { g } = this
    g.globalCompositeOperation = 'source-over'
    g.clearRect(0, 0, WIDTH, HEIGHT)
    g.globalCompositeOperation = 'lighter'
    for (const i of [0, 1, 2]) {
      for (let s = -30; s < WIDTH + 30; s += STEP) {
        const body = clamp(noise(s * 0.024 + time * 0.07 + i * 9 + 40, 12 + i) * 1.7 - 0.32)
        if (body < 0.02) continue
        // ひだ。横に寄ったところほど、光が重なって明るくなる
        const [wave, ripple] = [s * 0.05 + time * 0.16 + i * 2, s * 0.13 - time * 0.23 + i]
        const x = s + 11 * Math.sin(wave) + 3.4 * Math.sin(ripple)
        const fold = clamp(1 + 0.55 * Math.cos(wave) + 0.44 * Math.cos(ripple), 0.3, 1.5)
        const y = HEIGHT * (0.8 - 0.16 * i) + 13 * Math.sin((s / WIDTH) * 5 + time * 0.1 + i * 1.7) + 9 * noise(s * 0.045 + time * 0.12 + 40, 7 + i)
        const beam = 0.35 + 0.65 * noise(s * 0.42 + time * 0.9 * (i % 2 ? 1 : -1) + 9000, 20 + i)
        const high = HEIGHT * (0.38 + 0.36 * noise(s * 0.06 - time * 0.1 + 9000, 30 + i))
        g.globalAlpha = Math.min(1, body * beam * fold * (0.42 - i * 0.075))
        g.drawImage(this.ray, x, y - high, RAY, high)
      }
    }
    g.globalAlpha = 1
  }
}

function rayStrip(): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = 1
  canvas.height = 128
  const g = canvas.getContext('2d')!
  const down = g.createLinearGradient(0, 0, 0, 128)
  for (const [at, color] of COLORS) down.addColorStop(at, color)
  g.fillStyle = down
  g.fillRect(0, 0, 1, 128)
  return canvas
}

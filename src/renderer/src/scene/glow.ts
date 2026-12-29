import { rgba, type Rgb } from '../color'

const SIZE = 64
const HALF = SIZE / 2
const MAX_SPRITES = 200

const keyOf = (color: Rgb): string => color.map(Math.trunc).join()

function paintGlow(g: CanvasRenderingContext2D, color: Rgb, left: number, top: number): void {
  const [x, y] = [left + HALF, top + HALF]
  const gradient = g.createRadialGradient(x, y, 0, x, y, HALF)
  gradient.addColorStop(0, 'rgba(255,255,255,1)')
  gradient.addColorStop(0.15, rgba(color, 0.9))
  gradient.addColorStop(0.45, rgba(color, 0.22))
  gradient.addColorStop(1, rgba(color, 0))
  g.fillStyle = gradient
  g.fillRect(left, top, SIZE, SIZE)
}

/** にじんだ光の画像。毎回グラデーションを作ると重いので、色ごとに使い回す。 */
export class GlowSprites {
  private readonly sprites = new Map<string, HTMLCanvasElement>()

  get(color: Rgb): HTMLCanvasElement {
    const key = keyOf(color)
    const cached = this.sprites.get(key)
    if (cached) return cached
    const sprite = document.createElement('canvas')
    sprite.width = sprite.height = SIZE
    paintGlow(sprite.getContext('2d')!, color, 0, 0)
    // 自分のPCの色は少しずつ変わり続けるので、ためすぎないようにする
    if (this.sprites.size >= MAX_SPRITES) this.sprites.clear()
    this.sprites.set(key, sprite)
    return sprite
  }
}

/** 紙の1辺に並べる数。 */
const COLUMNS = 36

/** 多くの色を使うときの、にじんだ光。1枚ずつ別の画像にすると、メモリを多く使うので、1枚の紙に並べる。 */
export class GlowSheet {
  private readonly cells = new Map<string, number>()
  private readonly g: CanvasRenderingContext2D

  constructor() {
    const sheet = document.createElement('canvas')
    sheet.width = sheet.height = COLUMNS * SIZE
    this.g = sheet.getContext('2d')!
  }

  /** targetに、真ん中がxとyになるように描く。 */
  stamp(target: CanvasRenderingContext2D, color: Rgb, x: number, y: number, radius: number): void {
    const cell = this.cellOf(color)
    const [left, top] = [(cell % COLUMNS) * SIZE, Math.floor(cell / COLUMNS) * SIZE]
    target.drawImage(this.g.canvas, left, top, SIZE, SIZE, x - radius, y - radius, radius * 2, radius * 2)
  }

  private cellOf(color: Rgb): number {
    const key = keyOf(color)
    const known = this.cells.get(key)
    if (known !== undefined) return known
    if (this.cells.size >= COLUMNS ** 2) {
      this.cells.clear()
      this.g.clearRect(0, 0, COLUMNS * SIZE, COLUMNS * SIZE)
    }
    const cell = this.cells.size
    this.cells.set(key, cell)
    paintGlow(this.g, color, (cell % COLUMNS) * SIZE, Math.floor(cell / COLUMNS) * SIZE)
    return cell
  }
}

import { rgba, type Rgb } from '../color'

const SIZE = 64
const HALF = SIZE / 2
const MAX_SPRITES = 200

/** 明るさを変えずに色を使い回せるように、粗くそろえる。どれだけ多くの色を使っても、およそ1200色に収まる。 */
const coarse = (color: Rgb): Rgb => color.map((v) => (Math.trunc(v) >> 4) << 4) as unknown as Rgb

const keyOf = (color: Rgb): string => color.map(Math.trunc).join()

/** 真ん中から端までの、光の濃さ。 */
type Falloff = readonly (readonly [at: number, alpha: number])[]
/** 真ん中が白い、灯りのような光。 */
const LAMP: Falloff = [[0.15, 0.9], [0.45, 0.22], [1, 0]]
/** 広い所を照らす、白く抜けない光。 */
const HAZY: Falloff = [[0, 0.95], [0.2, 0.5], [0.5, 0.14], [1, 0]]

function paintGlow(g: CanvasRenderingContext2D, color: Rgb, left: number, top: number, falloff = LAMP): void {
  const [x, y] = [left + HALF, top + HALF]
  const gradient = g.createRadialGradient(x, y, 0, x, y, HALF)
  if (falloff === LAMP) gradient.addColorStop(0, 'rgba(255,255,255,1)')
  for (const [at, alpha] of falloff) gradient.addColorStop(at, rgba(color, alpha))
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

/** 紙の1辺に並べる数と、紙の数の上限。 */
const COLUMNS = 8
const PER_PAGE = COLUMNS ** 2
const MAX_PAGES = 24

/**
 * 多くの色を使うときの、にじんだ光。1枚ずつ別の画像にすると、メモリを多く使うので、紙に並べる。
 * 大きな1枚にすると、色を足すたびに全体を写し直すことがあるので、小さな紙に分ける。
 */
export class GlowSheet {
  private readonly cells = new Map<string, number>()
  private readonly pages: CanvasRenderingContext2D[] = []
  private readonly falloff: Falloff

  /** hazyなら、真ん中を白くしない。 */
  constructor(hazy = false) {
    this.falloff = hazy ? HAZY : LAMP
  }

  /** targetに、真ん中がxとyになるように描く。 */
  stamp(target: CanvasRenderingContext2D, color: Rgb, x: number, y: number, radius: number): void {
    const cell = this.cellOf(color)
    const { canvas } = this.pages[Math.floor(cell / PER_PAGE)]!
    const [left, top] = placeOf(cell)
    target.drawImage(canvas, left, top, SIZE, SIZE, x - radius, y - radius, radius * 2, radius * 2)
  }

  /** 重ねるほど明るくなる、にじんだ光。今の濃さに掛け合わせる。 */
  shine(target: CanvasRenderingContext2D, color: Rgb, x: number, y: number, radius: number, alpha: number): void {
    if (alpha < 0.01 || radius < 0.5) return
    const before = target.globalAlpha
    target.globalAlpha = before * Math.min(1, alpha)
    target.globalCompositeOperation = 'lighter'
    this.stamp(target, coarse(color), x, y, radius)
    target.globalCompositeOperation = 'source-over'
    target.globalAlpha = before
  }

  private cellOf(color: Rgb): number {
    const key = keyOf(color)
    const known = this.cells.get(key)
    if (known !== undefined) return known
    if (this.cells.size >= PER_PAGE * MAX_PAGES) this.cells.clear()
    const cell = this.cells.size
    this.cells.set(key, cell)
    const page = (this.pages[Math.floor(cell / PER_PAGE)] ??= newPage())
    const [left, top] = placeOf(cell)
    page.clearRect(left, top, SIZE, SIZE)
    paintGlow(page, color, left, top, this.falloff)
    return cell
  }
}

const placeOf = (cell: number): [left: number, top: number] => [
  (cell % COLUMNS) * SIZE,
  Math.floor((cell % PER_PAGE) / COLUMNS) * SIZE
]

function newPage(): CanvasRenderingContext2D {
  const page = document.createElement('canvas')
  page.width = page.height = COLUMNS * SIZE
  return page.getContext('2d')!
}

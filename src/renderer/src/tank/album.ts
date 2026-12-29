import type { Brush } from './brush'

/** 画面の上での場所と、絵の収まる広さ。 */
export interface Spot {
  x: number
  y: number
  /** 体の長さ(ピクセル)。 */
  size: number
  /** xとyから、左、上、右、下へ、どれだけ広がるか。 */
  room: readonly [left: number, top: number, right: number, bottom: number]
}

/** ためておく絵。 */
export interface Sticker<T> {
  item: T
  spot: Spot
  /** 動きが速いか、目立たせるので、毎回描き直すか。 */
  lively: boolean
}

interface Cut {
  page: CanvasRenderingContext2D
  x: number
  y: number
  width: number
  height: number
  room: Spot['room']
}

/** 紙の幅(ピクセル)。 */
const PAGE_WIDTH = 1024

/**
 * 線を引くのは重い。ゆっくりしているものは、絵を何回かに1回だけ描き直し、間は位置だけを動かす。
 * 描き直す順番を分け、1回に1枚の紙だけを描く。
 */
export class Album<T extends object> {
  private readonly pages: CanvasRenderingContext2D[]
  private readonly cuts = new WeakMap<T, Cut>()
  private readonly turns = new WeakMap<T, number>()
  private next = 0
  private turn = 0

  constructor(
    /** 何回に1回描き直すか。 */
    every: number,
    private readonly brush: Brush,
    private readonly paint: (item: T) => void
  ) {
    this.pages = Array.from({ length: every }, () => document.createElement('canvas').getContext('2d')!)
  }

  /** 描き直す番のものを、裏の紙に描いておく。1コマに1回、stickより先に呼ぶ。 */
  prepare(stickers: readonly Sticker<T>[]): void {
    this.turn = (this.turn + 1) % this.pages.length
    const page = this.pages[this.turn]!
    const mine: Sticker<T>[] = []
    for (const sticker of stickers) {
      if (sticker.lively) this.cuts.delete(sticker.item)
      else if (this.turnOf(sticker.item) === this.turn) mine.push(sticker)
    }
    let [x, y, row] = [0, 0, 0]
    for (const { item, spot } of mine) {
      const [left, top, right, bottom] = spot.room
      const [width, height] = [Math.ceil(left + right) + 2, Math.ceil(top + bottom) + 2]
      if (x + width > PAGE_WIDTH) {
        y += row
        x = row = 0
      }
      this.cuts.set(item, { page, x, y, width, height, room: spot.room })
      x += width
      row = Math.max(row, height)
    }
    const { brush } = this
    const { ratio } = brush
    this.clear(page, Math.ceil(PAGE_WIDTH * ratio), Math.ceil((y + row) * ratio))
    const before = brush.g
    brush.g = page
    for (const { item, spot } of mine) {
      const cut = this.cuts.get(item)!
      const [dx, dy] = [cut.x + 1 + spot.room[0] - spot.x, cut.y + 1 + spot.room[1] - spot.y]
      page.setTransform(ratio, 0, 0, ratio, dx * ratio, dy * ratio)
      this.paint(item)
    }
    brush.g = before
  }

  /** ためておいた絵を貼る。なければ、その場で描く。 */
  stick({ item, spot }: Sticker<T>): void {
    const cut = this.cuts.get(item)
    if (!cut) return this.paint(item)
    const { g, ratio } = this.brush
    const { page, x, y, width, height, room } = cut
    const [left, top] = [spot.x - room[0] - 1, spot.y - room[1] - 1]
    g.drawImage(page.canvas, x * ratio, y * ratio, width * ratio, height * ratio, left, top, width, height)
  }

  /** 窓の大きさが変わったときなど、ためた絵をすべて捨てる。 */
  forget(items: Iterable<T>): void {
    for (const item of items) this.cuts.delete(item)
  }

  private turnOf(item: T): number {
    let turn = this.turns.get(item)
    if (turn === undefined) this.turns.set(item, (turn = this.next++ % this.pages.length))
    return turn
  }

  private clear(page: CanvasRenderingContext2D, width: number, height: number): void {
    const { canvas } = page
    if (canvas.width < width || canvas.height < height) {
      canvas.width = Math.max(canvas.width, width)
      canvas.height = Math.max(canvas.height, height)
      return // 大きさを変えると、中身も消える
    }
    page.setTransform(1, 0, 0, 1, 0, 0)
    page.clearRect(0, 0, canvas.width, canvas.height)
  }
}

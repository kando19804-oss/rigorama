import { clamp } from '../color'
import { PANEL_ROOM } from '../tank/list'

/** 絵を考えるときの、窓の大きさ。 */
const BASE = { width: 1280, height: 800 }
/** 窓の高さに対する、湖との境目と、動かない星の高さ。 */
const HORIZON = 0.81
const POLE = 0.4
/** 右に一覧が並ぶ、窓の幅の下限。style.cssと合わせる。 */
const WIDE = 900
/** 左のメニューの幅と、見出しの高さ。大きな星座を、この下に置かない。 */
const MENU = 222
const HEAD = 100
/** 山に隠れないように空ける高さ。 */
const HILLS = 84
const EDGE = 16
/** 天の川を描いておく紙の、真ん中から端までの長さ。拡大率が1のときのピクセル。 */
export const FIELD = 1000

export interface Rect {
  left: number
  top: number
  right: number
  bottom: number
}

/** 天の川の向き(ラジアン)と、動かない星からの隔たり。 */
const BAND = { angle: -1.02, away: 150 }

/** 天の川に沿った場所。真ん中の星から見た位置を、拡大率が1のときのピクセルで返す。 */
export function bandAt(along: number, across: number): [x: number, y: number] {
  const [ux, uy] = [Math.cos(BAND.angle), Math.sin(BAND.angle)]
  const v = across + BAND.away
  return [ux * along - uy * v, uy * along + ux * v]
}

/** 空の広さと、画面の上の位置。湖の手前に立って、いつも同じ向きを見る。 */
export class SkySpace {
  width = 1
  height = 1
  /** 湖との境目の高さ。 */
  horizon = 1
  /** 軌跡の中心になる、動かない星。 */
  pole = { x: 0, y: 0 }
  /** 星や文字の間の、大きさの割合。 */
  scale = 1
  /** 天の川の絵を、どれだけ引き伸ばすか。画面の隅まで届くようにする。 */
  fieldScale = 1
  /** 大きな星座を置く範囲と、小さな星も含めて置ける範囲。 */
  clear: Rect = { left: 0, top: 0, right: 1, bottom: 1 }
  open: Rect = this.clear
  /** 天の川の、画面に見えている範囲。 */
  band: readonly [from: number, to: number] = [0, 0]
  /** 大きさが変わるたびに増える。 */
  version = 0

  resize(width: number, height: number): void {
    this.width = Math.max(1, width)
    this.height = Math.max(1, height)
    const wide = width >= WIDE
    this.scale = clamp(Math.min(width / BASE.width, height / BASE.height), 0.55, 1.8)
    this.horizon = Math.round(this.height * HORIZON)
    const right = wide ? width - PANEL_ROOM : width - EDGE
    const bottom = Math.max(HEAD + 1, this.horizon - HILLS * this.scale)
    this.open = { left: EDGE, top: HEAD, right: Math.max(EDGE + 1, right), bottom }
    this.clear = { ...this.open, left: wide ? MENU : EDGE }
    this.pole = { x: (this.clear.left + this.clear.right) / 2, y: this.height * POLE }
    const { x, y } = this.pole
    const far = Math.hypot(Math.max(x, width - x), Math.max(y, height - y))
    this.fieldScale = Math.max(this.scale, far / FIELD)
    this.band = this.visibleBand()
    this.version++
  }

  /** 置ける範囲の中の割合を、画面の位置にする。窓の大きさが変わると、一緒に伸び縮みする。 */
  toScreen(u: number, v: number): [x: number, y: number] {
    const { left, top, right, bottom } = this.open
    return [left + u * (right - left), top + v * (bottom - top)]
  }

  toShare(x: number, y: number): [u: number, v: number] {
    const { left, top, right, bottom } = this.open
    return [(x - left) / (right - left), (y - top) / (bottom - top)]
  }

  private visibleBand(): [from: number, to: number] {
    const { open, pole, fieldScale } = this
    const isIn = (along: number): boolean => {
      const [x, y] = bandAt(along, 0)
      const [px, py] = [pole.x + x * fieldScale, pole.y + y * fieldScale]
      return px > open.left && px < open.right && py > open.top && py < open.bottom
    }
    const seen: number[] = []
    for (let along = -FIELD; along <= FIELD; along += 10) if (isIn(along)) seen.push(along)
    return seen.length ? [seen[0]!, seen.at(-1)!] : [0, 0]
  }
}

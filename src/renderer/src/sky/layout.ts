import type { Creature } from '../../../shared/processes'
import { between, hash, seeded } from '../tank/dice'
import type { SkySpace } from './space'

/** 場所を決めたい星座。長さは、画面のピクセル。 */
export interface Placing {
  name: string
  kind: Creature
  reach: number
  /** 軌跡の線を引く星の、真ん中からのずれ。 */
  head: { x: number; y: number }
  /** 軌跡をくっきり描きそうなものか。 */
  heavy: boolean
}

/** 場所の決まった星座。 */
export interface Taken extends Placing {
  x: number
  y: number
}

/** 候補の数。1つだけの星は、等間隔に並びすぎないように、少なくする。 */
const CHOICES = 150
const LONE_CHOICES = 9
/** これより離れていれば、どこでも同じ。 */
const FAR = 120
/** 動かない星の周りに空ける幅と、軌跡の線どうしの間。 */
const POLE_ROOM = 16
const RING_GAP = 13
/** 軌跡の輪がこれより大きいと、画面からはみ出して、長さを比べにくい。 */
const WIDEST = 330
const NARROWEST = 34
/** 1本目のゲームを置く、範囲の中の割合と、始まるまで空けておく広さ。 */
const STAGE = [0.86, 0.2] as const
const STAGE_ROOM = 26

/** 1つだけの星は、メニューの下にも置く。形のあるものは、隠れない所に置く。 */
const LONE = 12

/** 軌跡の線の、動かない星からの隔たり。 */
export const ringOf = ({ x, y }: { x: number; y: number }, head: Placing['head'], { pole }: SkySpace): number =>
  Math.hypot(x + head.x - pole.x, y + head.y - pole.y)

/**
 * 星座の場所。名前から決めた候補のうち、ほかの星座からいちばん離れたところにする。
 * 軌跡をくっきり描きそうなものどうしは、輪の大きさも離す。ゲームは、いつも空けてある所に出す。
 */
export function spotFor(one: Placing, taken: readonly Taken[], space: SkySpace): { x: number; y: number } {
  const { scale, pole } = space
  const isLone = one.reach <= LONE * scale && !one.heavy
  const area = isLone ? space.open : space.clear
  const { clear } = space
  const stage = {
    x: clear.left + (clear.right - clear.left) * STAGE[0],
    y: clear.top + (clear.bottom - clear.top) * STAGE[1]
  }
  const isBig = one.kind === 'big'
  if (isBig && !taken.some((other) => other.kind === 'big')) return stage
  const margin = one.reach + 8 * scale
  const [left, right] = inner(area.left, area.right, margin)
  const [top, bottom] = inner(area.top, area.bottom, margin)
  const random = seeded(hash(`${one.name}空`))
  const roomAt = (x: number, y: number): number => {
    let room = FAR * scale
    for (const other of taken) room = Math.min(room, Math.hypot(other.x - x, other.y - y) - other.reach - one.reach)
    room = Math.min(room, Math.hypot(pole.x - x, pole.y - y) - one.reach - POLE_ROOM * scale)
    room = Math.min(room, Math.hypot(stage.x - x, stage.y - y) - one.reach - STAGE_ROOM * scale)
    if (!one.heavy || isBig) return room
    const ring = ringOf({ x, y }, one.head, space)
    for (const other of taken) {
      if (other.heavy) room = Math.min(room, (Math.abs(ringOf(other, other.head, space) - ring) - RING_GAP * scale) * 4)
    }
    return Math.min(room, (ring - NARROWEST * scale) * 3, (WIDEST * scale - ring) * 3)
  }
  let best = stage
  let most = -Infinity
  for (let i = 0; i < (isLone ? LONE_CHOICES : CHOICES); i++) {
    const spot = { x: between(random, left, right), y: between(random, top, bottom) }
    const room = roomAt(spot.x, spot.y)
    if (room <= most) continue
    most = room
    best = spot
  }
  return best
}

/** 端を空けた範囲。狭すぎれば、真ん中だけにする。 */
function inner(from: number, to: number, margin: number): [number, number] {
  const middle = (from + to) / 2
  return [Math.min(middle, from + margin), Math.max(middle, to - margin)]
}

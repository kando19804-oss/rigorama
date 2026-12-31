import type { Creature } from '../../../shared/processes'
import { hash, seeded, type Random } from '../tank/dice'

/** 1つの星座に描く星の数の上限。 */
export const MAX_DOTS = 20

/** 星座の中の、星1つ。場所は、拡大率が1のときのピクセル。 */
export interface Dot {
  x: number
  y: number
  /** 線でつなぐ相手の番号。つながなければ-1。 */
  of: number
  /** 大きさの割合。初めの星が、いちばん大きい。 */
  size: number
  /** またたきのずれ。 */
  phase: number
}

/** 星座の真ん中と、そこから端までの長さ。 */
export interface Frame {
  x: number
  y: number
  reach: number
}

/** 1つ前の星から、枝を伸ばすように足していくときの、候補の数と、星の間の長さ。 */
const TRIES = 14
const STEP = [20, 40] as const
/** 前の星ではなく、もっと前の星から枝を分ける割合。 */
const BRANCH = 0.28

const normal = (random: Random): number =>
  Math.sqrt(-2 * Math.log(random() + 1e-9)) * Math.cos(Math.PI * 2 * random())

/**
 * 星座の形。名前だけで決まる。
 * いつも上限まで並べておき、プロセスの数だけ使うので、増えたり減ったりしても、ほかの星は動かない。
 */
export function shapeOf(name: string, kind: Creature): Dot[] {
  const random = seeded(hash(`${name}星`))
  const dots: Dot[] = [{ x: 0, y: 0, of: -1, size: 1, phase: random() * 99 }]
  let heading = random() * Math.PI * 2
  while (dots.length < MAX_DOTS) {
    const next = kind === 'small' ? scattered(random) : branched(dots, heading, random)
    const from = dots[next.of]
    if (from) heading = Math.atan2(next.y - from.y, next.x - from.x)
    dots.push({ ...next, size: 0.45 + random() * 0.35, phase: random() * 99 })
  }
  return dots
}

type Place = Pick<Dot, 'x' | 'y' | 'of'>

/** ブラウザーは、線でつながず、星団にする。 */
function scattered(random: Random): Place {
  const angle = random() * Math.PI * 2
  const away = 9 + Math.min(2.4, Math.abs(normal(random))) * 21
  return { x: Math.cos(angle) * away * 1.25, y: Math.sin(angle) * away * 0.8, of: -1 }
}

/** 候補のうち、ほかの星から離れていて、広がりすぎないところに置く。 */
function branched(dots: readonly Dot[], heading: number, random: Random): Place {
  let best: Place = { x: 0, y: 0, of: 0 }
  let most = -Infinity
  for (let i = 0; i < TRIES; i++) {
    const of = random() < BRANCH ? Math.floor(random() * dots.length) : dots.length - 1
    const from = dots[of]!
    const angle = heading + normal(random) * 0.75
    const away = STEP[0] + random() * (STEP[1] - STEP[0])
    const place = { x: from.x + Math.cos(angle) * away, y: from.y + Math.sin(angle) * away, of }
    const near = Math.min(...dots.map((dot) => Math.hypot(dot.x - place.x, dot.y - place.y)))
    const score = near - Math.hypot(place.x, place.y) * 0.12
    if (score <= most) continue
    most = score
    best = place
  }
  return best
}

/** 初めのcount個が収まる範囲。 */
export function frameOf(dots: readonly Dot[], count: number): Frame {
  const used = dots.slice(0, Math.max(1, count))
  const x = used.reduce((sum, dot) => sum + dot.x, 0) / used.length
  const y = used.reduce((sum, dot) => sum + dot.y, 0) / used.length
  return { x, y, reach: Math.max(9, ...used.map((dot) => Math.hypot(dot.x - x, dot.y - y))) }
}

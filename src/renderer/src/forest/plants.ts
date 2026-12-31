import type { Creature } from '../../../shared/processes'
import { clamp } from '../color'
import type { Resident } from '../tank/census'
import { between, hash, seeded } from '../tank/dice'

/** 森に立つ場所。uは左右(画面の端が±1)、dは手前からの距離。 */
export interface Spot {
  u: number
  d: number
}

interface Rooted extends Resident, Spot {
  /** 今の高さ(メートル)。 */
  height: number
  /** CPUの使い方(0〜1)。急には変えない。 */
  activity: number
  fade: number
  /** オレンジの光の強さ(0〜1)。急には変えない。 */
  alarm: number
  /** 1本ごとの癖(0〜1)。 */
  own: number
}

/** アプリ1種類を表す木。 */
export interface Tree extends Rooted {
  type: 'tree'
  /** 動いている長さ(秒)。分からなければ、育ちきったことにしてInfinity。 */
  age: number
  /** 固まって、葉が落ちた度合い(0〜1)。 */
  chill: number
  /** メモリが増え続けて、ツタが登った度合い(0〜1)。 */
  ivy: number
  /** CPUを使い続けて、風が吹いたように揺れる度合い(0〜1)。 */
  gale: number
  /** 固まったときの枯れ葉を、もう落としたか。 */
  shed: boolean
}

/** Windowsの裏方を表すキノコ。 */
export interface Mushroom extends Rooted {
  type: 'mushroom'
}

export type Plant = Tree | Mushroom

const MB = 2 ** 20
/** 差が極端なので、3MBから3GBまでを対数で縮める。 */
const memoryShare = (bytes: number): number => clamp(Math.log2(Math.max(3, bytes / MB) / 3) / 10)

/** 育ちきったときの高さ(メートル)。 */
export function heightOf(kind: Creature, memory: number): number {
  const share = memoryShare(memory)
  if (kind === 'big') return 9.4 + 3.2 * share
  return kind === 'shrimp' ? 0.13 + 0.22 * share : 1.05 + 8.4 * share ** 1.3
}

/** 育ちきるまでの時間(秒)。 */
const GROWN = 600
/** 芽が出てすぐ、このくらいまでは一気に伸びる。始まったことに気づけるようにする。 */
const SPROUT = 0.1
const SPROUT_TIME = 4
const SPROUT_END = 180

/** 動いている長さに合わせた、高さの割合(0〜1)。3分で3割、10分で育ちきる。 */
export function growthOf(age: number): number {
  if (age >= GROWN) return 1
  const sprout = SPROUT * (1 - Math.exp(-age / SPROUT_TIME)) * Math.max(0, 1 - age / SPROUT_END)
  return age / GROWN + sprout
}

/** 真ん中は、鹿のための草地として空けておく。 */
export const inGlade = ({ u, d }: Spot): boolean => d < 21 && Math.abs(u) < (d < 9 ? 0.62 : 0.46 - (d - 9) * 0.012)

/** ゲームの大きな木を立てる、草地の奥。1本目は、いつも同じ所にする。 */
const STAGE: readonly Spot[] = [
  { u: 0.16, d: 22.5 },
  { u: -0.3, d: 24 },
  { u: 0.52, d: 23.5 },
  { u: -0.7, d: 25 }
]
/** 場所の候補の数。 */
const CHOICES = 34
const CAP_CHOICES = 8
/** これから伸びる木は、手前に立てると画面をふさぐので、少なくともこの高さになると見込む。 */
const HOPE = 5

/** 見た目の離れ具合。奥ほど、距離の差は小さく見える。 */
const apart = (a: Spot, b: Spot): number => Math.hypot((a.u - b.u) * 5.2, Math.log(a.d / b.d) * 3.4)

/** 候補のうち、ほかのものからいちばん離れたところ。 */
function loneliest(choices: readonly Spot[], taken: readonly Spot[], costOf: (spot: Spot) => number): Spot {
  let best = choices[0]!
  let most = -Infinity
  for (const spot of choices) {
    let near = 9
    for (const other of taken) near = Math.min(near, apart(spot, other))
    const score = near - costOf(spot)
    if (score <= most) continue
    most = score
    best = spot
  }
  return best
}

function gather(count: number, make: () => Spot, isGood: (spot: Spot) => boolean): Spot[] {
  const spots: Spot[] = []
  for (let i = 0; spots.length < count && i < count * 20; i++) {
    const spot = make()
    if (isGood(spot)) spots.push(spot)
  }
  return spots
}

/** 木の場所を決める。keyは、アプリの名前。候補は名前から決まる。高い木ほど、奥に立てる。 */
export function treeSpot(key: string, kind: Creature, height: number, young: boolean, taken: readonly Spot[]): Spot {
  const random = seeded(hash(`${key}木`))
  if (kind === 'big') {
    const isTaken = ({ u, d }: Spot): boolean => taken.some((other) => other.u === u && other.d === d)
    const free = STAGE.filter((spot) => !isTaken(spot))
    if (free.length) return { ...loneliest(free, STAGE.filter(isTaken), () => 0) }
    return loneliest(gather(CHOICES, () => ({ d: between(random, 21.5, 29), u: between(random, -0.95, 0.95) }), () => true), taken, () => 0)
  }
  const tall = clamp(((young ? Math.max(height, HOPE) : height) - 2) / 6)
  const near = 7.6 + 4.9 * tall
  const deep = 17 + 3 * tall
  const choices = gather(
    CHOICES,
    () => ({ d: near + random() ** 1.15 * deep, u: between(random, -1.02, 1.02) }),
    (spot) => !inGlade(spot)
  )
  return loneliest(choices, taken, ({ u }) => (Math.abs(u) > 0.96 ? 0.3 : 0))
}

/** キノコの場所を決める。鹿の足元には置かない。 */
export function mushroomSpot(key: string, taken: readonly Spot[]): Spot {
  const random = seeded(hash(`${key}茸`))
  const choices = gather(
    CAP_CHOICES,
    () => ({ d: 6.4 + random() ** 1.2 * 13, u: between(random, -1, 1) }),
    ({ u, d }) => !(Math.abs(u) < 0.3 && d > 8.6 && d < 16)
  )
  return loneliest(choices, taken, () => 0)
}

export const ownOf = (key: string): number => (hash(key) % 1000) / 1000

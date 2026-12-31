import { clamp } from '../color'
import { approach } from '../tank/dice'

/**
 * 鹿の体と足運び。肩の高さを1とする。xは左右、dは奥行き、hは地面からの高さ。
 * 足は、着いている間は、地面の1点から動かさない。
 */

export interface Foot {
  x: number
  d: number
  h: number
  /** 前へ振り出している途中か。 */
  swinging: boolean
  /** 振り出しの進み具合(0〜1)。着いていれば1。 */
  progress: number
  /** 振り出した場所と、そのときの歩みの進み具合。 */
  fromX: number
  fromD: number
  fromPhase: number
  /** この1歩で、もう振り出したか。 */
  used: boolean
}

export interface Deer {
  x: number
  d: number
  /** 向き。0なら右、πなら左、π/2なら奥、-π/2なら手前。 */
  yaw: number
  speed: number
  /** 出したい速さと、曲がりたい速さ。 */
  wish: number
  veer: number
  /** 今、曲がっている速さ。 */
  turn: number
  running: boolean
  /** 4歩の進み具合(0〜1)。 */
  phase: number
  feet: Foot[]
  /** 体の上下と、前後の傾き。 */
  rise: number
  pitch: number
  /** 草を食べる、警戒する、の度合い(0〜1)。 */
  graze: number
  alert: number
  /** 首を回す向きと、向けたい先。0なら前。 */
  look: number
  lookTo: number
  /** 尾を立てた度合い(0〜1)。 */
  flag: number
  /** 耳の動きと、かむ動きの進み具合。 */
  ear: number
  chew: number
  fade: number
}

interface Leg {
  hind: boolean
  /** 体の右側なら1、左側なら-1。 */
  side: 1 | -1
  /** 立っているときの、前後の場所。 */
  home: number
}

/** 左後ろ、左前、右後ろ、右前。 */
export const LEGS: readonly Leg[] = [
  { hind: true, side: -1, home: -0.375 },
  { hind: false, side: -1, home: 0.3 },
  { hind: true, side: 1, home: -0.375 },
  { hind: false, side: 1, home: 0.3 }
]

interface Gait {
  /** 足ごとの、振り出す順番。 */
  at: readonly number[]
  /** 1歩のうち、着いている割合。 */
  duty: number
  stride: number
  lift: number
}
/** 歩くときは、着いている割合が半分より多いので、いつも2本以上が地面にある。 */
const WALK: Gait = { at: [0, 0.25, 0.5, 0.75], duty: 0.66, stride: 0.92, lift: 0.1 }
const RUN: Gait = { at: [0, 0.48, 0.07, 0.55], duty: 0.3, stride: 2.7, lift: 0.26 }
/** これより長く一度に進めると、足の動きが飛ぶ(秒)。 */
const MAX_STEP = 1 / 30
const CIRCLE = Math.PI * 2

/** 近いほうの回り方で、向きの差を求める(-π〜π)。 */
export const turnBetween = (from: number, to: number): number =>
  Math.atan2(Math.sin(to - from), Math.cos(to - from))

const smooth = (x: number): number => x * x * (3 - 2 * x)

export function newDeer(x: number, d: number, yaw: number): Deer {
  const deer: Deer = {
    ...{ x, d, yaw, speed: 0, wish: 0, veer: 0, turn: 0, running: false, phase: 0, rise: 0, pitch: 0 },
    ...{ graze: 0, alert: 0, look: 0, lookTo: 0, flag: 0, ear: 0, chew: 0, fade: 1 },
    feet: LEGS.map(() => ({
      ...{ x: 0, d: 0, h: 0, swinging: false, progress: 1 },
      ...{ fromX: 0, fromD: 0, fromPhase: 0, used: false }
    }))
  }
  standStill(deer)
  return deer
}

/** 4本の足を、体の下にそろえる。 */
export function standStill(deer: Deer): void {
  deer.feet.forEach((foot, i) => {
    const [x, d] = homeOf(deer, i)
    Object.assign(foot, { x, d, h: 0, swinging: false, progress: 1 })
  })
}

/** 足を着きたい場所。aheadは、体が進む分だけ前へずらす長さ。 */
function homeOf(deer: Deer, i: number, ahead = 0): [x: number, d: number] {
  const { hind, side, home } = LEGS[i]!
  const spread = deer.graze > 0.25 ? (hind ? -0.02 : side < 0 ? 0.17 : -0.1) : 0 // 食べる間は、前足を開く
  const along = home + ahead + spread
  const across = side * 0.074
  const [c, s] = [Math.cos(deer.yaw), Math.sin(deer.yaw)]
  return [deer.x + c * along - s * across, deer.d + s * along + c * across]
}

/** 体を進める。着いた足があれば、そのたびにonLandを呼ぶ。 */
export function stepDeer(deer: Deer, seconds: number, onLand: (foot: Foot) => void = () => {}): void {
  for (let left = seconds; left > 1e-9; left -= MAX_STEP) advance(deer, Math.min(left, MAX_STEP), onLand)
}

function advance(deer: Deer, seconds: number, onLand: (foot: Foot) => void): void {
  const { running } = deer
  const gait = running ? RUN : WALK
  deer.speed = approach(deer.speed, deer.wish, running ? 4.5 : deer.wish > deer.speed ? 2.2 : 3, seconds)
  if (deer.wish === 0 && deer.speed < 0.02) deer.speed = 0
  deer.turn = approach(deer.turn, deer.veer, 4, seconds)
  deer.yaw += deer.turn * seconds * (running ? 1 : clamp(deer.speed / 0.35, 0.25))
  deer.x += Math.cos(deer.yaw) * deer.speed * seconds
  deer.d += Math.sin(deer.yaw) * deer.speed * seconds

  // 歩幅は速さで変わる。止まりかけでも、浮いた足は下ろしきり、ずれた足は置き直す
  const stride = gait.stride * (0.62 + 0.38 * clamp(deer.speed / (running ? 4 : 0.75)))
  const isLoose = isOff(deer)
  const pace = Math.max(deer.speed / stride, isLoose ? (running ? 1.6 : 0.62) : 0)
  deer.phase = (deer.phase + pace * seconds) % 1
  const air = 1 - gait.duty
  const ahead = ((deer.speed / Math.max(0.3, pace)) * gait.duty) / 2
  deer.feet.forEach((foot, i) => {
    const phase = (deer.phase - gait.at[i]! + 2) % 1 // 0から振り出し、airで着く
    if (!foot.swinging) {
      if (phase >= air) foot.used = false
      else if (phase < air * 0.55 && !foot.used) {
        const [x, d] = homeOf(deer, i, ahead)
        if (Math.hypot(foot.x - x, foot.d - d) <= (deer.speed > 0.05 ? 0.02 : 0.055)) return
        Object.assign(foot, { swinging: true, used: true, fromX: foot.x, fromD: foot.d, fromPhase: phase })
      }
    }
    if (!foot.swinging) return
    const isDone = phase >= air || phase < foot.fromPhase
    const share = isDone ? 1 : clamp((phase - foot.fromPhase) / (air - foot.fromPhase))
    // 着くまでに体が進む分も、先に見込む
    const [x, d] = homeOf(deer, i, ahead + (deer.speed * (1 - share) * air) / Math.max(0.3, pace))
    const eased = smooth(clamp(share * 1.04))
    foot.x = foot.fromX + (x - foot.fromX) * eased
    foot.d = foot.fromD + (d - foot.fromD) * eased
    foot.progress = share
    foot.h = isDone ? 0 : Math.sin(Math.PI * share ** 0.8) * gait.lift * (LEGS[i]!.hind ? 0.8 : 1)
    if (!isDone) return
    foot.swinging = false
    onLand(foot)
  })

  const beat = deer.phase * CIRCLE
  const stroll = clamp(deer.speed / 0.6)
  const rise = running ? Math.max(0, Math.sin(beat - 2.2)) * 0.2 - 0.03 : -0.012 + 0.01 * Math.cos(beat * 2) * stroll
  const pitch = running ? 0.17 * Math.cos(beat - 1.2) : 0.01 * Math.sin(beat * 2 + 0.6) * stroll
  deer.rise = approach(deer.rise, rise, running ? 18 : 7, seconds)
  deer.pitch = approach(deer.pitch, pitch, running ? 16 : 7, seconds)
  deer.flag = approach(deer.flag, running || deer.alert > 0.8 ? 1 : 0, 7, seconds)
  deer.look = approach(deer.look, deer.lookTo, 2.6, seconds)
  deer.chew = deer.graze > 0.85 ? deer.chew + seconds : 0
}

/** 浮いているか、体の下からずれている足があるか。 */
const isOff = (deer: Deer): boolean =>
  deer.feet.some((foot, i) => {
    if (foot.swinging) return true
    const [x, d] = homeOf(deer, i)
    return Math.hypot(foot.x - x, foot.d - d) > 0.07
  })

/** まだ歩みが止まっていないか。 */
export const isMoving = (deer: Deer): boolean => deer.speed > 0.05

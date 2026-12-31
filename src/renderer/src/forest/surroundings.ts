import { clamp } from '../color'

const HOUR = 3600
/** いちばん深くなるまでの時間。 */
const DEEPEST = 24
/** 小さいほど、始めに早く深くなる(時間)。 */
const HASTE = 0.25
/** 始めたばかりでも、少しは生えている。 */
const LEAST = 0.05
/** サインインしてからの長さが分からないときの深さ。 */
const MIDDLE = 0.5

/** 森の深さ(0〜1)。サインインしてからの長さ(秒)で決める。始めの数時間で早めに深くなり、24時間でいちばん深くなる。 */
export function forestDepth(signedIn: number | null): number {
  if (signedIn === null) return MIDDLE
  const hours = signedIn / HOUR
  return clamp(Math.log1p(hours / HASTE) / Math.log1p(DEEPEST / HASTE), LEAST)
}

export interface Moon {
  /** 左の端(0)から右の端(1)まで。 */
  across: number
  /** 高さ(0〜1)。 */
  height: number
  /** 明るさ(0〜1)。出入りの前後だけ、薄くなる。 */
  light: number
}

/** 上ってから沈むまでの長さ(時間)と、薄くしておく長さ。 */
const NIGHT = 12
const TWILIGHT = 0.5

/** 月の場所。18時に左から上り、0時にいちばん高く、6時に右へ沈む。6時から18時も、同じ道をもう一度通る。 */
export function moonAt(time: Date): Moon {
  const hours = time.getHours() + time.getMinutes() / 60 + time.getSeconds() / 3600
  const since = (hours + 6) % NIGHT
  const across = since / NIGHT
  return { across, height: Math.sin(Math.PI * across), light: clamp(Math.min(since, NIGHT - since) / TWILIGHT) }
}

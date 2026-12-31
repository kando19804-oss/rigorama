/** 0以上1未満の数を返す。テストでは、決まった並びに差し替える。 */
export type Random = () => number

export const between = (random: Random, from: number, to: number): number => from + (to - from) * random()

/** 今の値を、目標へなめらかに近づける。rateが大きいほど速い。 */
export const approach = (now: number, goal: number, rate: number, seconds: number): number =>
  now + (goal - now) * (1 - Math.exp(-seconds * rate))

/** 文字から決まる、かたよりの少ない整数。 */
export function hash(text: string): number {
  let h = 2166136261
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619)
  h = Math.imul(h ^ (h >>> 13), 1540483477)
  return (h ^ (h >>> 15)) >>> 0
}

/** 種が同じなら、いつも同じ並びになる乱数。 */
export function seeded(seed: number): Random {
  let state = seed >>> 0
  return () => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 2 ** 32
}

/** 0以上1未満の数を返す。テストでは、決まった並びに差し替える。 */
export type Random = () => number

export const between = (random: Random, from: number, to: number): number => from + (to - from) * random()

/** 今の値を、目標へなめらかに近づける。rateが大きいほど速い。 */
export const approach = (now: number, goal: number, rate: number, seconds: number): number =>
  now + (goal - now) * (1 - Math.exp(-seconds * rate))

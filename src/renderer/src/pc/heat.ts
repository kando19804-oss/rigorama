import { mix, type Rgb } from '../color'

export const ICE: Rgb = [98, 214, 240]

/** 温度(℃)と色の対応。 */
const RAMP: readonly [temperature: number, color: Rgb][] = [
  [30, ICE],
  [50, [205, 240, 238]],
  [64, [255, 190, 110]],
  [78, [255, 106, 72]],
  [92, [255, 48, 40]]
]

export function heatColor(level: number): Rgb {
  if (level <= RAMP[0]![0]) return RAMP[0]![1]
  for (let i = 1; i < RAMP.length; i++) {
    const [low, from] = RAMP[i - 1]!
    const [high, to] = RAMP[i]!
    if (level <= high) return mix(from, to, (level - low) / (high - low))
  }
  return RAMP.at(-1)![1]
}

/**
 * 色や光り方を決める強さ。温度が取れればそのまま使い、取れなければ使用率で決める。
 * 見た目だけに使い、温度として表示してはいけない。どちらもなければnull。
 */
export function heatLevel(temperature: number | null, usage: number | null): number | null {
  return temperature ?? (usage === null ? null : 30 + usage * 0.55)
}

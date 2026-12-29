export type Rgb = readonly [number, number, number]

export const rgba = (c: readonly number[], alpha: number): string =>
  `rgba(${c[0]! | 0},${c[1]! | 0},${c[2]! | 0},${alpha})`

export const mix = (a: Rgb, b: Rgb, t: number): Rgb => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t
]

const WHITE: Rgb = [255, 255, 255]
export const lighten = (c: Rgb, k: number): Rgb => mix(c, WHITE, k)

export const clamp = (v: number, min = 0, max = 1): number => Math.max(min, Math.min(max, v))

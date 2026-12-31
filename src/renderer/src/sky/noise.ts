import { seeded } from '../tank/dice'

const TABLE = ((random) => Float32Array.from({ length: 4096 }, () => random()))(seeded(11))

/** なめらかな乱れ(0〜1)。rowが違えば、別の乱れになる。 */
export function noise(x: number, row = 0): number {
  const i = Math.floor(x)
  const t = x - i
  const at = (j: number): number => TABLE[(j * 131 + row * 977) & 4095]!
  return at(i) + (at(i + 1) - at(i)) * t * t * (3 - 2 * t)
}

/** 縦と横になめらかな乱れ(0〜1)。 */
export function noise2(x: number, y: number): number {
  const j = Math.floor(y)
  const t = y - j
  const [a, b] = [noise(x, j & 255), noise(x, (j + 1) & 255)]
  return a + (b - a) * t * t * (3 - 2 * t)
}

/** 画面に依存しない計算。 */

export type Vec3 = [x: number, y: number, z: number]

export interface Placed {
  x: number
  z: number
  level: number
}

/** 床の中心から端までの長さ。 */
export const FLOOR_HALF = 4.2

/** 床から少し浮かせて、ケーブルが床に埋もれないようにする高さ。 */
const CABLE_LIFT = 0.03

export function easeOut(x: number): number {
  return x <= 0 ? 0 : x >= 1 ? 1 : 1 - Math.pow(1 - x, 3)
}

export function easeInOut(x: number): number {
  return x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x)
}

/** 行き過ぎてから戻る動き。機器が飛び出す演出に使う。 */
export function easeOutBack(x: number): number {
  return x <= 0 ? 0 : x >= 1 ? 1 : 1 + 2.7 * Math.pow(x - 1, 3) + 1.7 * Math.pow(x - 1, 2)
}

/** 階層の床の高さ。有線の階が0で、上がプラス。 */
export function floorHeight(level: number, gap: number): number {
  return (1 - level) * gap
}

/** 親から子へ、床に沿って直角に曲がるケーブルの通り道。 */
export function cableRoute(child: Placed, parent: Placed, gap: number): Vec3[] {
  const { x, z } = child
  const { x: px, z: pz } = parent
  const y = floorHeight(child.level, gap) + CABLE_LIFT
  const path: Vec3[] = []
  if (parent.level !== child.level) path.push([px, floorHeight(parent.level, gap), pz])
  path.push([px, y, pz])
  if (x !== px && z !== pz) path.push(Math.abs(x - px) > Math.abs(z - pz) ? [px, y, z] : [x, y, pz])
  path.push([x, y, z])
  return path
}

/** 道のりのratio(0〜1)までを切り出す。最後の点が、その位置になる。 */
export function partialPath(path: readonly Vec3[], ratio: number): Vec3[] {
  const first = path[0]
  if (!first) return []
  const lengths: number[] = []
  let total = 0
  for (let i = 1; i < path.length; i++) {
    const [a, b] = [path[i - 1]!, path[i]!]
    const length = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2])
    lengths.push(length)
    total += length
  }

  let rest = total * ratio
  const out: Vec3[] = [first]
  for (let i = 1; i < path.length; i++) {
    const [a, b, length] = [path[i - 1]!, path[i]!, lengths[i - 1]!]
    if (rest >= length) {
      out.push(b)
      rest -= length
    } else {
      const k = rest / length
      out.push([a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k])
      break
    }
  }
  return out
}

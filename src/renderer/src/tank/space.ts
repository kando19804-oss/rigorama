/** 水槽の大きさと、画面の上の位置。xは左右、yは底(0)から水面、zは手前(0)から奥。いつも正面から見る。 */

/** 水面の高さと、奥行き。 */
export const SURFACE = 10
export const DEPTH = 13
/** 奥のものが小さくなる度合いと、目の高さ。 */
const FOCUS = 15
const EYE = 5.6
/** 窓の高さに対する、水面の位置と、1の長さ。水面の上には、見出しとボタンを置く。 */
export const WATER_LINE = 0.118
const UNIT = 0.0862
/** 生き物をそのままの大きさで描く、横幅の半分。狭い窓では縮める。 */
const USUAL_HALF = 8.2
const MIN_FIT = 0.5
const MAX_FIT = 1.08

export class TankSpace {
  width = 1
  height = 1
  /** 手前での、1の長さ(ピクセル)。 */
  unit = 1
  /** 手前での、横幅の半分。 */
  half = USUAL_HALF
  /** 窓の広さに合わせた、生き物の大きさ。 */
  fit = 1

  resize(width: number, height: number): void {
    this.width = Math.max(1, width)
    this.height = Math.max(1, height)
    this.unit = this.height * UNIT
    this.half = this.width / 2 / this.unit
    this.fit = Math.max(MIN_FIT, Math.min(MAX_FIT, this.half / USUAL_HALF))
  }

  scaleAt(z: number): number {
    return FOCUS / (FOCUS + z)
  }

  screenX(x: number, z: number): number {
    return this.width / 2 + x * this.scaleAt(z) * this.unit
  }

  screenY(y: number, z: number): number {
    const middle = this.height * WATER_LINE + (SURFACE - EYE) * this.unit
    return middle - (y - EYE) * this.scaleAt(z) * this.unit
  }

  /** その奥行きで、泳いでよい端。奥ほど広い。 */
  reach(z: number, length = 0): number {
    return Math.max(0.4, this.half / this.scaleAt(z) - length * 0.45)
  }
}

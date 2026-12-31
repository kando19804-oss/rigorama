/**
 * 森の広さと、画面の上の位置。地面に立って、いつも正面から見る。
 * xは左右、yは地面からの高さ、dは手前からの距離(どれも、およそメートル)。
 * 木の場所は、窓の幅が変わっても端に寄らないように、画面の端を±1とするuで持つ。
 */

/** 目の高さ。 */
const EYE = 1.35
/** 窓の高さに対する、地平線の位置と、遠近の付き方。 */
const HORIZON = 0.6
const FOCUS = 1.15

export class ForestSpace {
  width = 1
  height = 1

  resize(width: number, height: number): void {
    this.width = Math.max(1, width)
    this.height = Math.max(1, height)
  }

  /** その距離での、1メートルの長さ(ピクセル)。 */
  scaleAt(d: number): number {
    return (this.height * FOCUS) / d
  }

  /** その距離での、画面の横幅の半分(メートル)。 */
  half(d: number): number {
    return this.width / 2 / this.scaleAt(d)
  }

  screenX(x: number, d: number): number {
    return this.width / 2 + x * this.scaleAt(d)
  }

  /** uで表した左右の位置。 */
  screenU(u: number): number {
    return (this.width / 2) * (1 + u)
  }

  screenY(y: number, d: number): number {
    return this.height * HORIZON + (EYE - y) * this.scaleAt(d)
  }
}

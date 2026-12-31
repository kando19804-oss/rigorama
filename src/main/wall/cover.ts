/** 画面の中の範囲(ピクセル)。 */
export interface Area {
  x: number
  y: number
  width: number
  height: number
}

/** 調べる点の数。左右にちょうど半分ずつ並べた窓の、境目には来ない数にする。 */
const COLUMNS = 16
const ROWS = 8

/** 画面に等しい間隔で取った点。 */
export function checkPoints({ x, y, width, height }: Area): [x: number, y: number][] {
  return Array.from({ length: COLUMNS * ROWS }, (_, i) => [
    Math.floor(x + (((i % COLUMNS) + 0.5) / COLUMNS) * width),
    Math.floor(y + ((Math.floor(i / COLUMNS) + 0.5) / ROWS) * height)
  ])
}

/** どの点にもデスクトップが見えていなければ、すっかり隠れている。 */
export const isCovered = (area: Area, isBare: (x: number, y: number) => boolean): boolean =>
  !checkPoints(area).some(([x, y]) => isBare(x, y))

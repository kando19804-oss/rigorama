import type { Creature } from '../../../shared/processes'
import type { Census, Resident } from './census'
import type { App } from './creature'
import type { RowIcons } from './rows'

/** 名札を置いてよい、左右の範囲(ピクセル)。 */
export type ClearRange = readonly [left: number, right: number]

/** 動いているアプリを、絵にするもの。 */
export interface HabitatView {
  /** 選んでいるものと、一覧でマウスを乗せているアプリ。 */
  chosen: Resident | null
  hovered: App | null
  resize(width: number, height: number, ratio: number): void
  /** stillなら、周りのものも動かさない。 */
  draw(model: Census, still: boolean, range: ClearRange): void
  /** その場所にいるもの。 */
  dwellerAt(x: number, y: number): Resident | null
  /** アプリを表すもの。いくつかあれば、選ぶのにいちばんよいもの。 */
  chiefOf(model: Census, key: string, range: ClearRange): Resident | null
  /** しばらく映さないので、ためた絵を捨てる。 */
  release(): void
}

/** 動いているアプリを見せる場所。水槽と森で、絵と言葉だけが違う。 */
export interface Habitat {
  readonly title: string
  /** 絵の説明。読み上げに使う。 */
  readonly label: string
  /** 下に出す案内。 */
  readonly guide: string
  /** 一覧の行の頭に付ける形。 */
  readonly icons: RowIcons
  readonly view: HabitatView
  /** 開くたびに作り直す。窓の大きさを、viewに伝えてから呼ぶ。 */
  newModel(): Census
  /** いくつかのプロセスを、まとめて見せているときの説明。 */
  bundleNote(count: number, kind: Creature): string
}

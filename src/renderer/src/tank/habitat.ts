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
  /** 触らずにいるので、文字を減らすか。 */
  quiet: boolean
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

/** 早送りの間に添える文字。 */
export interface ReplayCaption {
  time: string
  note: string
  /** 下に出す案内。 */
  guide: string
}

/** これまでのことを、早送りで見せる仕掛け。 */
export interface Replay {
  /** 押すと始まり、もう一度押すと戻るボタンの言葉。 */
  readonly labels: readonly [start: string, stop: string]
  /** 早送りか、その後の絵を見せているか。 */
  readonly isOn: boolean
  /** 見せていなければnull。 */
  readonly caption: ReplayCaption | null
  /** stillなら、早送りせずに、終わりの絵を出す。 */
  start(model: Census, still: boolean): void
  /** nowなら、戻るところを見せない。 */
  stop(now?: boolean): void
  step(seconds: number, still: boolean): void
  /** 終わりの絵の中で、押せるアプリか。 */
  shows(key: string): boolean
}

/** 動いているアプリを見せる場所。水槽、森、星空で、絵と言葉だけが違う。 */
export interface Habitat {
  readonly title: string
  /** 絵の説明。読み上げに使う。 */
  readonly label: string
  /** 下に出す案内。 */
  readonly guide: string
  /** 一覧の行の頭に付ける形。 */
  readonly icons: RowIcons
  readonly view: HabitatView
  readonly replay?: Replay
  /** 選んだときの欄に、始めた時刻と、動いている長さも出すか。 */
  readonly tellsAge?: boolean
  /** 開くたびに作り直す。窓の大きさを、viewに伝えてから呼ぶ。 */
  newModel(): Census
  /** いくつかのプロセスを、まとめて見せているときの説明。 */
  bundleNote(count: number, kind: Creature): string
}

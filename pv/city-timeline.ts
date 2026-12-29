/** 3本目のPV(ディスクの街)の時間割。映像と音の両方が、ここの時刻に合わせる。 */
import { BEAT } from './clock.ts'

export * from './clock.ts'

const beat = (n: number): number => n * BEAT

/** 街の大写しから、PCの画面に戻る。 */
export const PC_AT = beat(4)
/** 「街を見る」を押す。 */
export const PRESS_AT = beat(7)
/** 街の画面に変わり、調べ始める。 */
export const CITY_AT = beat(7.5)
/** 見本の走査は14秒かかるので、縮めて見せる。 */
export const SCAN_SPEED = 3.2
/** ビルが生える動きも、少し速める。 */
export const GROW_SPEED = 1.3
/** 言葉を、高さの話に替える。 */
export const TALL_AT = beat(13)

export type ShotName = 'game' | 'video' | 'music' | 'tool' | 'store'
/** 種類ごとの大写し。2拍ずつ切り替える。 */
export const SHOTS: readonly { at: number; name: ShotName }[] = (
  ['game', 'video', 'music', 'tool', 'store'] as const
).map((name, i) => ({ name, at: beat(18 + i * 2) }))

/** いちばん高いビルに戻り、押す。 */
export const FIND_AT = beat(28)
export const PICK_AT = beat(30)
/** 街の全体まで引く。 */
export const WHOLE_AT = beat(34)

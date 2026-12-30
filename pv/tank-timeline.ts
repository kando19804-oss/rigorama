/** 4本目のPV(プロセスの水槽)の時間割。映像と音の両方が、ここの時刻に合わせる。 */
import { BEAT } from './clock.ts'

export * from './clock.ts'

const beat = (n: number): number => n * BEAT

/** 魚の大写しから、PCの画面に戻る。 */
export const PC_AT = beat(4)
/** 「プロセスの水槽を見る」を押す。 */
export const PRESS_AT = beat(7)
/** 水槽の画面に変わる。 */
export const TANK_AT = beat(7.5)
/** アプリを始めて、飛び込ませる時刻。 */
export const LAUNCHES = [
  { at: beat(8), name: 'modelroom', count: 1, megabytes: 1300 },
  { at: beat(9), name: 'chatterbox', count: 6, megabytes: 190 },
  { at: beat(10), name: 'webfox', count: 18, megabytes: 150 }
] as const
/** 続けて飛び込む間隔(秒)。src/renderer/src/tank/model.ts の DIVE_GAP と合わせる。 */
export const DIVE_GAP = 0.13
/** 言葉を、閉じたときの話に替える。 */
export const CLOSE_AT = beat(13)
/** アプリを終わらせて、泡にする時刻。 */
export const CLOSINGS = [
  { at: beat(13.5), name: 'modelroom' },
  { at: beat(14.5), name: 'chatterbox' },
  { at: beat(15.5), name: 'webfox' }
] as const
/** 群れを、端から順に泡にする間隔(秒)。 */
export const POP_GAP = BEAT / 8

export type ShotName = 'game' | 'school' | 'shrimp' | 'fast' | 'hung'
/** 種類や様子ごとの大写し。2拍ずつ切り替える。 */
export const SHOTS: readonly { at: number; name: ShotName }[] = (
  ['game', 'school', 'shrimp', 'fast', 'hung'] as const
).map((name, i) => ({ name, at: beat(18 + i * 2) }))

/** フグの場面。ふくらんでから、押す。 */
export const PUFF_AT = beat(28)
export const PUFF_TIME = beat(2.2)
export const PICK_AT = beat(31)
/** 水槽の全体。 */
export const WHOLE_AT = beat(34.5)

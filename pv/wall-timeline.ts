/** 5本目のPV(PCの状態を映す壁紙)の時間割。映像と音の両方が、ここの時刻に合わせる。 */
import { BEAT } from './clock.ts'

export * from './clock.ts'

const beat = (n: number): number => n * BEAT

/** 星座に、アプリの名前を付ける時刻。 */
export const NAMES_AT = beat(2.25)
export const NAMES_GAP = BEAT / 2

/** アプリを開く。言葉を出し、アイコンを押すと、星が増える。 */
export const OPEN_AT = beat(6.5)
export const OPEN_PRESS = beat(7.75)
export const STARS_AT = beat(8.25)
/** 星座の星を、1つずつつなぐ間隔(秒)。 */
export const DOT_GAP = 0.075

/** ゲームを始める。いちばん明るい星が灯り、オーロラが広がる。 */
export const PLAY_AT = beat(13)
export const PLAY_PRESS = beat(14.25)
export const CHIEF_AT = beat(14.75)
export const AURORA_AT = beat(15.25)
export const AURORA_TIME = beat(2.5)

/** 森の壁紙に替わり、鹿が歩いてくる。 */
export const QUIET_AT = beat(19.5)
export const WALK_AT = beat(20.25)
export const DEER_AT = beat(22.5)

/** 壁紙にできるものを、順に数える。 */
export const SKY_AT = beat(27)
export const TANK_AT = beat(28.5)
export const PC_AT = beat(30)
export const FOREST_AT = beat(31.5)
/** 「全部、壁紙で動きます。」と言い切る。 */
export const ALL_AT = beat(32.5)

/** 見ている人に、たずねる。 */
export const ASK_AT = beat(36)

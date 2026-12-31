/** 5本目のPV(動く壁紙と、プロセスの森と星空)の時間割。映像と音の両方が、ここの時刻に合わせる。 */
import { BEAT } from './clock.ts'

export * from './clock.ts'

const beat = (n: number): number => n * BEAT

/** オーロラの大写しから引いて、デスクトップになる。 */
export const PULL_AT = beat(4)
export const PULL_TIME = beat(1.75)
/** デスクトップのアイコンを、上から順に出す間隔(秒)。 */
export const ICON_GAP = BEAT / 4
export const ICON_COUNT = 5
/** アイコンを押す。 */
export const PRESS_AT = beat(7.5)

/** 壁紙にできるものを数え始め、壁紙を替える時刻。 */
export const COUNT_AT = beat(8)
export const TANK_AT = beat(9)
export const PC_AT = beat(10.5)
export const FOREST_AT = beat(12)
/** 「全部、壁紙で動きます。」と言い切る。 */
export const ALL_AT = beat(12.75)

/** デスクトップが消えて、森へ入る。 */
export const ENTER_AT = beat(15)
/** 木に、アプリの名前を付ける時刻。 */
export const NAMES_AT = beat(15.4)
export const NAMES_GAP = BEAT / 3
/** 鹿が歩き始め、言葉が鹿の話になり、こちらを見る。 */
export const WALK_AT = beat(16.25)
export const DEER_AT = beat(18.25)

/** 星空。星座が、星を1つずつつなぐ。 */
export const SKY_AT = beat(22)
export const DOT_GAP = 0.055
/** 「今日の軌跡」を始め、写真になる時刻。 */
export const TRAIL_AT = beat(26)
export const PHOTO_AT = beat(32)

/** 水槽、森、星空を、1拍ずつ並べる。 */
export const TRIO = [beat(36), beat(37), beat(38)] as const

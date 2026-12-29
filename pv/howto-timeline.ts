/** 2本目のPV(使い方)の時間割。映像と音の両方が、ここの時刻に合わせる。 */
import type { CaseConfig } from '../src/shared/pc'
import { BEAT } from './clock.ts'

export * from './clock.ts'

const beat = (n: number): number => n * BEAT

export type CaseRow = 'cooler' | 'gpuMount' | 'frontFans' | 'topFans' | 'rearFans' | 'memorySticks'

/** 構成を変える時刻。1つ目は言葉を読む時間をとり、あとは1拍ずつ。 */
export const CHANGES: readonly { at: number; row: CaseRow; patch: Partial<CaseConfig> }[] = [
  { at: beat(3), row: 'cooler', patch: { cooler: 'air' } },
  { at: beat(5), row: 'gpuMount', patch: { gpuMount: 'horizontal' } },
  { at: beat(6), row: 'frontFans', patch: { frontFans: 2 } },
  { at: beat(7), row: 'topFans', patch: { topFans: 1 } },
  { at: beat(8), row: 'rearFans', patch: { rearFans: 2 } },
  { at: beat(9), row: 'memorySticks', patch: { memorySticks: 2 } }
]

/** カメラがPCから引く。 */
export const PULL_AT = beat(10)
export const PULL_SECONDS = beat(3)
export const HOME_AT = PULL_AT + PULL_SECONDS

/** 不明な機器を押す。 */
export const TAP_AT = beat(14)
/** 「編集」を押す。 */
export const EDIT_AT = beat(18)
/** 名前を打つ。 */
export const NAME = '仕事用ノートPC'
export const TYPE_AT = beat(18.75)
export const TYPE_GAP = BEAT / 4
/** 種類の欄を開き、選ぶ。 */
export const KIND_AT = beat(21)
export const PICK_AT = beat(22)

/** 機器をつかみ、つなぐ相手に重ねて、離す。 */
export const DRAG_AT = beat(24)
export const GRAB_AT = beat(25)
export const OVER_AT = beat(27)
export const DROP_AT = beat(28)

/** 「再スキャン」を押す。実際は10秒ほどかかるので、縮めて見せる。 */
export const RESCAN_AT = beat(34)
export const RESCAN_SPEED = 1.6
/** 直した機器が、直したまま出てきたことを知らせる。 */
export const KEPT_AT = beat(37.5)

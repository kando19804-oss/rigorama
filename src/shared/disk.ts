import { UNAVAILABLE } from './pc'

/**
 * ディスクの健康状態。no-warning=故障の予告の有無しか読めず、予告がない。unknown=読めない。
 */
export type DiskHealth = 'good' | 'caution' | 'bad' | 'no-warning' | 'unknown'

/** 注意や異常とした理由。 */
export type DiskProblem =
  /** ディスク自身が故障を予告している。 */
  | 'predicted-failure'
  /** NVMeのSSDが重大な警告を出している。 */
  | 'critical-warning'
  /** 傷んだセクターがある。 */
  | 'bad-sectors'
  /** 読み取れなかったデータがある。 */
  | 'media-errors'
  /** 残りの寿命が少ない。 */
  | 'worn-out'


export const HEALTH_NAMES: Record<DiskHealth, string> = {
  good: '正常',
  caution: '注意',
  bad: '異常',
  'no-warning': '故障の予告なし',
  unknown: UNAVAILABLE
}

const SAVE_NOW = 'すぐに、大事なデータをほかの場所に保存してください。'
const SAVE_COPY = '大事なデータを、ほかの場所にも保存してください。'
/** 理由と、勧めること。 */
export const PROBLEM_NOTES: Record<DiskProblem, string> = {
  'predicted-failure': `ディスクが故障を予告しています。${SAVE_NOW}`,
  'critical-warning': `ディスクが重大な警告を出しています。${SAVE_NOW}`,
  'bad-sectors': `傷んだ場所が見つかりました。${SAVE_COPY}`,
  'media-errors': `読み取れなかったデータがあります。${SAVE_COPY}`,
  'worn-out': `残りの寿命が少なくなっています。${SAVE_COPY}`
}

export interface DiskVolume {
  /** ドライブ名。例: C: */
  drive: string
  /** バイト数。 */
  free: number
  total: number
}

/** 画面に出すドライブ。 */
export interface MarkedVolume extends DiskVolume {
  /** 街を見るときに渡す印。ドライブやフォルダーを自由に指定することはできない。 */
  id: string
}

/** ディスク1台の状態。取れない値はnullにし、推測値は入れない。シリアル番号は持たない。 */
export interface DiskStatus {
  model: string | null
  kind: 'SSD' | 'HDD' | null
  usb: boolean
  /** 休止しているか。起こさないように、その間は値を読まない。 */
  asleep: boolean
  /** 休止していて、まだ一度も読んでいなければnull。 */
  health: DiskHealth | null
  problem: DiskProblem | null
  temperature: number | null
  /** ディスク自身が決めた、警告の温度以上か。 */
  hot: boolean
  /** SSDの残りの寿命(%)。 */
  life: number | null
  volumes: DiskVolume[]
}

export interface MarkedDisk extends DiskStatus {
  volumes: MarkedVolume[]
}

/** 1台だけを代表で見せるときの順。 */
const WORST_FIRST: readonly DiskHealth[] = ['bad', 'caution', 'good', 'no-warning', 'unknown']

export function worstHealth(disks: readonly DiskStatus[]): DiskHealth | null {
  return WORST_FIRST.find((health) => disks.some((d) => d.health === health)) ?? null
}

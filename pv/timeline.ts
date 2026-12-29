/** PVの時間割。映像と音の両方が、ここの時刻に合わせる。 */

import { BAR, BEAT } from './clock.ts'

export * from './clock.ts'

/** ゲームが始まり、熱くなり始める。 */
export const GAME_AT = BAR * 2
/** カメラがPCから引き始める。家の図の時計も、ここから始まる。 */
export const PULL_AT = BAR * 4
export const PULL_SECONDS = BAR
/** 機器が見つかり始める。 */
export const BUILD_AT = BAR * 5
/** 知らない機器が出る。 */
export const UNKNOWN_AT = BAR * 7
/** 知らない機器から、インターネットまでの道を光らせる。 */
export const ROUTE_AT = BAR * 7.5
/** 窓を閉じて、通知領域のアイコンになる。 */
export const CLOSE_AT = BAR * 8.5
export const ALERT_AT = BAR * 9

export const UNKNOWN_ID = 'unknown'

/** 機器が見つかる時刻。拍に合わせて、だんだん速くする。 */
export const ARRIVALS: readonly { id: string; at: number }[] = (() => {
  const eighths = ['rt', 'onu', 'net', 'sw', 'nas', 'pve', 'game', 'sub']
  const sixteenths = [
    ...['mini', 'tv', 'prn', 'ap1', 'ap2', 'ph1', 'spk'],
    ...['tab', 'lamp', 'vac', 'ph2', 'cam', 'note']
  ]
  const start = BUILD_AT + (eighths.length * BEAT) / 2
  return [
    ...eighths.map((id, i) => ({ id, at: BUILD_AT + (i * BEAT) / 2 })),
    ...sixteenths.map((id, i) => ({ id, at: start + (i * BEAT) / 4 })),
    { id: UNKNOWN_ID, at: UNKNOWN_AT }
  ]
})()

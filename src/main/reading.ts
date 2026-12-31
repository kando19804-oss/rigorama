import type { AppPlace } from '../shared/processes'
import { showsApps, type WallKind } from '../shared/wallpaper'

/** 値を見ている相手。 */
export interface Viewers {
  /** 窓。hiddenは、最小化している間。 */
  window: 'shown' | 'hidden' | 'closed'
  /** 窓で開いている、動いているアプリを見せる場所。 */
  place: AppPlace | null
  wall: WallKind | null
}

/** 読むもの。窓と壁紙のどちらかが見ていれば読み、同じものは1つで済ませる。 */
export interface Reading {
  metrics: boolean
  /** pausedは、窓を戻したときに続きから読めるように、開いたまま休む。 */
  processes: 'on' | 'paused' | 'off'
  /** 森と星空に要る、動いている長さなども読むか。 */
  ages: boolean
  /** 星空に要る、GPUの使用率も読むか。 */
  gpu: boolean
  /** 温度とファンを測り続けてよいか。 */
  sensors: boolean
}

export function readingFor({ window, place, wall }: Viewers): Reading {
  const seen = window === 'shown' ? place : null
  const isSeen = (where: AppPlace): boolean => seen === where || wall === where
  return {
    metrics: window === 'shown' || wall === 'pc',
    processes: seen || showsApps(wall) ? 'on' : place ? 'paused' : 'off',
    ages: isSeen('forest') || isSeen('sky'),
    gpu: isSeen('sky'),
    sensors: window !== 'closed' || wall === 'pc'
  }
}

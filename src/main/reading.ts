import type { WallKind } from '../shared/wallpaper'

/** 値を見ている相手。 */
export interface Viewers {
  /** 窓。hiddenは、最小化している間。 */
  window: 'shown' | 'hidden' | 'closed'
  /** 窓で、水槽を開いているか。 */
  tank: boolean
  wall: WallKind | null
}

/** 読むもの。窓と壁紙のどちらかが見ていれば読み、同じものは1つで済ませる。 */
export interface Reading {
  metrics: boolean
  /** pausedは、窓を戻したときに続きから読めるように、開いたまま休む。 */
  processes: 'on' | 'paused' | 'off'
  /** 温度とファンを測り続けてよいか。 */
  sensors: boolean
}

export function readingFor({ window, tank, wall }: Viewers): Reading {
  const isWatched = (window === 'shown' && tank) || wall === 'tank'
  return {
    metrics: window === 'shown' || wall === 'pc',
    processes: isWatched ? 'on' : tank ? 'paused' : 'off',
    sensors: window !== 'closed' || wall === 'pc'
  }
}

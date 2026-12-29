import { HEALTH_NAMES, PROBLEM_NOTES, worstHealth, type DiskStatus } from '../shared/disk'
import type { WatchedDisk } from './pc/disks'

export interface Alert {
  title: string
  body: string
}

const TITLES = { caution: 'ディスクに注意が必要です', bad: 'ディスクに異常があります' }

/**
 * 「注意」か「異常」になったディスクを知らせる。同じディスクの同じ状態は、2度知らせない。
 * ディスクの情報は保存しないので、アプリを始め直すと、もう一度知らせる。
 * 通知を出せなかったら(Windowsの設定で切ってあるときなど)、次に確かめたときに、もう一度試す。
 */
export class DiskAlerts {
  private readonly told = new Set<string>()

  constructor(private readonly show: (alert: Alert, onFailed: () => void) => void) {}

  check(disks: readonly WatchedDisk[]): void {
    for (const { number, model, kind, drives, health, problem } of disks) {
      if ((health !== 'caution' && health !== 'bad') || !problem) continue
      // 番号は抜き差しすると変わり、ドライブ名は壊れると読めなくなる。どれか1つでも同じなら、同じディスクと見なす
      const keys = [number, ...drives].map((place) => JSON.stringify([model, problem, place]))
      const known = keys.some((key) => this.told.has(key))
      for (const key of keys) this.told.add(key)
      if (known) continue
      const name = drives.join(' ') || (model ?? 'ディスク')
      const body = `${name}${kind ? `(${kind})` : ''} ${PROBLEM_NOTES[problem]}`
      this.show({ title: TITLES[health], body }, () => {
        for (const key of keys) this.told.delete(key)
      })
    }
  }
}

/** いちばん悪いディスクの健康状態。 */
export function healthSummary(disks: readonly DiskStatus[]): string {
  const worst = worstHealth(disks)
  if (worst) return HEALTH_NAMES[worst]
  return disks.length ? '休止中' : HEALTH_NAMES.unknown
}

import type { ProcessStatus } from '../../../shared/processes'
import { formatBytes } from '../bytes'
import type { App } from './creature'

/** 要注意の種類。数字から確実に言えることだけにし、怪しいかどうかは言わない。 */
export type WorryKind = 'hung' | 'memory' | 'cpu'

export interface Worry {
  kind: WorryKind
  app: App
  /** 当てはまるプロセスの印。CPUはアプリごとの合計で決めるので、null。 */
  process: number | null
  /** 名札や一覧に出す理由。 */
  reason: string
  /** 増えたバイト数。メモリでなければ0。 */
  grown: number
}

/** 同時に出す数。名札だらけになると、どれも目に入らない。 */
const MAX_WORRIES = 3
/** 1コアの半分を、この回数だけ続けて使ったら。値は1秒に1回届く。 */
export const LONG_BUSY = 180
/** この回数をひと区切りにして、いちばん少ないメモリを比べる。一時的な増え減りに惑わされないようにする。 */
const SPAN = 60
/** 1区切りでこれより増えたら、増えたと見なす。 */
const RISE = 30 * 2 ** 20
/** 続けて増えた区切りの数と、合わせて増えた量が、どちらもこれ以上なら知らせる。 */
const RISING_SPANS = 3
const GROWN = 300 * 2 ** 20

interface MemoryLog {
  /** 増え始める前のメモリ。 */
  base: number
  /** 前の区切りの、いちばん少ないメモリ。まだなければnull。 */
  before: number | null
  low: number
  readings: number
  /** 続けて増えた区切りの数。 */
  rising: number
}

/** プロセスごとに、メモリが増え続けているかを見張る。 */
export class MemoryWatch {
  private logs = new Map<number, MemoryLog>()

  /** 見張り直す。値の間が空いて、続いていたかどうかが分からないときに使う。 */
  forget(): void {
    this.logs.clear()
  }

  /** 1秒ごとの値を受け取り、増え続けているものの印と、増えたバイト数を返す。 */
  update(processes: readonly ProcessStatus[]): Map<number, number> {
    const before = this.logs
    const growing = new Map<number, number>()
    this.logs = new Map()
    for (const { id, memory } of processes) {
      const log = before.get(id) ?? { base: memory, before: null, low: Infinity, readings: 0, rising: 0 }
      this.logs.set(id, log)
      log.low = Math.min(log.low, memory)
      if (++log.readings >= SPAN) {
        const isRising = log.before !== null && log.low - log.before >= RISE
        log.rising = isRising ? log.rising + 1 : 0
        if (!isRising) log.base = log.low
        log.before = log.low
        log.low = Infinity
        log.readings = 0
      }
      if (log.rising >= RISING_SPANS && log.before! - log.base >= GROWN) growing.set(id, Math.max(0, memory - log.base))
    }
    return growing
  }
}

/**
 * 要注意のものを、急ぐ順に選ぶ。1つのアプリには、いちばん急ぐものを1つだけ出す。
 * ゲームは、CPUもメモリも多く使って当たり前なので、固まったときだけにする。
 */
export function findWorries(
  apps: Iterable<App>,
  processes: readonly ProcessStatus[],
  appOf: (process: ProcessStatus) => App,
  growing: ReadonlyMap<number, number>
): Worry[] {
  const hung = processes
    .filter((p) => p.hung)
    .map((p): Worry => ({ kind: 'hung', app: appOf(p), process: p.id, reason: '応答していません', grown: 0 }))
  const memory = processes
    .filter((p) => p.kind !== 'big' && growing.has(p.id))
    .map((p): Worry => {
      const grown = growing.get(p.id)!
      const reason = `メモリが増え続けています　+${formatBytes(grown)}`
      return { kind: 'memory', app: appOf(p), process: p.id, reason, grown }
    })
    .sort((a, b) => b.grown - a.grown)
  const cpu = [...apps]
    .filter((app) => app.kind !== 'big' && app.busyFor >= LONG_BUSY)
    .sort((a, b) => b.cpu! - a.cpu!)
    .map((app): Worry => {
      const reason = `CPUを使い続けています　${Math.floor(app.busyFor / 60)}分`
      return { kind: 'cpu', app, process: null, reason, grown: 0 }
    })
  const told = new Set<App>()
  const isFirst = ({ app }: Worry): boolean => !told.has(app) && !!told.add(app)
  return [...hung, ...memory, ...cpu].filter(isFirst).slice(0, MAX_WORRIES)
}

/** どうすればよいか。裏方は、開き直せるとは限らないので、勧めない。 */
export function adviceFor({ kind, app }: Worry): string {
  const isBack = app.kind === 'shrimp'
  if (kind === 'hung') {
    return isBack
      ? 'しばらく待つと、戻ることがあります。'
      : 'しばらく待つと、戻ることがあります。戻らずに閉じると、保存していない内容は消えます。'
  }
  if (kind === 'memory') {
    return isBack
      ? '増え続けると、PC全体が遅くなります。PCを再起動すると、減ることがあります。'
      : '増え続けると、PC全体が遅くなります。保存してから、開き直すと減ることがあります。'
  }
  return isBack
    ? '更新や検査の途中なら、しばらくすると収まります。'
    : '動画の書き出しなど、重い作業の途中ならふつうです。心当たりがなければ、開き直すと収まることがあります。'
}

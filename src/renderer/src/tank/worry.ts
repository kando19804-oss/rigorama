import { APP_NAME } from '../../../shared/app'
import type { ProcessStatus } from '../../../shared/processes'
import { formatBytes } from '../bytes'
import { words } from '../os'
import { BUSY_CPU, type App } from './creature'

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
export const MAX_WORRIES = 3
/** CPUは、この回数ごとの平均で見る。一瞬だけ下がっても、数え直さない。値は1秒に1回届く。 */
const CPU_SPAN = 10
const FULL_CORE = 100
/** 平均が1コアの半分を超えたまま、これだけ続いたら(秒)。 */
export const LONG_BUSY = 180
/** この回数をひと区切りにして、いちばん少ないメモリを比べる。一時的な増え減りに惑わされないようにする。 */
const SPAN = 60
/** 1区切りでこれより増えたら、増えたと見なす。 */
const RISE = 30 * 2 ** 20
/** 続けて増えた区切りの数と、合わせて増えた量が、どちらもこれ以上なら知らせる。 */
const RISING_SPANS = 3
const GROWN = 300 * 2 ** 20
/**
 * これだけ増えることがSPANの間なければ、止まったと見なす。
 * 一瞬の山や谷に惑わされないように、直近のRECENT回のいちばん少ない値で比べる。
 */
const STEP = 5 * 2 ** 20
const RECENT = 20

interface CpuLog {
  name: string
  sum: number
  readings: number
  /** 使い続けている長さ(秒)。 */
  busyFor: number
}

/** アプリごとに、CPUを使い続けている長さを数える。 */
export class CpuWatch {
  private logs = new Map<string, CpuLog>()

  /** 数え直す。値の間が空いて、続いていたかどうかが分からないときに使う。 */
  forget(): void {
    this.logs.clear()
  }

  /** 1秒ごとの値を受け取り、長く使い続けているものと、その長さ(秒)を返す。 */
  update(apps: ReadonlyMap<string, App>): Map<App, number> {
    const before = this.logs
    const busy = new Map<App, number>()
    this.logs = new Map()
    for (const [key, app] of apps) {
      const log = before.get(key) ?? this.renamed(before, apps, app) ?? { name: app.name, sum: 0, readings: 0, busyFor: 0 }
      this.logs.set(key, log)
      log.sum += Math.min(app.cpu ?? 0, FULL_CORE) // 多くのコアを一瞬だけ使うものを、使い続けているとは見なさない
      if (++log.readings >= CPU_SPAN) {
        log.busyFor = log.sum / log.readings > BUSY_CPU ? log.busyFor + log.readings : 0
        log.sum = log.readings = 0
      }
      if (log.busyFor >= LONG_BUSY) busy.set(app, log.busyFor)
    }
    return busy
  }

  /** 種類が後から変わると、アプリの鍵も変わるので、前の記録を引き継ぐ。 */
  private renamed(before: ReadonlyMap<string, CpuLog>, apps: ReadonlyMap<string, App>, { name }: App): CpuLog | undefined {
    for (const [key, log] of before) if (log.name === name && !apps.has(key)) return { ...log }
    return undefined
  }
}

interface MemoryLog {
  /** 増え始める前のメモリ。 */
  base: number
  /** 前の区切りの、いちばん少ないメモリ。まだなければnull。 */
  before: number | null
  low: number
  readings: number
  /** 続けて増えた区切りの数。 */
  rising: number
  recent: number[]
  /** 増え始めてから届いた高さと、それを超えてからの回数。 */
  peak: number
  sincePeak: number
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
      const log = before.get(id) ?? {
        ...{ base: memory, before: null, low: Infinity, readings: 0, rising: 0 },
        ...{ recent: [], peak: memory, sincePeak: 0 }
      }
      this.logs.set(id, log)
      log.low = Math.min(log.low, memory)
      log.recent.push(memory)
      if (log.recent.length > RECENT) log.recent.shift()
      const floor = Math.min(...log.recent)
      log.sincePeak++
      if (floor >= log.peak + STEP) {
        log.peak = floor
        log.sincePeak = 0
      }
      if (++log.readings >= SPAN) {
        const isRising = log.before !== null && log.low - log.before >= RISE
        log.rising = isRising ? log.rising + 1 : 0
        if (!isRising) {
          log.base = log.low
          log.peak = floor // 前の増え方と比べない
        } else log.peak = Math.min(log.peak, log.low) // 長く続いた山の高さと比べない
        log.before = log.low
        log.low = Infinity
        log.readings = 0
      }
      const grown = memory - log.base
      const isRising = log.rising >= RISING_SPANS && log.before! - log.base >= GROWN && log.sincePeak < SPAN
      if (isRising && grown >= GROWN) growing.set(id, grown)
    }
    return growing
  }
}

/**
 * 要注意のものを、急ぐ順に並べる。1つのアプリには、いちばん急ぐものを1つだけ出す。
 * ゲームは、CPUもメモリも多く使って当たり前なので、固まったときだけにする。
 * 自分のCPUも除く。水槽を映すのに使うので、眺めているだけで出てしまう。
 */
export function findWorries(
  processes: readonly ProcessStatus[],
  appOf: (process: ProcessStatus) => App,
  growing: ReadonlyMap<number, number>,
  busy: ReadonlyMap<App, number>,
  /** 前に出していたもの。同じ理由の中では、順番を入れ替えない。 */
  before: readonly Worry[]
): Worry[] {
  const place = ({ kind, app }: Worry): number => {
    const at = before.findIndex((w) => w.kind === kind && w.app === app)
    return at < 0 ? before.length : at
  }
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
    .sort((a, b) => place(a) - place(b) || b.grown - a.grown)
  const cpu = [...busy]
    .filter(([{ kind, name }]) => kind !== 'big' && name !== APP_NAME)
    .sort(([, a], [, b]) => b - a)
    .map(([app, seconds]): Worry => {
      const reason = `CPUを使い続けています　${Math.floor(seconds / 60)}分`
      return { kind: 'cpu', app, process: null, reason, grown: 0 }
    })
    .sort((a, b) => place(a) - place(b))
  const told = new Set<App>()
  const isFirst = ({ app }: Worry): boolean => !told.has(app) && !!told.add(app)
  return [...hung, ...memory, ...cpu].filter(isFirst)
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
      ? `増え続けると、${words.whole}全体が遅くなります。${words.whole}を再起動すると、減ることがあります。`
      : `増え続けると、${words.whole}全体が遅くなります。保存してから、開き直すと減ることがあります。`
  }
  return isBack
    ? '更新や検査の途中なら、しばらくすると収まります。'
    : '動画の書き出しなど、重い作業の途中ならふつうです。心当たりがなければ、開き直すと収まることがあります。'
}

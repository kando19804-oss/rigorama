import type { ProcessStatus } from '../../../shared/processes'
import { BUSY_COUNT, BUSY_CPU, lookOf, type App } from './creature'
import { appKey } from './groups'
import { CpuWatch, findWorries, MAX_WORRIES, MemoryWatch, type Worry } from './worry'

/** これより長く描いていないか、値が届いていなければ、その間のことは見せずに追い付く(秒)。receiveを呼ぶ側が使う。 */
export const MISSED = 4

/** 絵の中で、アプリを表すもの。水槽の魚やエビ、森の木やキノコ、星空の星座。 */
export interface Resident {
  key: string
  app: App
  /** これが表すプロセス。 */
  members: ProcessStatus[]
  memory: number
  cpu: number | null
  /** 要注意の理由。なければnull。 */
  worry: Worry | null
}

/** 値と一緒に届く、PCのこと。 */
export interface PcContext {
  /** 論理コアの数。 */
  cores: number
  /** サインインしてからの長さ(秒)。分からなければnull。 */
  signedIn: number | null
  /** このアプリの分を除いた、GPUの使用率(%)。分からなければnull。 */
  gpu: number | null
}
export const UNKNOWN_PC: PcContext = { cores: 1, signedIn: null, gpu: null }

export const sum = (members: readonly ProcessStatus[], pick: (p: ProcessStatus) => number | null): number | null => {
  const known = members.map(pick).filter((value) => value !== null)
  return known.length ? known.reduce((total, value) => total + value, 0) : null
}

/** 動いているアプリを数え、要注意のものを探す。水槽、森、星空の土台になる。画面には触れない。 */
export abstract class Census<R extends Resident = Resident> {
  /** 動いているアプリ。 */
  apps = new Map<string, App>()
  /** 動いているプロセスの数。 */
  count = 0
  /** CPUを使い続けているうち、いちばん重いアプリ。 */
  busiest: App | null = null
  /** 要注意のことの、すべてと、そのうち出すもの、当てはまるもの。どれも急ぐ順。 */
  allWorries: Worry[] = []
  worries: Worry[] = []
  worried: R[] = []
  /** 出しきれないものも含めた、要注意のアプリの鍵と、当てはまるもの。 */
  readonly carriers = new Map<string, R>()
  /** 選んでいるアプリの鍵。数が多くても、必ず描く。 */
  pinned: string | null = null
  private readonly memory = new MemoryWatch()
  private readonly cpu = new CpuWatch()

  /**
   * 1秒ごとの値を受け取る。quietlyなら、出入りの様子を見せずに、初めからいたことにする。
   * missedは、値が届かない間があったか。描いていなかっただけなら、違う。
   */
  abstract receive(processes: readonly ProcessStatus[], quietly: boolean, missed?: boolean, pc?: PcContext): void
  abstract step(seconds: number): void
  /** 動きを減らす設定のとき。動かさずに、大きさと明るさだけを変える。 */
  abstract arrange(): void
  /** アプリを表すもの。CPUを多く使っている順。 */
  abstract dwellersOf(key: string): R[]
  protected abstract everyone(): R[]

  /** 当てはまる要注意。CPUはアプリごとの合計で決めるので、同じアプリのどれにも当てはまる。 */
  worryOf({ app, members }: Resident): Worry | null {
    const isHere = (w: Worry): boolean => w.process === null || members.some((p) => p.id === w.process)
    return this.allWorries.find((w) => w.app === app && isHere(w)) ?? null
  }

  /** 選んでいたもの。まとめ方が変わっていたら、同じプロセスを含むもの。もういなければnull。 */
  find(one: R): R | null {
    const all = this.everyone()
    if (all.includes(one)) return one
    const ids = new Set(one.members.map((p) => p.id))
    // 種類が後から変わると、アプリの鍵も変わるので、ほかも探す
    return [...this.dwellersOf(one.app.key), ...all].find((d) => d.members.some((p) => ids.has(p.id))) ?? null
  }

  /** アプリごとに合計する。receiveの初めに呼ぶ。 */
  protected tally(processes: readonly ProcessStatus[], missed: boolean): Map<string, ProcessStatus[]> {
    const groups = new Map<string, ProcessStatus[]>()
    for (const p of processes) {
      const key = appKey(p)
      const group = groups.get(key)
      if (group) group.push(p)
      else groups.set(key, [p])
    }
    const before = this.apps
    this.apps = new Map()
    for (const [key, members] of groups) {
      const { name, kind } = members[0]!
      const app: App = before.get(key) ?? {
        ...{ key, name, kind, look: lookOf(name, kind), count: 0, memory: 0, cpu: null },
        ...{ busyFor: 0, activity: 0, fish: [], guide: null }
      }
      app.count = members.length
      app.memory = sum(members, (p) => p.memory)!
      app.cpu = sum(members, (p) => p.cpu)
      app.busyFor = (app.cpu ?? 0) > BUSY_CPU ? (missed ? 0 : app.busyFor) + 1 : 0
      this.apps.set(key, app)
    }
    this.count = processes.length
    this.busiest = null
    for (const app of this.apps.values()) {
      if (app.busyFor > BUSY_COUNT && app.cpu! > (this.busiest?.cpu ?? 0)) this.busiest = app
    }
    // 見ていなかった間も続いていたかは分からないので、数え直す
    if (missed) for (const watch of [this.memory, this.cpu]) watch.forget()
    const [growing, busy] = [this.memory.update(processes), this.cpu.update(this.apps)]
    this.allWorries = findWorries(processes, (p) => this.apps.get(appKey(p))!, growing, busy, this.allWorries)
    this.worries = this.allWorries.slice(0, MAX_WORRIES)
    return groups
  }

  /** 要注意のものに印を付ける。receiveの終わりに、出入りが済んでから呼ぶ。 */
  protected mark(): void {
    const found = new Map<R, Worry>()
    this.carriers.clear()
    for (const worry of this.allWorries) {
      const all = this.dwellersOf(worry.app.key)
      // 名札が、同じアプリの魚の間を飛び回らないように、前と同じ1匹を選ぶ
      const same = all.find((d) => d.worry?.kind === 'cpu' && (d.cpu ?? 0) * 2 > (all[0]!.cpu ?? 0))
      const who = worry.process === null ? (same ?? all[0]) : all.find((d) => d.members.some((p) => p.id === worry.process))
      if (!who) continue
      this.carriers.set(worry.app.key, who)
      if (this.worries.includes(worry)) found.set(who, worry)
    }
    this.worried = [...found.keys()]
    for (const d of this.everyone()) d.worry = found.get(d) ?? null
  }
}

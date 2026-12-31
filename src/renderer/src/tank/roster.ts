import type { ProcessStatus } from '../../../shared/processes'
import { Census, UNKNOWN_PC, type PcContext, type Resident } from './census'
import type { App } from './creature'

/** 続けてこの回数だけ見えたら、絵に出す。すぐに終わるものまで出すと、落ち着かない。 */
const SEEN_ENOUGH = 2
/** 裏方のほかに出す数の上限。 */
export const MAX_SHOWN = 100
/** もう出しているものは、これだけメモリが多いことにして選ぶ。入れ替わりをくり返さないようにする。 */
const STANDING = 1.5

/** アプリの見え方。 */
interface Sighting {
  /** 続けて見えた回数。 */
  times: number
  /** 初めて見えたときのtick。開いたときや、隠れていた間に見つけたなら、いつからか分からないので-Infinity。 */
  since: number
}

/** 動いているアプリを、1種類につき1つずつ絵に出す。森の木とキノコ、星空の星座と小さな星の、どちらの土台にもなる。 */
export abstract class Roster<R extends Resident> extends Census<R> {
  /** 裏方でないもの。多すぎるときは、メモリの多いものだけを入れる。 */
  protected readonly front = new Map<string, R>()
  /** 裏方。 */
  protected readonly back = new Map<string, R>()
  /** 消えていく途中のもの。 */
  leaving: R[] = []
  /** 値が届いた回数。1秒に1回届くので、長さを読めないときの時計に使う。 */
  private tick = 0
  /** アプリの見え方と、最後に届いたプロセス。 */
  private seen = new Map<string, Sighting>()
  private groups: ReadonlyMap<string, ProcessStatus[]> = new Map()

  receive(processes: readonly ProcessStatus[], quietly: boolean, missed = quietly, _pc: PcContext = UNKNOWN_PC): void {
    const groups = this.tally(processes, missed)
    this.look(groups, quietly, missed)
    this.groups = groups

    const chosen = this.choose()
    const running = new Set(processes.map((p) => p.id))
    for (const pool of [this.front, this.back]) {
      for (const [key, one] of pool) {
        if (this.apps.has(key) && (pool === this.back || chosen.has(key))) continue
        pool.delete(key)
        if (quietly) continue
        one.worry = null
        this.leaving.push(one)
        this.depart(one, !one.members.some((p) => running.has(p.id)))
      }
    }
    const ready = [...this.apps.values()].filter((app) => this.seen.get(app.key)!.times >= SEEN_ENOUGH)
    // メモリの多いものから、場所を決める
    for (const app of ready.sort((a, b) => b.memory - a.memory)) {
      if (app.kind === 'shrimp' || chosen.has(app.key)) this.enter(app)
    }
    this.mark()
    if (!quietly) return
    this.leaving = []
    for (const one of this.everyone()) this.finish(one)
  }

  dwellersOf(key: string): R[] {
    const one = this.front.get(key) ?? this.back.get(key)
    return one ? [one] : []
  }

  /** 一覧で選ばれたアプリを表すもの。多すぎて出していなければ、その場で出す。 */
  summon(key: string): R | null {
    const app = this.apps.get(key)
    return this.dwellersOf(key)[0] ?? (app ? this.enter(app) : null)
  }

  /** 新しく現れたもの。ageは、動いている長さ(秒)。 */
  protected abstract create(app: App, members: ProcessStatus[], age: number): R
  /** すぐに、今の値の姿にする。 */
  protected abstract finish(one: R): void
  /** 消え始めた。endedなら、アプリが終わった。違えば、数を減らしただけ。 */
  protected abstract depart(one: R, ended: boolean): void

  protected everyone(): R[] {
    return [...this.front.values(), ...this.back.values()]
  }

  protected assign(one: R, app: App, members: ProcessStatus[]): void {
    Object.assign(one, { app, members, memory: app.memory, cpu: app.cpu })
  }

  /** いちばん古いプロセスの、動いている長さ(秒)。読めなければ、見えていた長さにする。初めからいたなら、Infinity。 */
  protected ageOf(key: string, members: readonly ProcessStatus[]): number {
    return oldest(members) ?? this.tick - this.seen.get(key)!.since
  }

  private enter(app: App): R {
    const { key, kind } = app
    const members = this.groups.get(key)!
    let [one] = this.dwellersOf(key)
    if (!one) {
      one = this.create(app, members, this.ageOf(key, members))
      const pool = kind === 'shrimp' ? this.back : this.front
      pool.set(key, one)
    }
    this.assign(one, app, members)
    return one
  }

  /** 裏方のほかで、絵に出すアプリ。要注意のものと選んだものは必ず入れ、残りはメモリの多い順にする。 */
  private choose(): Set<string> {
    const must = new Set([this.pinned, ...this.allWorries.map((worry) => worry.app.key)])
    const rank = (app: App): number => (must.has(app.key) ? Infinity : app.memory * (this.front.has(app.key) ? STANDING : 1))
    // 一瞬だけ動くものに場所を譲ると、小さいものが消えて出直す
    const isReady = ({ key }: App): boolean => must.has(key) || this.seen.get(key)!.times >= SEEN_ENOUGH
    const all = [...this.apps.values()].filter((app) => app.kind !== 'shrimp' && isReady(app))
    if (all.length > MAX_SHOWN) all.sort((a, b) => rank(b) - rank(a) || (a.key < b.key ? -1 : 1))
    return new Set(all.slice(0, MAX_SHOWN).map((app) => app.key))
  }

  /**
   * 見えた回数を数える。種類が後から変わって、鍵が変わっても、同じプロセスがいれば引き継ぐ。
   * 値が届かない間があったら、その長さも、印が同じものかも分からないので、引き継がない。
   */
  private look(groups: ReadonlyMap<string, ProcessStatus[]>, quietly: boolean, missed: boolean): void {
    this.tick++
    const before = missed ? new Map<string, Sighting>() : this.seen
    const keys = new Map(missed ? [] : [...this.groups].flatMap(([key, members]) => members.map((p) => [p.id, key] as const)))
    if (this.pinned !== null && !groups.has(this.pinned)) {
      const heir = [...groups].find(([, members]) => members.some((p) => keys.get(p.id) === this.pinned))
      this.pinned = heir?.[0] ?? this.pinned
    }
    this.seen = new Map(
      [...groups].map(([key, members]) => {
        const old = before.get(key) ?? members.flatMap((p) => before.get(keys.get(p.id) ?? '') ?? [])[0]
        const since = old?.since ?? (quietly ? -Infinity : this.tick)
        return [key, { times: quietly ? SEEN_ENOUGH : (old?.times ?? 0) + 1, since }]
      })
    )
  }
}

/** いちばん古いプロセスの、動いている長さ(秒)。どれも読めなければnull。 */
export function oldest(members: readonly ProcessStatus[]): number | null {
  const ages = members.flatMap(({ age }) => age ?? [])
  return ages.length ? Math.max(...ages) : null
}

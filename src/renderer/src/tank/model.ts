import type { ProcessStatus } from '../../../shared/processes'
import { Bubbles } from './bubbles'
import {
  activityOf,
  BUSY_COUNT,
  BUSY_CPU,
  lengthOf,
  lookOf,
  type App,
  type Dweller,
  type Fish,
  type Shrimp
} from './creature'
import { between, type Random } from './dice'
import { appKey, groupProcesses } from './groups'
import { DEPTH, SURFACE, TankSpace } from './space'
import { crawl, DIVE_SPEED, DIVE_TIME, foldInto, lead, moodOf, newGuide, spreadOut, startle, swim, type Tank } from './swim'
import { CpuWatch, findWorries, MAX_WORRIES, MemoryWatch, type Worry } from './worry'

/** 続けてこの回数だけ見えたら、飛び込ませる。すぐに終わるものまで飛び込むと、泡が止まらない。 */
const SEEN_ENOUGH = 2
/** 一度に多く始まったときに、飛び込みをずらす間隔(秒)。 */
const DIVE_GAP = 0.13
const FADE_TIME = 0.9
/** これより長く描いていないか、値が届いていなければ、その間のことは見せずに追い付く(秒)。receiveを呼ぶ側が使う。 */
export const MISSED = 4

interface Seen {
  times: number
  /** 見つけたときのメモリ。 */
  memory: number
  /** もう水槽に出したか。 */
  shown: boolean
}

const sum = (members: readonly ProcessStatus[], pick: (p: ProcessStatus) => number | null): number | null => {
  const known = members.map(pick).filter((value) => value !== null)
  return known.length ? known.reduce((total, value) => total + value, 0) : null
}

/** 動いているプロセスを生き物にして、泳がせる。画面には触れない。 */
export class TankModel {
  readonly fish = new Map<string, Fish>()
  readonly shrimps = new Map<string, Shrimp>()
  /** 消えていく途中のもの。 */
  leaving: Dweller[] = []
  readonly water: Bubbles
  /** 動いているアプリ。 */
  apps = new Map<string, App>()
  /** 動いているプロセスの数。 */
  count = 0
  /** CPUを使い続けているうち、いちばん重いアプリ。 */
  busiest: App | null = null
  /** 要注意のことの、すべてと、そのうち出すもの、当てはまる生き物。どれも急ぐ順。 */
  allWorries: Worry[] = []
  worries: Worry[] = []
  worried: Dweller[] = []
  /** 出しきれないものも含めた、要注意のアプリの鍵と、当てはまる生き物。 */
  readonly carriers = new Map<string, Dweller>()
  time = 0
  private seen = new Map<number, Seen>()
  private readonly memory = new MemoryWatch()
  private readonly cpu = new CpuWatch()

  constructor(
    readonly space: TankSpace,
    private readonly random: Random = Math.random
  ) {
    this.water = new Bubbles(random)
  }

  /**
   * 1秒ごとの値を受け取る。quietlyなら、飛び込みや泡を見せずに、初めからいたことにする。
   * missedは、値が届かない間があったか。描いていなかっただけなら、違う。
   */
  receive(processes: readonly ProcessStatus[], quietly: boolean, missed = quietly): void {
    this.countApps(processes, missed)
    const before = this.seen
    this.seen = new Map(
      processes.map((p) => {
        const old = before.get(p.id)
        const times = quietly ? SEEN_ENOUGH : (old?.times ?? 0) + 1
        return [p.id, { times, memory: old?.memory ?? p.memory, shown: old?.shown ?? false }]
      })
    )
    const ready = processes.filter((p) => p.kind === 'shrimp' || this.seen.get(p.id)!.times >= SEEN_ENOUGH)
    const groups = groupProcesses(ready, (p) => this.seen.get(p.id)!.memory)

    for (const app of this.apps.values()) app.fish = []
    const newcomers: [string, ProcessStatus[], App][] = []
    for (const [key, members] of groups) {
      const app = this.apps.get(appKey(members[0]!))!
      const dweller = this.fish.get(key) ?? this.shrimps.get(key)
      if (!dweller) newcomers.push([key, members, app])
      else {
        this.assign(dweller, app, members)
        if (dweller.type === 'fish') app.fish.push(dweller)
      }
    }
    this.removeMissing(groups, quietly)
    // 群れになるアプリは、先頭を決めてから、周りに置く
    for (const [, , app] of newcomers) {
      const swimmers = app.fish.length + newcomers.filter((n) => n[2] === app).length
      if (app.kind !== 'shrimp' && swimmers > 1) app.guide ??= newGuide(app, this.tank)
    }
    let divers = 0
    for (const [key, members, app] of newcomers) {
      if (app.kind === 'shrimp') {
        this.shrimps.set(key, this.newShrimp(key, app, members, quietly))
        continue
      }
      // まとめ方が変わって分かれただけなら、飛び込ませない
      const isNew = !quietly && members.some((p) => !this.seen.get(p.id)!.shown)
      const fish = this.newFish(key, app, members, quietly)
      if (isNew) this.prepareDive(fish, divers++ * DIVE_GAP)
      this.fish.set(key, fish)
      app.fish.push(fish)
    }
    for (const app of this.apps.values()) if (app.fish.length < 2) app.guide = null
    for (const p of ready) this.seen.get(p.id)!.shown = true
    // 見ていなかった間も続いていたかは分からないので、数え直す
    if (missed) for (const watch of [this.memory, this.cpu]) watch.forget()
    this.fret(processes)
  }

  /** 要注意のものを探し、当てはまる生き物に印を付ける。 */
  private fret(processes: readonly ProcessStatus[]): void {
    const [growing, busy] = [this.memory.update(processes), this.cpu.update(this.apps)]
    this.allWorries = findWorries(processes, (p) => this.apps.get(appKey(p))!, growing, busy, this.allWorries)
    this.worries = this.allWorries.slice(0, MAX_WORRIES)
    const found = new Map<Dweller, Worry>()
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
    for (const d of [...this.fish.values(), ...this.shrimps.values()]) d.worry = found.get(d) ?? null
  }

  step(seconds: number): void {
    this.time += seconds
    const { tank } = this
    for (const app of this.apps.values()) if (app.fish.length) lead(app, tank, seconds)
    spreadOut(this.fish.values(), this.space.fit, seconds)
    for (const fish of this.fish.values()) {
      if (!swim(fish, tank, seconds)) continue
      this.water.splash(fish)
      startle(fish, this.fish.values(), this.shrimps.values(), this.random)
    }
    for (const shrimp of this.shrimps.values()) crawl(shrimp, tank, seconds)
    for (const dweller of this.leaving) {
      dweller.fade -= seconds / FADE_TIME
      dweller.phase += seconds * 5
      dweller.x += Math.cos(dweller.yaw) * 0.4 * seconds
    }
    this.leaving = this.leaving.filter((dweller) => dweller.fade > 0)
    this.water.step(seconds, this.time)
  }

  /** 動きを減らす設定のとき。泳がせずに並べ、大きさと明るさだけを変える。 */
  arrange(): void {
    this.water.clear()
    this.leaving = []
    const { space } = this
    const fish = [...this.fish.values()].sort((a, b) => (a.app.key < b.app.key ? -1 : a.app.key > b.app.key ? 1 : 0))
    const columns = Math.max(4, Math.round(Math.sqrt((fish.length * space.width * 1.1) / space.height)))
    const rows = Math.ceil(fish.length / columns)
    fish.forEach((f, i) => {
      const reach = space.reach(1.5) * 0.94
      const widest = (reach * 1.8) / columns / space.fit
      Object.assign(f, {
        x: ((((i % columns) + 0.5) / columns) * 2 - 1) * reach,
        y: 9 - ((Math.floor(i / columns) + 0.5) / rows) * 7.6,
        z: 1.5,
        yaw: 0,
        pitch: 0,
        turn: 0,
        speed: 0.1,
        phase: 1,
        beat: 0.12,
        fade: 1,
        diving: 0,
        waiting: 0,
        length: Math.min(f.goalLength, widest),
        activity: activityOf(f.cpu),
        ...moodOf(f)
      })
    })
    for (const s of this.shrimps.values()) {
      s.x = foldInto(s.x, space.reach(s.z))
      const { alarm, chill } = moodOf(s)
      Object.assign(s, { y: 0, rise: 0, flick: 0, fade: 1, face: s.side, length: s.goalLength, activity: activityOf(s.cpu), alarm, chill })
    }
  }

  /** この1匹に当てはまる要注意。CPUはアプリごとの合計で決めるので、同じアプリのどの魚にも当てはまる。 */
  worryOf({ app, members }: Dweller): Worry | null {
    const isHere = (w: Worry): boolean => w.process === null || members.some((p) => p.id === w.process)
    return this.allWorries.find((w) => w.app === app && isHere(w)) ?? null
  }

  /** 選んでいた1匹。まとめ方が変わっていたら、同じプロセスを含むもの。もういなければnull。 */
  find(dweller: Dweller): Dweller | null {
    const pool: Map<string, Dweller> = dweller.type === 'fish' ? this.fish : this.shrimps
    if (pool.get(dweller.key) === dweller) return dweller
    const ids = new Set(dweller.members.map((p) => p.id))
    // 種類が後から変わると、アプリの鍵も変わるので、ほかも探す
    const all = [...this.dwellersOf(dweller.app.key), ...this.fish.values(), ...this.shrimps.values()]
    return all.find((d) => d.members.some((p) => ids.has(p.id))) ?? null
  }

  /** アプリの生き物。CPUを多く使っている順。 */
  dwellersOf(key: string): Dweller[] {
    const app = this.apps.get(key)
    if (!app) return []
    const all: Dweller[] = app.kind === 'shrimp' ? [this.shrimps.get(`=${key}`) ?? []].flat() : [...app.fish]
    return all.sort((a, b) => (b.cpu ?? 0) - (a.cpu ?? 0) || b.memory - a.memory)
  }

  private get tank(): Tank {
    const { space, water, random, time } = this
    return { space, water, random, time }
  }

  private countApps(processes: readonly ProcessStatus[], missed: boolean): void {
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
  }

  private assign(dweller: Dweller, app: App, members: ProcessStatus[]): void {
    dweller.app = app
    dweller.members = members
    dweller.memory = sum(members, (p) => p.memory)!
    dweller.cpu = sum(members, (p) => p.cpu)
    dweller.goalLength = lengthOf(app.kind, dweller.memory)
  }

  private removeMissing(groups: ReadonlyMap<string, unknown>, quietly: boolean): void {
    for (const pool of [this.fish, this.shrimps] as Map<string, Dweller>[]) {
      for (const [key, dweller] of pool) {
        if (groups.has(key)) continue
        pool.delete(key)
        if (quietly || (dweller.type === 'fish' && dweller.waiting > 0)) continue
        // ほかの1匹にまとまっただけなら、泡を出さずに消す
        const ended = !dweller.members.some((p) => this.seen.has(p.id))
        if (ended) this.water.burst(dweller, dweller.length * this.space.fit)
        dweller.fade = Math.min(dweller.fade, ended ? 0.45 : 1)
        this.leaving.push(dweller)
      }
    }
  }

  private newFish(key: string, app: App, members: ProcessStatus[], quietly: boolean): Fish {
    const { random, space } = this
    const angle = between(random, 0, Math.PI * 2)
    const wide = random() ** 0.4
    const slot = { x: Math.cos(angle) * wide, y: between(random, -1, 1), z: Math.sin(angle) * wide }
    const { guide, look } = app
    const depth = app.kind === 'big' ? 4 : DEPTH - 1
    const z = guide ? guide.z + slot.z * 1.5 : 0.5 + random() ** 1.25 * depth
    const fish: Fish = {
      ...this.common(key, app),
      type: 'fish',
      x: guide ? guide.x + slot.x * 2 : between(random, -0.94, 0.94) * space.reach(z, 1),
      y: guide ? guide.y + slot.y : 1.4 + look.level * 7.4 + between(random, -0.6, 0.6),
      z: Math.max(0.4, Math.min(DEPTH - 0.4, z)),
      yaw: (random() < 0.5 ? 0 : Math.PI) + between(random, -0.3, 0.3),
      speed: 0.2,
      resting: random() < 0.6,
      mood: between(random, 1, 14),
      fade: quietly ? 1 : 0,
      beat: 0.15,
      puff: 0,
      push: { x: 0, y: 0, z: 0 },
      slot,
      diving: 0,
      waiting: 0
    }
    this.assign(fish, app, members)
    fish.length = fish.goalLength
    return fish
  }

  private prepareDive(fish: Fish, waiting: number): void {
    const { random, space } = this
    fish.z = between(random, 1.5, fish.app.kind === 'big' ? 4.5 : 7.5)
    fish.x = between(random, -0.72, 0.72) * space.reach(fish.z)
    Object.assign(fish, { y: SURFACE + 1.1, speed: DIVE_SPEED, pitch: -1.2, diving: DIVE_TIME, fade: 1, waiting })
  }

  private newShrimp(key: string, app: App, members: ProcessStatus[], quietly: boolean): Shrimp {
    const { random, space } = this
    const z = 0.2 + random() ** 0.8 * (DEPTH - 0.4)
    const side = random() < 0.5 ? 1 : -1
    const shrimp: Shrimp = {
      ...this.common(key, app),
      type: 'shrimp',
      x: between(random, -0.97, 0.97) * space.reach(z),
      y: 0,
      z,
      yaw: side > 0 ? 0 : Math.PI,
      speed: 0,
      resting: false,
      mood: between(random, 0, 20),
      fade: quietly ? 1 : 0,
      side,
      face: side,
      rise: 0,
      walking: false,
      flick: 0
    }
    this.assign(shrimp, app, members)
    shrimp.length = shrimp.goalLength
    return shrimp
  }

  private common(key: string, app: App) {
    return {
      ...{ key, app, members: [], memory: 0, cpu: null, activity: 0, length: 0, goalLength: 0 },
      ...{ pitch: 0, turn: 0, goal: null, worry: null, alarm: 0, chill: 0 },
      phase: between(this.random, 0, Math.PI * 2),
      own: this.random()
    }
  }
}

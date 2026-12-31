import { APP_NAME } from '../../../shared/app'
import type { ProcessStatus } from '../../../shared/processes'
import { clamp, type Rgb } from '../color'
import { Census, sum, UNKNOWN_PC, type PcContext } from '../tank/census'
import { activityOf, type App } from '../tank/creature'
import { approach, between, type Random } from '../tank/dice'
import type { Worry } from '../tank/worry'
import { CalmWatch } from './calm'
import { growthOf, heightOf, mushroomSpot, ownOf, treeSpot, type Mushroom, type Plant, type Tree } from './plants'
import { shapeOf } from './shape'
import type { ForestSpace } from './space'
import { Stag } from './stag'
import { forestDepth } from './surroundings'

/** 続けてこの回数だけ見えたら、芽を出す。すぐに終わるものまで芽を出すと、落ち着かない。 */
const SEEN_ENOUGH = 2
/** 立てる木の数の上限。 */
export const MAX_TREES = 100
/** もう立っている木は、これだけメモリが多いことにして選ぶ。入れ替わりをくり返さないようにする。 */
const STANDING = 1.5
/** 芽の高さ(メートル)。 */
const BUD = 0.12
/** これより前に始まったものは、芽からではなく、育った高さで現れる(秒)。 */
const NEW = 60
/** 消えるまでの時間(秒)。 */
const FADE_TIME = 2.2
/** これだけメモリが増えたら、ツタがいちばん上に届く(バイト)。 */
const FULL = 900 * 2 ** 20
/** 舞っている光の粒の数の上限。一度に多く終わっても、重くならないようにする。 */
const MAX_MOTES = 500
/** キノコの胞子と、固まった木の、枯れ葉の色。 */
const SPORE: Rgb = [150, 210, 205]
const WITHERED: Rgb = [150, 168, 172]
/** 自分のCPUは、PCが静かかを決めるときに数えない。森を映すのに使う。 */
const OWN = new Set([APP_NAME, `${APP_NAME}.Sensors`].map((name) => name.toLowerCase()))

/** 木が終わったときに散る、光の粒。 */
export interface Mote {
  x: number
  y: number
  d: number
  /** 左右と上下の速さ。 */
  drift: number
  climb: number
  /** 舞い始めてからの時間。負なら、まだ舞い始めていない。 */
  age: number
  life: number
  phase: number
  color: Rgb
}

/** アプリの見え方。 */
interface Sighting {
  /** 続けて見えた回数。 */
  times: number
  /** 初めて見えたときのtick。森を開いたときや、隠れていた間に見つけたなら、いつからか分からないので-Infinity。 */
  since: number
}

/** 動いているアプリを木とキノコにして、鹿を遊ばせる。画面には触れない。 */
export class ForestModel extends Census<Plant> {
  readonly trees = new Map<string, Tree>()
  readonly mushrooms = new Map<string, Mushroom>()
  /** 消えていく途中のもの。 */
  leaving: Plant[] = []
  motes: Mote[] = []
  readonly stag: Stag
  readonly calm = new CalmWatch()
  /** 森の深さ(0〜1)。 */
  depth = forestDepth(null)
  time = 0
  /** 値が届いた回数。1秒に1回届くので、長さを読めないときの時計に使う。 */
  private tick = 0
  /** アプリの見え方と、最後に届いたプロセス。 */
  private seen = new Map<string, Sighting>()
  private groups: ReadonlyMap<string, ProcessStatus[]> = new Map()

  constructor(
    readonly space: ForestSpace,
    private readonly random: Random = Math.random
  ) {
    super()
    this.stag = new Stag(space, random)
  }

  receive(processes: readonly ProcessStatus[], quietly: boolean, missed = quietly, pc: PcContext = UNKNOWN_PC): void {
    const groups = this.tally(processes, missed)
    this.depth = forestDepth(pc.signedIn)
    this.look(groups, quietly, missed)
    this.groups = groups

    const chosen = this.chooseTrees()
    const running = new Set(processes.map((p) => p.id))
    for (const pool of [this.trees, this.mushrooms] as Map<string, Plant>[]) {
      for (const [key, plant] of pool) {
        const app = this.apps.get(key)
        if (app && (plant.type === 'mushroom' || chosen.has(key))) continue
        pool.delete(key)
        if (!quietly) this.remove(plant, !plant.members.some((p) => running.has(p.id)))
      }
    }
    const ready = [...this.apps.values()].filter((app) => this.seen.get(app.key)!.times >= SEEN_ENOUGH)
    // 大きい木から場所を決める
    for (const app of ready.sort((a, b) => b.memory - a.memory)) {
      if (app.kind !== 'shrimp' && !chosen.has(app.key)) continue
      const members = groups.get(app.key)!
      const plant = this.dwellersOf(app.key)[0] ?? this.plant(app, members)
      this.assign(plant, app, members)
    }
    this.mark()
    if (quietly) {
      this.leaving = []
      this.motes = []
      for (const plant of this.everyone()) this.finish(plant)
    }

    if (missed) this.calm.forget()
    this.calm.update(this.loadOf(processes, pc.cores), this.allWorries.length > 0)
    if (quietly) this.stag.settle(this.calm.isCalm)
  }

  step(seconds: number): void {
    this.time += seconds
    for (const plant of this.everyone()) this.tend(plant, seconds)
    for (const plant of this.leaving) {
      plant.fade -= seconds / FADE_TIME
      plant.activity = Math.max(0, plant.activity - seconds)
    }
    this.leaving = this.leaving.filter((plant) => plant.fade > 0)
    for (const mote of this.motes) {
      mote.age += seconds
      if (mote.age < 0) continue
      mote.drift = approach(mote.drift, 0.25 + 0.5 * Math.sin(this.time * 0.9 + mote.phase), 1.4, seconds)
      mote.x += mote.drift * seconds
      mote.y = Math.max(0.02, mote.y + mote.climb * seconds)
    }
    this.motes = this.motes.filter((mote) => mote.age < mote.life)
    this.stag.step(seconds, this.calm.isCalm, this.trees.values())
  }

  arrange(): void {
    this.leaving = []
    this.motes = []
    for (const plant of this.everyone()) this.finish(plant)
    this.stag.pose(this.calm.isCalm)
  }

  dwellersOf(key: string): Plant[] {
    return [this.trees.get(key) ?? this.mushrooms.get(key) ?? []].flat()
  }

  /** 一覧で選ばれたアプリの木。多すぎて立てていなければ、その場で立てる。 */
  summon(key: string): Plant | null {
    const [standing] = this.dwellersOf(key)
    const [app, members] = [this.apps.get(key), this.groups.get(key)]
    if (standing || !app || !members) return standing ?? null
    const plant = this.plant(app, members)
    this.assign(plant, app, members)
    return plant
  }

  protected everyone(): Plant[] {
    return [...this.trees.values(), ...this.mushrooms.values()]
  }

  /** 木にするアプリ。要注意のものと選んだものは必ず入れ、残りはメモリの多い順にする。 */
  private chooseTrees(): Set<string> {
    const must = new Set([this.pinned, ...this.allWorries.map((worry) => worry.app.key)])
    const rank = (app: App): number => (must.has(app.key) ? Infinity : app.memory * (this.trees.has(app.key) ? STANDING : 1))
    // 一瞬だけ動くものに場所を譲ると、小さい木が消えて出直す
    const isReady = ({ key }: App): boolean => must.has(key) || this.seen.get(key)!.times >= SEEN_ENOUGH
    const all = [...this.apps.values()].filter((app) => app.kind !== 'shrimp' && isReady(app))
    if (all.length > MAX_TREES) all.sort((a, b) => rank(b) - rank(a) || (a.key < b.key ? -1 : 1))
    return new Set(all.slice(0, MAX_TREES).map((app) => app.key))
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

  /** いちばん古いプロセスの、動いている長さ(秒)。読めなければ、見えていた長さにする。初めからいたなら、育ちきったことにする。 */
  private ageOf(key: string, members: readonly ProcessStatus[]): number {
    const ages = members.flatMap(({ age }) => age ?? [])
    return ages.length ? Math.max(...ages) : this.tick - this.seen.get(key)!.since
  }

  private plant(app: App, members: ProcessStatus[]): Plant {
    const { key, name, kind } = app
    const age = this.ageOf(key, members)
    const common = {
      ...{ key, app, members, memory: 0, cpu: null, worry: null, activity: 0, alarm: 0 },
      own: ownOf(name.toLowerCase())
    }
    if (kind === 'shrimp') {
      const spot = mushroomSpot(name.toLowerCase(), [...this.mushrooms.values()])
      const mushroom: Mushroom = { ...common, ...spot, type: 'mushroom', height: heightOf(kind, app.memory), fade: 0 }
      this.mushrooms.set(key, mushroom)
      return mushroom
    }
    const isNew = age < NEW
    const spot = treeSpot(name.toLowerCase(), kind, heightOf(kind, app.memory), isNew, [...this.trees.values()])
    const tree: Tree = { ...common, ...spot, type: 'tree', age, height: BUD, fade: 0, chill: 0, ivy: 0, gale: 0, shed: false }
    if (!isNew) tree.height = goalOf(tree, app.memory) // 前から動いていたものは、その高さで現れる
    this.trees.set(key, tree)
    return tree
  }

  private assign(plant: Plant, app: App, members: ProcessStatus[]): void {
    Object.assign(plant, { app, members, memory: app.memory, cpu: app.cpu })
    // いちばん古いプロセスが先に終わっても、木は縮まない
    if (plant.type === 'tree') plant.age = Math.max(plant.age, this.ageOf(app.key, members))
  }

  /** 少しずつ、今の値の姿に近づける。 */
  private tend(plant: Plant, seconds: number): void {
    const mood = moodOf(plant)
    plant.fade = Math.min(1, plant.fade + seconds / 1.2)
    plant.activity = approach(plant.activity, activityOf(plant.cpu), 1.4, seconds)
    plant.alarm = approach(plant.alarm, mood.alarm, 1.6, seconds)
    if (plant.type === 'mushroom') {
      plant.height = approach(plant.height, goalOf(plant, plant.memory), 1, seconds)
      return
    }
    plant.age += seconds
    plant.height = approach(plant.height, goalOf(plant, plant.memory), plant.age < 600 ? 1.3 : 0.5, seconds)
    if (mood.chill && !plant.shed) this.shed(plant)
    plant.shed = mood.chill > 0 || (plant.shed && plant.chill > 0.05)
    plant.chill = approach(plant.chill, mood.chill, 1.3, seconds)
    plant.ivy = approach(plant.ivy, mood.ivy, 0.8, seconds)
    plant.gale = approach(plant.gale, mood.gale, 1.6, seconds)
  }

  /** すぐに、今の値の姿にする。 */
  private finish(plant: Plant): void {
    const { alarm, ...mood } = moodOf(plant)
    Object.assign(plant, { fade: 1, activity: activityOf(plant.cpu), alarm, height: goalOf(plant, plant.memory) })
    if (plant.type === 'tree') Object.assign(plant, mood, { shed: mood.chill > 0 }) // 葉は、もう落ちた後
  }

  /** 終わったものは、葉を光の粒にして散らす。数を減らしただけなら、薄くして消す。 */
  private remove(plant: Plant, ended: boolean): void {
    plant.worry = null
    this.leaving.push(plant)
    if (!ended) return
    if (plant.type === 'mushroom') this.release(plant, 5, SPORE, [0.15, 0.75])
    else this.release(plant, 34 + plant.height * 13, plant.app.look.color, [0.15, 0.75])
  }

  /** 固まった木の葉が、下へ落ちる。 */
  private shed(tree: Tree): void {
    this.release(tree, 12 + tree.height * 5, WITHERED, [-1.1, -0.5])
  }

  /** 葉のある場所から、光の粒を放つ。speedsは、上る速さの幅。 */
  private release({ app, u, d, height, type }: Plant, count: number, color: Rgb, speeds: readonly [number, number]): void {
    const { random } = this
    const room = Math.min(Math.round(count), MAX_MOTES - this.motes.length)
    if (room <= 0) return
    const leaves = type === 'tree' ? shapeOf(app.name.toLowerCase(), app.kind, app.count, 0.8).leaves : []
    for (let i = 0; i < room; i++) {
      const { x, y } = leaves[Math.floor(random() * leaves.length)] ?? { x: 0, y: 0.8 }
      this.motes.push({
        ...{ x: u * this.space.half(d) + x * height, y: y * height, d, color },
        ...{ drift: between(random, -0.3, 0.5), climb: between(random, ...speeds) },
        ...{ age: -between(random, 0, 0.7), life: between(random, 1.6, 3.8), phase: between(random, 0, Math.PI * 2) }
      })
    }
  }

  /** PC全体に対する、CPUの割合(%)。まだ1つも測れなければnull。 */
  private loadOf(processes: readonly ProcessStatus[], cores: number): number | null {
    const used = sum(processes, (p) => (OWN.has(p.name.toLowerCase()) ? null : p.cpu))
    return used === null ? null : used / cores
  }
}

function goalOf(plant: Plant, memory: number): number {
  const full = heightOf(plant.app.kind, memory)
  return plant.type === 'tree' ? Math.max(BUD, full * growthOf(plant.age)) : full
}

/** 要注意の姿の、行き着く先。 */
const moodOf = ({ worry }: { worry: Worry | null }): Pick<Tree, 'alarm' | 'chill' | 'ivy' | 'gale'> => ({
  alarm: worry ? 1 : 0,
  chill: worry?.kind === 'hung' ? 1 : 0,
  ivy: worry?.kind === 'memory' ? clamp(worry.grown / FULL) : 0,
  gale: worry?.kind === 'cpu' ? 1 : 0
})

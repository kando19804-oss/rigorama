import { APP_NAME } from '../../../shared/app'
import type { ProcessStatus } from '../../../shared/processes'
import { clamp, type Rgb } from '../color'
import { sum, UNKNOWN_PC, type PcContext } from '../tank/census'
import { activityOf, type App } from '../tank/creature'
import { approach, between, type Random } from '../tank/dice'
import { Roster } from '../tank/roster'
import type { Worry } from '../tank/worry'
import { CalmWatch } from './calm'
import { growthOf, heightOf, mushroomSpot, ownOf, treeSpot, type Mushroom, type Plant, type Tree } from './plants'
import { shapeOf } from './shape'
import type { ForestSpace } from './space'
import { Stag } from './stag'
import { forestDepth } from './surroundings'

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

/** 動いているアプリを木とキノコにして、鹿を遊ばせる。画面には触れない。 */
export class ForestModel extends Roster<Plant> {
  readonly trees = this.front as Map<string, Tree>
  readonly mushrooms = this.back as Map<string, Mushroom>
  motes: Mote[] = []
  readonly stag: Stag
  readonly calm = new CalmWatch()
  /** 森の深さ(0〜1)。 */
  depth = forestDepth(null)
  time = 0

  constructor(
    readonly space: ForestSpace,
    private readonly random: Random = Math.random
  ) {
    super()
    this.stag = new Stag(space, random)
  }

  override receive(processes: readonly ProcessStatus[], quietly: boolean, missed = quietly, pc: PcContext = UNKNOWN_PC): void {
    super.receive(processes, quietly, missed, pc)
    this.depth = forestDepth(pc.signedIn)
    if (quietly) this.motes = []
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

  protected create(app: App, members: ProcessStatus[], age: number): Plant {
    const { key, name, kind } = app
    const common = {
      ...{ key, app, members, memory: 0, cpu: null, worry: null, activity: 0, alarm: 0 },
      own: ownOf(name.toLowerCase())
    }
    if (kind === 'shrimp') {
      const spot = mushroomSpot(name.toLowerCase(), [...this.mushrooms.values()])
      return { ...common, ...spot, type: 'mushroom', height: heightOf(kind, app.memory), fade: 0 }
    }
    const isNew = age < NEW
    const spot = treeSpot(name.toLowerCase(), kind, heightOf(kind, app.memory), isNew, [...this.trees.values()])
    const tree: Tree = { ...common, ...spot, type: 'tree', age, height: BUD, fade: 0, chill: 0, ivy: 0, gale: 0, shed: false }
    if (!isNew) tree.height = goalOf(tree, app.memory) // 前から動いていたものは、その高さで現れる
    return tree
  }

  protected override assign(plant: Plant, app: App, members: ProcessStatus[]): void {
    super.assign(plant, app, members)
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

  protected finish(plant: Plant): void {
    const { alarm, ...mood } = moodOf(plant)
    Object.assign(plant, { fade: 1, activity: activityOf(plant.cpu), alarm, height: goalOf(plant, plant.memory) })
    if (plant.type === 'tree') Object.assign(plant, mood, { shed: mood.chill > 0 }) // 葉は、もう落ちた後
  }

  /** 終わったものは、葉を光の粒にして散らす。数を減らしただけなら、薄くして消す。 */
  protected depart(plant: Plant, ended: boolean): void {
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

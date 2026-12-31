import type { ProcessStatus } from '../../../shared/processes'
import { clamp, type Rgb } from '../color'
import { UNKNOWN_PC, type PcContext, type Resident } from '../tank/census'
import { activityOf, type App } from '../tank/creature'
import { approach, between, hash, seeded, type Random } from '../tank/dice'
import { oldest, Roster } from '../tank/roster'
import type { Worry } from '../tank/worry'
import { AuroraWatch } from './aurora'
import { spotFor, type Taken } from './layout'
import { frameOf, MAX_DOTS, shapeOf, type Dot, type Frame } from './shape'
import type { SkySpace } from './space'

/** これよりメモリの多いアプリは、軌跡をくっきり描くことがあるので、輪が重ならないように置く(バイト)。 */
export const HEAVY = 100 * 2 ** 20
/** これだけメモリが増えたら、赤い星がいちばん大きくなる(バイト)。 */
const FULL = 900 * 2 ** 20
/** 消えるまでの時間(秒)。 */
const FADE_TIME = 1.1
/** 窓の大きさが変わってから、星座を並べ直すまでの時間(秒)。変えている途中では、伸び縮みだけにする。 */
const SETTLE = 0.4
/** だれのものでもない流れ星の間隔(秒)と、流れ星の速さ(拡大率が1のときの、1秒のピクセル)。 */
const WILD_METEOR = 14
const METEOR_SPEED = 520
/** 裏方の星を散らす、天の川の幅。 */
const BAND_WIDTH = 46

interface Shining extends Resident {
  /** 大きさ(0〜1)と、CPUの使い方(0〜1)。急には変えない。 */
  bulk: number
  activity: number
  fade: number
  /** 灯ったばかりの、強い光(0〜1)。 */
  flash: number
  /** オレンジの光の強さと、要注意の姿の度合い(0〜1)。急には変えない。 */
  alarm: number
  chill: number
  swell: number
  spin: number
  /** 1つごとの癖(0〜1)。 */
  own: number
}

/** アプリ1種類を表す星座。1つだけの星と、ブラウザーの星団と、ゲームの明るい星も含む。 */
export interface Figure extends Shining {
  type: 'figure'
  dots: readonly Dot[]
  /** 星ごとの明るさ(0〜1)。プロセスの数が変わると、少しずつ灯り、消える。 */
  lit: number[]
  /** 場所を決めたときの、星座の真ん中と広さと、星の数。 */
  frame: Frame
  placedFor: number
  heavy: boolean
  /** 真ん中の位置。置ける範囲の中の割合で持つ。homeへ、少しずつ近づく。 */
  u: number
  v: number
  home: { u: number; v: number }
}

/** 裏方のアプリを表す、天の川の中の小さな星。 */
export interface Speck extends Shining {
  type: 'speck'
  /** 天の川に沿った場所。見えている範囲の中の割合と、真ん中の線からのずれ。 */
  along: number
  across: number
}

export type Light = Figure | Speck

export interface Meteor {
  /** 落ち始めの位置(置ける範囲の中の割合)。 */
  u: number
  v: number
  angle: number
  age: number
  life: number
  /** 明るさと、尾の長さ。 */
  power: number
  color: Rgb
}

/** 星座の、初めの星の番号。軌跡の線は、この星が引く。 */
export const HEAD = 0

/** 動いているアプリを星座にする。画面には触れない。 */
export class SkyModel extends Roster<Light> {
  readonly figures = this.front as Map<string, Figure>
  readonly specks = this.back as Map<string, Speck>
  readonly aurora = new AuroraWatch()
  /** オーロラの濃さ(0〜1)。ゆっくり変える。 */
  glow = 0
  meteors: Meteor[] = []
  /** サインインしてからの長さ(秒)。分からなければnull。 */
  signedIn: number | null = null
  time = 0
  /** 並べた回数。軌跡の線を、引き直すのに使う。 */
  laidOut = 0
  /** 並べたときの、窓の大きさの番号。 */
  private seenVersion: number
  private unsettled = 0

  constructor(
    readonly space: SkySpace,
    private readonly random: Random = Math.random
  ) {
    super()
    this.seenVersion = space.version
  }

  override receive(processes: readonly ProcessStatus[], quietly: boolean, missed = quietly, pc: PcContext = UNKNOWN_PC): void {
    const wasEmpty = !this.figures.size
    super.receive(processes, quietly, missed, pc)
    this.signedIn = pc.signedIn
    if (wasEmpty && this.figures.size > 1) this.layOut(true) // 大きいものから置き直す
    for (const figure of this.figures.values()) this.keepInside(figure, quietly)
    if (missed) this.aurora.forget()
    this.aurora.update(pc.gpu)
    if (!quietly) return
    this.meteors = []
    this.glow = this.aurora.isOut ? 1 : 0
  }

  step(seconds: number): void {
    this.time += seconds
    this.watchSize(seconds)
    for (const one of this.everyone()) this.tend(one, seconds)
    for (const one of this.leaving) one.fade -= seconds / FADE_TIME
    this.leaving = this.leaving.filter((one) => one.fade > 0)
    this.glow = approach(this.glow, this.aurora.isOut ? 1 : 0, 0.55, seconds)
    for (const meteor of this.meteors) meteor.age += seconds
    this.meteors = this.meteors.filter((meteor) => meteor.age < meteor.life)
    if (this.random() < seconds / WILD_METEOR) {
      this.fall(between(this.random, 0.15, 0.85), between(this.random, 0, 0.4), [200, 230, 255], 0.55)
    }
  }

  arrange(): void {
    this.leaving = []
    this.meteors = []
    this.glow = this.aurora.isOut ? 1 : 0
    if (this.seenVersion !== this.space.version) this.layOut(true)
    for (const one of this.everyone()) this.finish(one)
  }

  /** 星座の中の、星の位置(ピクセル)。 */
  dotAt(figure: Figure, index: number, { u, v }: { u: number; v: number } = figure): [x: number, y: number] {
    const [x, y] = this.space.toScreen(u, v)
    const { dots, frame } = figure
    const { scale } = this.space
    return [x + (dots[index]!.x - frame.x) * scale, y + (dots[index]!.y - frame.y) * scale]
  }

  protected create(app: App, members: ProcessStatus[]): Light {
    const { key, name, kind } = app
    const plain = name.toLowerCase()
    const own = (hash(plain) % 1000) / 1000
    const common = {
      ...{ key, app, members, memory: 0, cpu: null, worry: null, own },
      ...{ bulk: bulkOf(app), activity: 0, fade: 0, flash: 1, alarm: 0, chill: 0, swell: 0, spin: 0 }
    }
    if (kind === 'shrimp') {
      const random = seeded(hash(`${plain}川`))
      const across = (random() + random() - 1) * BAND_WIDTH
      return { ...common, type: 'speck', along: random(), across, flash: 0 }
    }
    const dots = shapeOf(plain, kind)
    const figure: Figure = {
      ...{ ...common, type: 'figure', dots, frame: frameOf(dots, app.count), placedFor: app.count, heavy: isHeavy(app) },
      ...{ lit: dots.map((_, i) => (i < app.count ? 1 : 0)), u: 0, v: 0, home: { u: 0, v: 0 } }
    }
    this.settle(figure, [...this.figures.values()].map((other) => this.taken(other)), true)
    return figure
  }

  protected finish(one: Light): void {
    const mood = moodOf(one)
    Object.assign(one, mood, { bulk: bulkOf(one.app), activity: activityOf(one.cpu), fade: 1, flash: 0 })
    if (one.type === 'speck') return
    one.lit = one.dots.map((_, i) => (i < one.app.count ? 1 : 0))
    Object.assign(one, one.home)
  }

  /** 終わったアプリは、流れ星になって落ちる。 */
  protected depart(one: Light, ended: boolean): void {
    if (!ended || one.type === 'speck') return
    const [x, y] = this.dotAt(one, HEAD)
    this.fall(...this.space.toShare(x, y), one.app.look.color, 1.15)
  }

  private fall(u: number, v: number, color: Rgb, power: number): void {
    const slant = between(this.random, 0.35, 0.8)
    const angle = u > 0.5 ? Math.PI - slant : slant // 真ん中へ向かって落とす
    this.meteors.push({ u, v, angle, age: 0, life: power < 1 ? 0.7 : 1.25, power, color })
  }

  /** 窓の大きさが変わり終わったら、星座が重ならないように並べ直す。 */
  private watchSize(seconds: number): void {
    if (this.seenVersion === this.space.version) {
      if (this.unsettled > 0 && (this.unsettled -= seconds) <= 0) this.layOut(false)
      return
    }
    this.seenVersion = this.space.version
    this.unsettled = SETTLE
    this.laidOut++
  }

  /** 大きなものから順に、場所を決め直す。nowなら、すぐに移す。 */
  private layOut(now: boolean): void {
    this.seenVersion = this.space.version
    this.unsettled = 0
    this.laidOut++
    const taken: Taken[] = []
    for (const figure of this.figures.values()) this.refit(figure)
    const rank = ({ app, frame }: Figure): number => (app.kind === 'big' ? Infinity : frame.reach)
    const all = [...this.figures.values()].sort((a, b) => (rank(a) === rank(b) ? (a.key < b.key ? -1 : 1) : rank(b) - rank(a)))
    for (const figure of all) {
      this.settle(figure, taken, now)
      taken.push(this.taken(figure))
    }
  }

  /** プロセスが増えて、星座が一覧や山に重なったら、はみ出した分だけ動かす。 */
  private keepInside(figure: Figure, now: boolean): void {
    const { app, dots } = figure
    // 1つ2つの増減のたびに、名前の位置を変えない
    if (app.count <= figure.placedFor && app.count > figure.placedFor * 0.6) return
    this.refit(figure)
    const spots = dots.slice(0, app.count).map((_, i) => this.dotAt(figure, i, figure.home))
    const { left, right, top, bottom } = this.space.clear
    const over = (values: number[], from: number, to: number): number => {
      const [low, high] = [Math.min(...values), Math.max(...values)]
      return low < from ? from - low : Math.min(0, to - high)
    }
    const [x, y] = this.space.toScreen(figure.home.u, figure.home.v)
    const [dx, dy] = [over(spots.map((spot) => spot[0]), left, right), over(spots.map((spot) => spot[1]), top, bottom)]
    if (!dx && !dy) return
    const [u, v] = this.space.toShare(x + dx, y + dy)
    figure.home = { u, v }
    if (now) Object.assign(figure, figure.home)
  }

  /** 今の星の数に、真ん中を合わせ直す。見えている場所は変えない。 */
  private refit(figure: Figure): void {
    const { scale } = this.space
    const { frame: old, home, app, dots } = figure
    const frame = frameOf(dots, app.count)
    const moved = (from: { u: number; v: number }): { u: number; v: number } => {
      const [x, y] = this.space.toScreen(from.u, from.v)
      const [u, v] = this.space.toShare(x + (frame.x - old.x) * scale, y + (frame.y - old.y) * scale)
      return { u, v }
    }
    Object.assign(figure, { frame, ...moved(figure), home: moved(home), placedFor: app.count })
  }

  private settle(figure: Figure, taken: readonly Taken[], now: boolean): void {
    const { x, y } = spotFor(this.placing(figure), taken, this.space)
    const [u, v] = this.space.toShare(x, y)
    figure.home = { u, v }
    if (now) Object.assign(figure, figure.home)
  }

  private placing({ app, dots, frame, heavy }: Figure): Omit<Taken, 'x' | 'y'> {
    const { scale } = this.space
    const head = { x: (dots[HEAD]!.x - frame.x) * scale, y: (dots[HEAD]!.y - frame.y) * scale }
    return { name: app.name.toLowerCase(), kind: app.kind, reach: frame.reach * scale, head, heavy }
  }

  private taken(figure: Figure): Taken {
    const [x, y] = this.space.toScreen(figure.home.u, figure.home.v)
    return { ...this.placing(figure), x, y }
  }

  /** 少しずつ、今の値の姿に近づける。 */
  private tend(one: Light, seconds: number): void {
    const mood = moodOf(one)
    const ease = (key: 'bulk' | 'activity' | 'alarm' | 'chill' | 'swell' | 'spin' | 'flash', goal: number, rate: number): void => {
      one[key] = approach(one[key], goal, rate, seconds)
    }
    one.fade = Math.min(1, one.fade + seconds / 0.8)
    ease('bulk', bulkOf(one.app), 1)
    ease('activity', activityOf(one.cpu), 1.4)
    ease('flash', 0, 1.5)
    ease('alarm', mood.alarm, 1.8)
    ease('chill', mood.chill, 1.4)
    ease('swell', mood.swell, 0.8)
    ease('spin', mood.spin, 1.6)
    if (one.type === 'speck') return
    one.u = approach(one.u, one.home.u, 4, seconds)
    one.v = approach(one.v, one.home.v, 4, seconds)
    for (let i = 0; i < MAX_DOTS; i++) one.lit[i] = approach(one.lit[i]!, i < one.app.count ? 1 : 0, 2.5, seconds)
  }
}

export const isHeavy = ({ memory, kind }: App): boolean => memory > HEAVY || kind === 'big'

/** 星の大きさ(0〜1)。1つあたりのメモリの差を、対数で縮める。 */
export const bulkOf = ({ memory, count }: App): number => clamp(Math.log2(1 + memory / count / (30 * 2 ** 20)) / 5.4, 0.1, 1)

/** 動いている長さ(秒)。どのプロセスも読めなければnull。 */
export const ageOfFigure = ({ members }: Figure): number | null => oldest(members)

const moodOf = ({ worry }: { worry: Worry | null }): Pick<Shining, 'alarm' | 'chill' | 'swell' | 'spin'> => ({
  alarm: worry ? 1 : 0,
  chill: worry?.kind === 'hung' ? 1 : 0,
  swell: worry?.kind === 'memory' ? clamp(0.25 + (0.75 * worry.grown) / FULL) : 0,
  spin: worry?.kind === 'cpu' ? 1 : 0
})

/** 流れ星の、今の位置(ピクセル)。 */
export function meteorAt({ u, v, angle, age }: Meteor, space: SkySpace): [x: number, y: number] {
  const [x, y] = space.toScreen(u, v)
  const gone = METEOR_SPEED * age * space.scale
  return [x + Math.cos(angle) * gone, y + Math.sin(angle) * gone]
}

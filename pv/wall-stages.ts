/** 5本目のPVの、森と星空の壁紙。アプリの絵をそのまま動かし、出番と場所だけを決める。写すのは架空のデータだけ。 */
import { clamp } from '../src/renderer/src/color'
import { ForestModel } from '../src/renderer/src/forest/model'
import { ForestSpace } from '../src/renderer/src/forest/space'
import { SHOULDER } from '../src/renderer/src/forest/stag'
import { ForestView } from '../src/renderer/src/forest/view'
import { SkyModel, type Figure } from '../src/renderer/src/sky/model'
import { SkyReplay } from '../src/renderer/src/sky/replay'
import { SkySpace } from '../src/renderer/src/sky/space'
import { SkyView } from '../src/renderer/src/sky/view'
import type { PcContext } from '../src/renderer/src/tank/census'
import { TankNames } from '../src/renderer/src/tank/names'
import { SampleProcesses, type TankScene } from '../src/renderer/src/tank/sample'
import type { ProcessStatus } from '../src/shared/processes'
import { FPS } from './wall-timeline'
import { HEIGHT, SCENE, WIDTH, type G } from './parts'
import { dice } from './tank'

type Point = readonly [number, number]

/** 画面に出す時刻。月の場所と、軌跡の時計を、いつ作っても同じにする。 */
const NOW = [2026, 11, 31, 21, 30] as const

/** アプリの絵が見る時計を止める。作った時刻や、描く速さで、絵が変わらないようにする。 */
export function stopClock(): void {
  globalThis.Date = new Proxy(Date, {
    construct: (target, args: number[]) => (args.length ? Reflect.construct(target, args) : new target(...NOW))
  })
}

/** 何コマかに分けて描くものを、1コマで描ききらせる。 */
export function unhurried(draw: () => void): void {
  const { now } = performance
  performance.now = () => 0
  try {
    draw()
  } finally {
    performance.now = now
  }
}

/** 1秒ごとに届く値を、見本から作る。 */
class Feed {
  /** まだ開いていないアプリ。 */
  readonly closed = new Set<string>()
  private readonly sample: SampleProcesses
  private clock = 0

  constructor(
    random: () => number,
    private readonly receive: (processes: readonly ProcessStatus[], pc: PcContext, quietly: boolean) => void
  ) {
    this.sample = new SampleProcesses(random)
  }

  play(scene: TankScene): void {
    this.sample.setScene(scene)
  }

  next(quietly: boolean): void {
    const { processes, cores, signedIn, gpu } = this.sample.next()
    this.receive(processes!.filter((p) => !this.closed.has(p.name)), { cores, signedIn, gpu }, quietly)
  }

  step(): void {
    this.clock += 1 / FPS
    if (this.clock < 1) return
    this.clock -= 1
    this.next(false)
  }
}

/** 鹿の、歩き始めと、立ち止まる場所(メートル)。 */
export interface Walk {
  from: { x: number; d: number }
  to: { x: number; d: number }
}

export class ForestStage {
  readonly size: Point = [WIDTH, HEIGHT]
  readonly space = new ForestSpace()
  readonly model: ForestModel
  private readonly canvas = document.createElement('canvas')
  private readonly view: ForestView
  private readonly feed: Feed
  private hasDeer = false

  constructor(seed: number, ratio: number) {
    const random = dice(seed)
    this.view = new ForestView(this.canvas, this.space, new TankNames(), true)
    this.view.resize(...this.size, ratio)
    this.model = new ForestModel(this.space, random)
    this.feed = new Feed(random, (processes, pc, quietly) => {
      this.model.receive(processes, quietly, quietly, pc)
      this.model.calm.isCalm = this.hasDeer
      if (!this.hasDeer) this.model.stag.settle(false)
    })
    this.feed.next(true)
    for (let i = 0; i < 3 * FPS; i++) this.step()
  }

  step(): void {
    this.model.step(1 / FPS)
    const { stag } = this.model
    // 着いたら、すぐに顔を上げて、こちらを見る
    if (this.hasDeer && stag.doing === 'graze') stag['act'] = { is: 'look', left: 9, glanced: false }
    this.feed.step()
  }

  /** 鹿を歩かせる。 */
  walk({ from, to }: Walk): void {
    const { stag, calm } = this.model
    this.hasDeer = calm.isCalm = true
    stag['place'](from.x, from.d, Math.atan2(to.d - from.d, to.x - from.x))
    stag.deer.fade = 0
    stag['act'] = { is: 'walk', left: 40, to, arriving: true }
  }

  /** 鹿の胸の場所。 */
  get deerAt(): Point {
    const { deer } = this.model.stag
    const d = deer.d * SHOULDER
    return [this.space.screenX(deer.x * SHOULDER, d), this.space.screenY(SHOULDER * 0.9, d)]
  }

  show(g: G): void {
    unhurried(() => this.view.draw(this.model, false, [0, WIDTH]))
    g.drawImage(this.canvas, 0, 0, WIDTH, HEIGHT)
  }
}

export interface SkyOptions {
  seed: number
  /** 絵が進み始める時刻(秒)。オーロラの形が、これで決まる。 */
  time: number
  /** まだ開いていないアプリ。 */
  closed?: readonly string[]
  isGaming?: boolean
}

export class SkyStage {
  readonly size: Point = [SCENE.width, SCENE.height]
  readonly space = new SkySpace()
  readonly model: SkyModel
  /** オーロラの濃さ(0〜1)。1分間の平均を待たずに、時間割に合わせて変える。 */
  glow = 0
  private readonly canvas = document.createElement('canvas')
  private readonly view: SkyView
  private readonly feed: Feed

  constructor({ seed, time, closed = [], isGaming = false }: SkyOptions) {
    const random = dice(seed)
    this.view = new SkyView(this.canvas, this.space, new TankNames(), new SkyReplay(), true)
    this.view.resize(...this.size, 2.2)
    this.model = new SkyModel(this.space, random)
    this.feed = new Feed(random, (processes, pc, quietly) => {
      this.model.receive(processes, quietly, quietly, pc)
      this.shine()
    })
    for (const name of closed) this.feed.closed.add(name)
    if (isGaming) {
      this.glow = 1
      this.feed.play('game')
    }
    for (let i = 0; i < 12; i++) this.feed.next(true)
    this.model.time = time
    for (let i = 0; i < 3 * FPS; i++) this.step()
  }

  private shine(): void {
    this.model.aurora.isOut = this.glow > 0
    this.model.glow = this.glow
  }

  step(): void {
    this.model.step(1 / FPS)
    this.shine()
    this.feed.step()
  }

  /** アプリを開く。続けて2回見えると、星が灯る。 */
  open(name: string): void {
    this.feed.closed.delete(name)
    for (let i = 0; i < 2; i++) this.feed.next(false)
  }

  play(): void {
    this.feed.play('game')
    for (let i = 0; i < 3; i++) this.feed.next(false)
  }

  /** 星座の星を、1つずつつなぐ。sinceは、つなぎ始めてからの秒。 */
  connect(figure: Figure, since: number, gap: number): void {
    const { count } = figure.app
    // 初めの星は、消えていると描けないので、ごく薄く残す
    figure.lit = figure.dots.map((_, i) => (i < count ? clamp((since - i * gap) / 0.16, i ? 0 : 0.03) : 0))
    if (since < count * gap + 0.5) figure.flash = Math.max(figure.flash, 0.75)
  }

  figureOf(name: string): Figure | null {
    return [...this.model.figures.values()].find(({ app }) => app.name === name) ?? null
  }

  /** 画面の上の、星座の真ん中と、下の端。 */
  figureAt(figure: Figure): { x: number; bottom: number } {
    const scale = WIDTH / this.size[0]
    const [x, y] = this.space.toScreen(figure.u, figure.v)
    return { x: x * scale, bottom: (y + figure.frame.reach * this.space.scale) * scale }
  }

  show(g: G): void {
    unhurried(() => this.view.draw(this.model, false, [120, this.space.open.right]))
    g.drawImage(this.canvas, 0, 0, WIDTH, HEIGHT)
  }
}

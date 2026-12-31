/** 5本目のPVの、森と星空。アプリの絵をそのまま動かし、出番と場所だけを決める。写すのは架空のデータだけ。 */
import { clamp } from '../src/renderer/src/color'
import { ForestModel } from '../src/renderer/src/forest/model'
import type { Tree } from '../src/renderer/src/forest/plants'
import { ForestSpace } from '../src/renderer/src/forest/space'
import { SHOULDER } from '../src/renderer/src/forest/stag'
import { ForestView } from '../src/renderer/src/forest/view'
import { SkyModel, type Figure } from '../src/renderer/src/sky/model'
import { SkyReplay } from '../src/renderer/src/sky/replay'
import { FIELD, SkySpace } from '../src/renderer/src/sky/space'
import { SkyView } from '../src/renderer/src/sky/view'
import type { PcContext } from '../src/renderer/src/tank/census'
import { TankNames } from '../src/renderer/src/tank/names'
import { SampleProcesses, type TankScene } from '../src/renderer/src/tank/sample'
import type { ProcessStatus } from '../src/shared/processes'
import { FPS } from './wall-timeline'
import { HEIGHT, SCENE, WIDTH, type G } from './parts'
import { dice } from './tank'

export type Place = (x: number, y: number) => [number, number]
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

/** 絵の中の場所focusが、画面のtoに来るように寄って写す。絵の外は写さない。 */
export function blit(g: G, from: HTMLCanvasElement, size: Point, ratio: number, zoom: number, focus: Point, to: Point): Place {
  const base = WIDTH / size[0]
  const [width, height] = [size[0] / zoom, size[1] / zoom]
  const left = clamp(focus[0] - to[0] / base / zoom, 0, size[0] - width)
  const top = clamp(focus[1] - to[1] / base / zoom, 0, size[1] - height)
  g.drawImage(from, left * ratio, top * ratio, width * ratio, height * ratio, 0, 0, WIDTH, HEIGHT)
  return (x, y) => [(x - left) * base * zoom, (y - top) * base * zoom]
}

/** 1秒ごとに届く値を、見本から作る。 */
class Feed {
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
    this.receive(processes!, { cores, signedIn, gpu }, quietly)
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

  constructor(
    seed: number,
    private readonly ratio: number
  ) {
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

  /** 初めから立っていることにする。 */
  stand(x: number, d: number, yaw: number): void {
    const { stag, calm } = this.model
    this.hasDeer = calm.isCalm = true
    stag['place'](x, d, yaw)
    stag['act'] = { is: 'look', left: 99, glanced: false }
  }

  /** 鹿の胸の場所。 */
  get deerAt(): Point {
    const { deer } = this.model.stag
    const d = deer.d * SHOULDER
    return [this.space.screenX(deer.x * SHOULDER, d), this.space.screenY(SHOULDER * 0.9, d)]
  }

  /** 木の、葉の真ん中と、いちばん上。 */
  treeAt(tree: Tree): { x: number; middle: number; top: number } {
    const [x, base] = [this.space.screenU(tree.u), this.space.screenY(0, tree.d)]
    const tall = tree.height * this.space.scaleAt(tree.d)
    return { x, middle: base - tall * 0.66, top: base - tall }
  }

  paint(): void {
    unhurried(() => this.view.draw(this.model, false, [0, WIDTH]))
  }

  show(g: G, zoom: number, focus: Point, to: Point): Place {
    this.paint()
    return blit(g, this.canvas, this.size, this.ratio, zoom, focus, to)
  }
}

/** 一覧もメニューもない空。左に言葉を置けるように、軌跡の中心を右へ寄せる。 */
class OpenSky extends SkySpace {
  override resize(width: number, height: number): void {
    super.resize(width, height)
    const room = { left: width * 0.36, top: 52, right: width - 14, bottom: this.open.bottom }
    this.open = room
    this.clear = { ...room, left: room.left + 10 }
    this.pole = { x: width * 0.655, y: height * 0.42 }
    const { x, y } = this.pole
    this.fieldScale = Math.max(this.scale, Math.hypot(Math.max(x, width - x), Math.max(y, height - y)) / FIELD)
    this.band = this['visibleBand']()
  }
}

export interface SkyOptions {
  seed: number
  /** 画面の1ピクセルを、いくつに分けて描くか。寄る分だけ、細かくする。 */
  ratio: number
  /** 右に一覧の並ぶ、壁紙の空か。違えば、言葉のために左を空ける。 */
  isDesktop: boolean
  isGaming: boolean
  /** オーロラの形を決める時刻(秒)。出さなければnull。 */
  aurora: number | null
}

export class SkyStage {
  readonly size: Point = [SCENE.width, SCENE.height]
  readonly space: SkySpace
  readonly model: SkyModel
  readonly replay = new SkyReplay()
  private readonly canvas = document.createElement('canvas')
  private readonly view: SkyView
  private readonly feed: Feed

  constructor(private readonly options: SkyOptions) {
    const { seed, ratio, isDesktop, isGaming } = options
    const random = dice(seed)
    this.space = isDesktop ? new SkySpace() : new OpenSky()
    this.view = new SkyView(this.canvas, this.space, new TankNames(), this.replay, true)
    this.view.resize(...this.size, ratio)
    this.model = new SkyModel(this.space, random)
    this.feed = new Feed(random, (processes, pc, quietly) => {
      this.model.receive(processes, quietly, quietly, pc)
      this.shine()
    })
    if (isGaming) this.feed.play('game')
    for (let i = 0; i < 12; i++) this.feed.next(true)
    this.model.time = options.aurora ?? 0
    for (let i = 0; i < 3 * FPS; i++) this.step()
  }

  /** 1分間の平均を待たずに、オーロラを出しておく。 */
  private shine(): void {
    const isOut = this.options.aurora !== null
    this.model.aurora.isOut = isOut
    this.model.glow = isOut ? 1 : 0
  }

  step(): void {
    this.model.step(1 / FPS)
    this.shine()
    this.feed.step()
  }

  /** 星座の星を、大きいものから順に、1つずつつなぐ。sinceは、つなぎ始めてからの秒。 */
  connect(since: number, gap: number): void {
    const all = [...this.model.figures.values()].sort((a, b) => b.app.count - a.app.count)
    all.forEach((figure, order) => {
      const start = Math.min(order, 14) * 0.035
      // 初めの星は、消えていると描けないので、ごく薄く残す
      figure.lit = figure.dots.map((_, i) => (i < figure.app.count ? clamp((since - start - i * gap) / 0.16, i ? 0 : 0.03) : 0))
      const last = (since - start) / gap
      if (last > 0 && last < figure.app.count + 2) figure.flash = figure.app.count > 2 ? 0.55 : 0.2
    })
  }

  startReplay(): void {
    this.replay.start(this.model, false)
  }

  figureOf(name: string): Figure | null {
    return [...this.model.figures.values()].find(({ app }) => app.name === name) ?? null
  }

  /** 星座の真ん中と、下の端。 */
  figureAt(figure: Figure): { x: number; y: number; bottom: number } {
    const [x, y] = this.space.toScreen(figure.u, figure.v)
    return { x, y, bottom: y + figure.frame.reach * this.space.scale }
  }

  paint(): void {
    unhurried(() => this.view.draw(this.model, false, [this.options.isDesktop ? 120 : 330, this.space.open.right]))
  }

  show(g: G, zoom: number, focus: Point, to: Point): Place {
    this.paint()
    return blit(g, this.canvas, this.size, this.options.ratio, zoom, focus, to)
  }
}

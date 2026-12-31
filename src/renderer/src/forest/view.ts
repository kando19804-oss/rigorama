import { clamp, mix, rgba, type Rgb } from '../color'
import { backLimit, Crowd } from '../crowd'
import { GlowSheet } from '../scene/glow'
import { ALARM } from '../tank/brush'
import type { App } from '../tank/creature'
import type { ClearRange, HabitatView } from '../tank/habitat'
import type { TankNames } from '../tank/names'
import { Tags } from '../tank/tags'
import { DeerBrush, type Project } from './deer-brush'
import type { ForestModel, Mote } from './model'
import type { Mushroom, Plant, Tree } from './plants'
import { fitPage, Scenery } from './scenery'
import type { ForestSpace } from './space'
import { PRINT_LIFE, SHOULDER, type Print } from './stag'
import { moonAt } from './surroundings'
import { paintTree, richStep, TreeShelf, type TreeArt } from './tree-art'

const MOON: Rgb = [222, 240, 228]
const MOONLIGHT: Rgb = [150, 215, 210]
const FIREFLY: Rgb = [214, 255, 150]
const MIST: Rgb = [120, 190, 192]
const CAP: Rgb = [96, 150, 152]
const LIT_CAP: Rgb = [170, 255, 226]
const SPORES: Rgb = [130, 255, 220]
const WHITE: Rgb = [255, 255, 255]
const CIRCLE = Math.PI * 2

/** 木の高さがこれだけ変わったら、描き直す。間は、拡大と縮小で済ませる。 */
const REPAINT = 0.06
/** 1コマの間に、木を描くのに使ってよい時間(ミリ秒)。開いたときは、何コマかに分けて描く。 */
const PAINT_TIME = 10
/** 画面の細かさがこれを超えても、木の絵はこの細かさで描く。メモリを使いすぎないようにする。 */
const MAX_TREE_RATIO = 1.5
/** 月と、その光はゆっくり動くので、何コマかに1回だけ描き直す。 */
const SKY_TURNS = 8
/** 見出しと重ねないように、名札を置かない高さ。窓の高さに対する割合。 */
const HEAD = 0.118
/** 霧の帯の、手前からの距離。 */
const MIST_ROWS = [31, 21.5, 15.2, 8.6] as const
/** 誰のものでもない蛍。 */
const WILD_FLIES = Array.from({ length: 14 }, (_, i) => {
  const own = (n: number): number => (Math.sin(i * 127.1 + n * 311.7) * 43758.5453) % 1
  const share = (n: number): number => Math.abs(own(n))
  return { u: share(1) * 1.6 - 0.8, y: 0.3 + share(2) * 1.9, d: 7 + share(3) * 11, phase: share(4) * CIRCLE, pace: 0.4 + share(5) * 0.6 }
})

/** 画面での場所。描くたびに求める。 */
interface Placed {
  plant: Plant
  /** 根元の位置と、いちばん上の高さ。 */
  x: number
  base: number
  top: number
  /** 名札を付ける、葉の真ん中と、そこから葉の端まで。 */
  middle: number
  reach: number
  /** 押せる、左右の幅の半分。 */
  wide: number
}

interface Layer {
  d: number
  draw: () => void
}

/** 森を、地面に立って正面から見た絵にする。 */
export class ForestView implements HabitatView {
  chosen: Plant | null = null
  hovered: App | null = null
  quiet = false
  private readonly g: CanvasRenderingContext2D
  private readonly glows = new GlowSheet(true)
  private readonly tags: Tags
  private readonly scenery: Scenery
  private readonly deer = new DeerBrush()
  private readonly crowd: Crowd<Mushroom>
  /** 奥の森、月、地面を重ねておく紙。 */
  private readonly sky = document.createElement('canvas').getContext('2d')!
  private skyTurn = 0
  private readonly beam = moonbeam()
  private readonly mist = mistPatch()
  private readonly shelf = new TreeShelf()
  private paintUntil = 0
  /** 目立たせるアプリ。いなければnull。 */
  private focus: App | null = null
  private ratio = 1
  private time = 0
  private still = false
  private placed: Placed[] = []

  constructor(
    canvas: HTMLCanvasElement,
    private readonly space: ForestSpace,
    names: TankNames,
    /** 壁紙か。 */
    isWall: boolean
  ) {
    this.g = canvas.getContext('2d')!
    this.tags = new Tags(this.g, names)
    this.scenery = new Scenery(space, isWall)
    this.crowd = new Crowd(backLimit(isWall), (mushroom) => mushroom.height)
  }

  resize(width: number, height: number, ratio: number): void {
    this.space.resize(width, height)
    // 大きさだけが変わったときは、描き直すまで、前の絵を伸び縮みさせて使う
    if (ratio !== this.ratio) this.shelf.keep(new Set())
    this.ratio = ratio
    fitPage(this.g, width, height, ratio)
    this.scenery.resize(ratio)
  }

  release(): void {
    this.scenery.release()
    this.deer.release()
    this.sky.canvas.width = this.sky.canvas.height = 1
    this.placed = []
    this.shelf.keep(new Set())
  }

  draw(model: ForestModel, still: boolean, range: ClearRange): void {
    const { g, space } = this
    this.time = still ? 0 : model.time
    this.still = still
    const isNew = this.scenery.prepare(model.depth)
    if (isNew || this.skyTurn-- <= 0) {
      this.paintSky(model.depth)
      this.skyTurn = SKY_TURNS - 1
    }
    g.globalAlpha = 1
    g.drawImage(this.sky.canvas, 0, 0, space.width, space.height)

    // 動きを減らす設定では、次のコマまで間があるので、一度に描ききる
    this.paintUntil = still ? Infinity : performance.now() + PAINT_TIME
    const plants = [...model.trees.values(), ...this.crowd.pick(model.mushrooms)]
    this.shelf.keep(new Set([...plants, ...model.leaving]))
    this.placed = plants.map((plant) => this.place(plant))
    // 多すぎて立てていないアプリに乗せたときは、ほかを薄くしない
    this.focus = this.chosen?.app ?? (this.hovered && plants.some(({ app }) => app === this.hovered) ? this.hovered : null)
    const layers: Layer[] = [
      ...this.placed.map((placed) => this.layerOf(placed)),
      ...model.leaving.map((plant) => this.layerOf(this.place(plant))),
      ...model.motes.map((mote) => ({ d: mote.d - 0.1, draw: () => this.mote(mote) })),
      ...model.stag.prints.map((print) => ({ d: print.d + 0.02, draw: () => this.print(print, model.stag.deer.fade) })),
      ...MIST_ROWS.map((d) => ({ d, draw: () => this.mistRow(d, model.depth) }))
    ]
    if (model.stag.isHere) layers.push({ d: model.stag.distance, draw: () => this.stag(model) })
    for (const layer of layers.sort((a, b) => b.d - a.d)) layer.draw()
    for (const fly of WILD_FLIES) this.wildFly(fly)
    this.scenery.drawFront(g)
    this.tag(model, range)
  }

  /** その場所の木かキノコ。手前のものから探し、幹、葉の順に当てる。 */
  dwellerAt(x: number, y: number): Plant | null {
    const near = [...this.placed].sort((a, b) => a.plant.d - b.plant.d)
    const isStem = ({ plant, x: px, base, top, middle, wide }: Placed): boolean =>
      plant.type === 'mushroom'
        ? Math.hypot(x - px, y - middle) < Math.max(12, wide)
        : Math.abs(x - px) < Math.max(8, (base - top) * 0.05) && y < base + 4 && y > top
    const isCrown = ({ plant, x: px, middle, reach, wide }: Placed): boolean =>
      plant.type === 'tree' && Math.hypot((x - px) / Math.max(12, wide), (y - middle) / Math.max(12, reach)) < 1
    return (near.find(isStem) ?? near.find(isCrown))?.plant ?? null
  }

  chiefOf(model: ForestModel, key: string): Plant | null {
    return model.summon(key)
  }

  private place(plant: Plant): Placed {
    const { space } = this
    const { u, d, height } = plant
    const tall = height * space.scaleAt(d)
    const base = space.screenY(0, d)
    const common = { plant, x: space.screenU(u), base, top: base - tall }
    if (plant.type === 'mushroom') return { ...common, middle: base - tall * 0.7, reach: Math.max(9, tall) * 0.5, wide: Math.max(9, tall) }
    const wide = (this.shelf.get(plant).leafy?.wide ?? 0.4) * tall * 0.8
    return { ...common, middle: base - tall * 0.66, reach: tall * 0.36, wide }
  }

  private layerOf(placed: Placed): Layer {
    const { plant } = placed
    const alpha = clamp(plant.fade * 1.15) * this.dimming(plant)
    const draw = (): void => (plant.type === 'tree' ? this.tree(plant, placed, alpha) : this.mushroom(plant, placed, alpha))
    return { d: plant.d, draw }
  }

  /** 目立たせたいもの以外は、薄くする。 */
  private dimming({ app }: Plant): number {
    return !this.focus || app === this.focus ? 1 : this.chosen ? 0.2 : 0.34
  }

  private shine(x: number, y: number, color: Rgb, radius: number, alpha: number): void {
    this.glows.shine(this.g, color, x, y, radius, alpha)
  }

  /** 光る点。周りを、にじんだ光で包む。 */
  private spark(x: number, y: number, color: Rgb, halo: number, haloAlpha: number, core: Rgb, size: number, alpha: number): void {
    this.shine(x, y, color, halo, haloAlpha)
    const { g } = this
    g.fillStyle = rgba(core, alpha)
    g.beginPath()
    g.arc(x, y, size, 0, CIRCLE)
    g.fill()
  }

  /** 木の絵。姿が変わっていれば、時間のある限り描き直す。まだ一度も描けていなければnull。 */
  private artOf(tree: Tree, tall: number, look: 'leafy' | 'withered'): TreeArt | null {
    const old = this.shelf.get(tree)[look]
    const isGood =
      old && Math.abs(Math.log(tall / old.tall)) < REPAINT && (look === 'withered' || richStep(tree.app.count) === old.rich)
    if (isGood || performance.now() > this.paintUntil) return old
    const art = paintTree(tree, tall, this.space.height, this.treeRatio, look === 'withered')
    this.shelf.put(tree, look, art)
    return art
  }

  private tree(tree: Tree, { x, base, middle }: Placed, alpha: number): void {
    const { g, time } = this
    const tall = Math.max(4, tree.height * this.space.scaleAt(tree.d))
    const leafy = tree.chill < 0.97 ? this.artOf(tree, tall, 'leafy') : null
    const withered = tree.chill > 0.03 ? this.artOf(tree, tall, 'withered') : null
    if (!leafy && !withered) return
    if (tree.alarm > 0.02) this.halo(x, middle, base, tall, tree.alarm * alpha)

    // 上ほど大きく、横に揺れる
    const breeze = (Math.sin(time * 0.55 + tree.own * 9 + tree.u * 2) + Math.sin(time * 0.23 + tree.own * 4)) * 0.005
    const sway = this.still ? 0 : breeze + Math.sin(time * 13) * 0.02 * tree.gale
    const lively = tree.activity * (1 - tree.chill)
    const put = (art: TreeArt, share: number): void => {
      const size = tall / art.tall
      const paint = (): void => g.drawImage(art.canvas, -art.rootX, -art.rootY, art.canvas.width / this.treeRatio, art.canvas.height / this.treeRatio)
      g.save()
      g.translate(x, base)
      g.transform(size, 0, -sway * size, size, 0, 0)
      g.globalAlpha = alpha * share
      paint()
      if (lively > 0.03) {
        g.globalCompositeOperation = 'lighter'
        g.globalAlpha = alpha * share * Math.min(0.55, lively * 0.5)
        paint()
      }
      g.restore()
    }
    if (leafy) put(leafy, withered ? 1 - tree.chill : 1)
    if (withered) put(withered, leafy ? tree.chill : 1)
    if (lively > 0.05) this.shine(x, middle, tree.app.look.color, tall * 0.55, 0.3 * lively * alpha)
    if (tree.ivy > 0.01) this.ivy(x, base, tall, tree.ivy, alpha)
    this.fireflies(tree, x, middle, tall, lively, alpha)
  }

  private get treeRatio(): number {
    return Math.min(this.ratio, MAX_TREE_RATIO)
  }

  /** 要注意のものを、オレンジの光で包み、輪をゆっくり広げる。 */
  private halo(x: number, middle: number, base: number, tall: number, strength: number): void {
    const { g, time, still } = this
    const size = Math.max(26, tall)
    this.shine(x, middle, ALARM, size * 0.62 * (still ? 1 : 1 + 0.05 * Math.sin(time * 2.4)), 0.42 * strength)
    g.lineWidth = 1.4
    for (const turn of still ? [0.4] : [(time * 0.38) % 1, (time * 0.38 + 0.5) % 1]) {
      const wide = size * (0.12 + turn * 0.42)
      g.strokeStyle = rgba(ALARM, (1 - turn) * 0.55 * strength)
      g.beginPath()
      g.ellipse(x, base, wide, wide * 0.2, 0, 0, CIRCLE)
      g.stroke()
    }
  }

  /** 幹に巻き付いて登る、オレンジのツタ。 */
  private ivy(x: number, base: number, tall: number, climbed: number, alpha: number): void {
    const { g } = this
    const wide = tall * 0.03 + 2
    const long = tall * (0.1 + 0.62 * climbed)
    const turns = 7 + 9 * climbed
    const at = (share: number, side: number): [number, number] => [
      x + Math.sin(share * turns + side * Math.PI) * wide * (1 - share * 0.55),
      base - share * long
    ]
    const steps = 60
    g.lineCap = 'round'
    g.strokeStyle = rgba(ALARM, 0.9 * alpha)
    g.lineWidth = clamp(tall * 0.006, 1.2, 3)
    g.beginPath()
    for (const side of [0, 1]) {
      g.moveTo(...at(0, side))
      for (let i = 1; i <= steps; i++) g.lineTo(...at(i / steps, side))
    }
    g.stroke()
    g.fillStyle = rgba([255, 150, 120], 0.85 * alpha)
    const size = clamp(tall * 0.011, 1.5, 5)
    for (let i = 0; i < steps / 2; i++) {
      const side = i % 2
      const [px, py] = at(i / (steps / 2), side)
      g.beginPath()
      g.ellipse(px + (side ? size : -size), py, size, size * 0.55, side ? -0.6 : 0.6, 0, CIRCLE)
      g.fill()
    }
    this.shine(x, base - long / 2, ALARM, long / 2, 0.3 * alpha)
  }

  /** CPUを使う木に集まる蛍。 */
  private fireflies({ own, d, app }: Tree, x: number, middle: number, tall: number, lively: number, alpha: number): void {
    const { time } = this
    const scale = this.space.scaleAt(d)
    const count = Math.round(lively * (app.kind === 'big' ? 30 : 13))
    for (let i = 0; i < count; i++) {
      const phase = own * 50 + i * 2.4
      const turn = time * 0.6 * (0.6 + own * 0.6) + phase
      const away = tall * (0.2 + 0.2 * Math.sin(phase * 3))
      const bright = this.still ? 0.8 : 0.45 + 0.55 * Math.sin(time * 3.1 + phase * 7)
      if (bright < 0.05) continue
      const fx = x + Math.cos(turn * (i % 2 ? 1 : -1) + phase) * away * 1.25
      const fy = middle + Math.sin(turn * 1.3 + phase) * away * 0.9
      this.spark(fx, fy, FIREFLY, clamp(scale * 0.13, 3, 11), 0.75 * bright * alpha, [250, 255, 220], clamp(scale * 0.014, 0.7, 1.7), bright * alpha)
    }
  }

  private wildFly({ u, y, d, phase, pace }: (typeof WILD_FLIES)[number]): void {
    const { space, time, still } = this
    const turn = time * 0.22 * pace + phase
    const bright = still ? 0.5 : Math.max(0, Math.sin(time * 1.1 * pace + phase * 3))
    if (bright < 0.02) return
    const [x, py] = [space.screenU(u + Math.sin(turn) * 0.07), space.screenY(y + Math.sin(turn * 1.7) * 0.4, d)]
    this.spark(x, py, FIREFLY, clamp(space.scaleAt(d) * 0.12, 3, 10), 0.55 * bright, [246, 255, 214], 1.2, bright * 0.9)
  }

  /** ふだんは暗く、働くと光るキノコ。 */
  private mushroom({ d, own, activity, alarm }: Mushroom, { x, base, top }: Placed, alpha: number): void {
    const { g } = this
    const scale = this.space.scaleAt(d)
    const tall = (base - top) * (1 + 0.5 * activity)
    const wide = tall * (0.62 + own * 0.35)
    const lean = (own - 0.5) * tall * 0.3
    const color = alarm > 0.05 ? mix([126, 196, 196], ALARM, alarm) : mix(CAP, LIT_CAP, clamp(activity * 1.4))
    const light = alpha * (0.42 + 0.58 * clamp(activity * 1.6 + alarm)) * (1 - clamp((d - 9) / 14) * 0.4)
    if (alarm > 0.02) this.halo(x + lean, base - tall * 0.8, base, tall * 2, alarm * alpha)
    if (activity > 0.04) this.shine(x + lean, base - tall * 0.8, alarm > 0.05 ? ALARM : SPORES, tall * (1.6 + activity * 1.5), 0.3 * clamp(activity * 1.5) * alpha)
    const brim = base - tall * 0.68
    const crown = base - tall * 1.12
    g.strokeStyle = rgba(color, light * 0.9)
    g.lineWidth = clamp(scale / 90, 0.6, 1.3)
    g.beginPath()
    for (const [side, root, neck] of [[-1, 0.1, 0.07], [1, 0.1, 0.07]] as const) {
      g.moveTo(x + side * wide * root, base)
      g.quadraticCurveTo(x + side * wide * 0.07 + lean * 0.4, base - tall * 0.5, x + lean + side * wide * neck, base - tall * 0.72)
    }
    g.stroke()
    g.beginPath()
    g.moveTo(x + lean - wide * 0.5, brim)
    g.quadraticCurveTo(x + lean - wide * 0.42, crown, x + lean, crown)
    g.quadraticCurveTo(x + lean + wide * 0.42, crown, x + lean + wide * 0.5, brim)
    g.quadraticCurveTo(x + lean, base - tall * 0.58, x + lean - wide * 0.5, brim)
    g.fillStyle = rgba([10, 34, 39], 0.9 * alpha)
    g.fill()
    g.stroke()
    if (tall <= 9) return
    g.fillStyle = rgba(color, light)
    g.beginPath()
    for (const [across, high, size] of [[-0.2, 0.9, 0.05], [0.08, 1, 0.06], [0.26, 0.82, 0.045]] as const) {
      const [px, py, radius] = [x + lean + wide * across, base - tall * high, Math.max(0.5, wide * size)]
      g.moveTo(px + radius, py)
      g.arc(px, py, radius, 0, CIRCLE)
    }
    g.fill()
  }

  private mote({ x, y, d, age, life, color }: Mote): void {
    if (age <= 0) return
    const { space } = this
    const scale = space.scaleAt(d)
    const alpha = clamp((life - age) * 0.9) * clamp(age * 4)
    const [px, py] = [space.screenX(x, d), space.screenY(y, d)]
    this.spark(px, py, color, clamp(scale * 0.1, 2.5, 9), 0.55 * alpha, mix(color, WHITE, 0.45), clamp(scale * 0.013, 0.8, 1.9), alpha)
  }

  /** 鹿が足を着いた所に広がる輪。 */
  private print({ x, d, age, size }: Print, fade: number): void {
    const { g, space } = this
    const share = age / PRINT_LIFE
    const wide = space.scaleAt(d) * SHOULDER * (0.05 + 0.2 * share) * size
    g.strokeStyle = rgba([190, 255, 226], 0.42 * (1 - share) * fade)
    g.lineWidth = 1.1
    g.beginPath()
    g.ellipse(space.screenX(x, d), space.screenY(0, d), wide, wide * 0.24, 0, 0, CIRCLE)
    g.stroke()
  }

  private stag({ stag }: ForestModel): void {
    const { g, space } = this
    const { deer } = stag
    const project: Project = (x, y, d) => {
      const far = d * SHOULDER
      return [space.screenX(x * SHOULDER, far), space.screenY(y * SHOULDER, far), space.scaleAt(far) * SHOULDER]
    }
    const [x, y, scale] = project(deer.x, 0, deer.d)
    // 奥へ行くほど、木の間に消える
    const alpha = deer.fade * (this.focus ? 0.35 : 1) * (1 - clamp((stag.distance - 17) / 22))
    if (alpha < 0.01) return
    this.shine(x, y - scale * 0.8, [140, 225, 215], scale * 1.7, 0.16 * alpha)
    g.fillStyle = rgba([2, 9, 12], 0.38 * alpha)
    g.beginPath()
    g.ellipse(x, y + 1, scale * 0.62 * (0.45 + 0.55 * Math.abs(Math.cos(deer.yaw))), scale * 0.075, 0, 0, CIRCLE)
    g.fill()
    this.deer.draw(g, deer, project, alpha, this.ratio)
  }

  /** 木の間を、ゆっくり流れる霧。 */
  private mistRow(d: number, depth: number): void {
    const { g, space, time, still } = this
    const y = space.screenY(0.35, d)
    const high = space.height * (0.055 + 0.5 / d)
    g.globalAlpha = (0.012 + depth * 0.105) * (d < 10 ? 0.6 : 1)
    for (let i = 0; i < 4; i++) {
      const turn = still ? i * 3 : time * 0.045 * (1 + i * 0.2) + i * 2.3 + d
      const x = space.width * (0.5 + 0.62 * Math.sin(turn))
      const wide = space.width * (0.26 + 0.08 * Math.sin(i * 2.1 + d))
      g.drawImage(this.mist, x - wide, y - high, wide * 2, high * 2)
    }
    g.globalAlpha = 1
  }

  /** 奥の森、月、木の間から差す光、地面を重ねておく。 */
  private paintSky(depth: number): void {
    const { sky: g, space, time } = this
    const { width, height } = space
    if (g.canvas.width !== this.g.canvas.width || g.canvas.height !== this.g.canvas.height) fitPage(g, width, height, this.ratio)
    this.scenery.drawBack(g)
    const now = new Date()
    if (this.still) now.setSeconds(0, 0) // 動きを減らす設定では、1分ごとに動かす
    const { across, height: high, light } = moonAt(now)
    const [x, y] = [width * (0.1 + 0.8 * across), height * (0.245 - 0.135 * high)]
    const radius = height * 0.036
    this.glows.shine(g, MOONLIGHT, x, y, radius * 9, 0.34 * light)
    this.glows.shine(g, MOON, x, y, radius * 2.6, 0.55 * light)
    g.fillStyle = rgba(MOON, 0.96 * light)
    g.beginPath()
    g.arc(x, y, radius, 0, CIRCLE)
    g.fill()
    g.fillStyle = rgba([150, 190, 186], 0.28 * light)
    for (const [dx, dy, size] of [[-0.3, -0.2, 0.24], [0.25, 0.1, 0.18], [-0.05, 0.42, 0.15], [0.4, -0.35, 0.1]] as const) {
      g.beginPath()
      g.arc(x + dx * radius, y + dy * radius, size * radius, 0, CIRCLE)
      g.fill()
    }

    g.save()
    g.globalCompositeOperation = 'lighter'
    const slant = ((width / 2 - x) * 0.42) / (height * 0.7)
    for (let i = 0; i < 5; i++) {
      const top = x + (width / 2 - x) * 0.55 + (i - 2) * width * 0.085
      const wide = width * (0.034 + 0.012 * (i % 3)) * 3.2
      g.save()
      g.globalAlpha = Math.max(0, (0.08 + 0.018 * Math.sin(time * 0.13 + i * 2)) * (0.6 + depth * 0.6) * light)
      g.transform(1, 0, slant, 1, top - slant * height * 0.1, 0)
      g.drawImage(this.beam, -wide / 2, height * 0.1, wide, height * 0.7)
      g.restore()
    }
    g.restore()
    this.scenery.drawGround(g)
  }

  /** 要注意のもの、選んだ木か一覧で乗せているアプリ、いちばん重いアプリの順に、名札を付ける。 */
  private tag(model: ForestModel, [left, right]: ClearRange): void {
    const { chosen, hovered, tags } = this
    const { height } = this.space
    const room = { left, right, top: height * HEAD, bottom: height - 30 }
    const put = (plant: Plant | undefined, bright: boolean): void => {
      const placed = this.placed.find((p) => p.plant === plant)
      if (placed) tags.put(placed.plant, { x: placed.x, y: placed.middle }, placed.reach, bright, placed.plant.worry, room)
    }
    const told = new Set<App>()
    for (const plant of model.worried) {
      told.add(plant.app)
      if (plant !== chosen) put(plant, false)
    }
    if (chosen) put(chosen, true)
    else if (hovered && !told.has(hovered)) put(model.dwellersOf(hovered.key)[0], true)
    const { busiest } = model
    if (busiest && !told.has(busiest) && busiest !== (chosen?.app ?? hovered)) put(model.dwellersOf(busiest.key)[0], false)
    tags.draw()
  }
}

const BEAM_WIDTH = 64
const BEAM_HEIGHT = 256

/** 木の間から差す、月の光の帯。 */
function moonbeam(): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = BEAM_WIDTH
  canvas.height = BEAM_HEIGHT
  const g = canvas.getContext('2d')!
  const across = g.createLinearGradient(0, 0, BEAM_WIDTH, 0)
  across.addColorStop(0, rgba(MOON, 0))
  across.addColorStop(0.5, rgba(MOON, 1))
  across.addColorStop(1, rgba(MOON, 0))
  g.fillStyle = across
  g.fillRect(0, 0, BEAM_WIDTH, BEAM_HEIGHT)
  g.globalCompositeOperation = 'destination-in'
  const down = g.createLinearGradient(0, 0, 0, BEAM_HEIGHT)
  down.addColorStop(0, 'rgba(0,0,0,0)')
  down.addColorStop(0.4, '#000')
  down.addColorStop(1, 'rgba(0,0,0,0)')
  g.fillStyle = down
  g.fillRect(0, 0, BEAM_WIDTH, BEAM_HEIGHT)
  return canvas
}

const MIST_SIZE = 256

/** 霧のひとかたまり。引き伸ばして使う。 */
function mistPatch(): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = MIST_SIZE
  const g = canvas.getContext('2d')!
  const half = MIST_SIZE / 2
  const soft = g.createRadialGradient(half, half, 0, half, half, half)
  soft.addColorStop(0, rgba(MIST, 1))
  soft.addColorStop(1, rgba(MIST, 0))
  g.fillStyle = soft
  g.fillRect(0, 0, MIST_SIZE, MIST_SIZE)
  return canvas
}

import type { Creature } from '../../../shared/processes'
import { clamp } from '../color'
import { between, hash, seeded, type Random } from '../tank/dice'

/**
 * 木の形。根元を(0, 0)、高さを1とする。xは右、yは上。
 * 枝ぶりは名前だけで決める。葉を足しても、前からある枝と葉は動かない。
 */

/** 途中で曲がる線。始まり、曲がるところ、終わりの順。 */
export type Curve = readonly [x0: number, y0: number, x1: number, y1: number, x2: number, y2: number]

export interface Branch {
  curve: Curve
  /** 根元の側と、先の側の太さ。 */
  from: number
  to: number
  /** 幹から数えた、枝分かれの数。幹は0。 */
  order: number
}

export interface Leaf {
  x: number
  y: number
  size: number
  angle: number
  /** 1枚ごとの明るさ(0〜1)。 */
  tone: number
}

export interface Shape {
  branches: Branch[]
  /** 垂れた枝や、もみの枝のような、細い線。 */
  strands: Curve[]
  leaves: Leaf[]
  /** 幹の真ん中から、いちばん外の葉まで。 */
  wide: number
}

interface Habit {
  /** 幹の長さ、枝の開き方、枝分かれごとに短くなる割合。 */
  trunk: number
  spread: number
  ratio: number
  /** 枝分かれの回数と、1か所で分かれる数。 */
  depth: number
  limbs: number
  /** 枝先が上を向く度合い。 */
  lift: number
  /** 枝先の、葉のかたまりの大きさと、葉の数。 */
  tuft: number
  leaves: number
  /** 幹の太さと、根元から分かれる本数。 */
  girth: number
  stems: number
  weeping?: boolean
  /** 幹の途中からは、枝を出さない。 */
  bare?: boolean
}

const ZELKOVA: Habit = { trunk: 0.34, spread: 0.4, ratio: 0.76, depth: 5, limbs: 2, lift: 0.1, tuft: 0.052, leaves: 9, girth: 0.03, stems: 1 }
const OAK: Habit = { trunk: 0.3, spread: 0.66, ratio: 0.73, depth: 4, limbs: 3, lift: 0.05, tuft: 0.07, leaves: 15, girth: 0.03, stems: 1 }
const WILLOW: Habit = { trunk: 0.36, spread: 0.56, ratio: 0.7, depth: 4, limbs: 3, lift: 0.06, tuft: 0.04, leaves: 6, girth: 0.03, stems: 1, weeping: true }
const BIRCH: Habit = { trunk: 0.2, spread: 0.3, ratio: 0.8, depth: 4, limbs: 2, lift: 0.16, tuft: 0.04, leaves: 7, girth: 0.013, stems: 1, bare: true }
/** ブラウザーの、根元から3本に分かれた木。 */
const GROVE: Habit = { trunk: 0.2, spread: 0.58, ratio: 0.78, depth: 4, limbs: 3, lift: 0.07, tuft: 0.058, leaves: 17, girth: 0.019, stems: 3 }
/** ゲームの、いちばん大きな木。 */
const GIANT: Habit = { trunk: 0.27, spread: 0.62, ratio: 0.76, depth: 5, limbs: 3, lift: 0.05, tuft: 0.05, leaves: 12, girth: 0.05, stems: 1 }
/** けやき、かし、しだれ、もみ、しらかば。nullはもみ。 */
const COMMON: readonly (Habit | null)[] = [ZELKOVA, OAK, WILLOW, null, BIRCH]

/** 足すたびに、広いすき間に入っていく並び(0〜1)。前に置いたものは動かない。 */
const GOLDEN = 0.6180339887
const scatter = (start: number, i: number): number => (start + i * GOLDEN) % 1

/** プロセスの数による、茂り方。多いほど茂るが、差は縮める。 */
export const richnessOf = (processes: number): number => clamp(0.55 + Math.log2(Math.max(1, processes)) * 0.17, 0.5, 1.5)

/** keyは、アプリの名前。detailは、画面に大きく出すほど大きくする、葉の細かさ。 */
export function shapeOf(key: string, kind: Creature, processes: number, detail: number): Shape {
  const seed = hash(`${key}形`)
  const rich = richnessOf(processes) * detail
  const common = COMMON[hash(`${key}種`) % COMMON.length]!
  const habit = kind === 'big' ? GIANT : kind === 'small' ? GROVE : common
  return habit ? grow(habit, seed, rich) : fir(seed, rich)
}

function grow(habit: Habit, seed: number, rich: number): Shape {
  const random = seeded(seed)
  const shape: Shape = { branches: [], strands: [], leaves: [], wide: 0 }
  let tips = 0
  const branch = (x: number, y: number, angle: number, length: number, width: number, left: number, order: number): void => {
    const bend = angle + between(random, -0.22, 0.22) * (order ? 1 : 0.6)
    const [mx, my] = [x + Math.sin(bend) * length * 0.55, y + Math.cos(bend) * length * 0.55]
    const [ex, ey] = [x + Math.sin(angle) * length, y + Math.cos(angle) * length]
    shape.branches.push({ curve: [x, y, mx, my, ex, ey], from: width, to: width * 0.62, order })
    if (left <= 1) return leafOut(shape, habit, ex, ey, rich, seeded(seed + ++tips * 7919))
    const limbs = habit.limbs + (random() < 0.25 ? 1 : 0)
    for (let i = 0; i < limbs; i++) {
      const side = limbs === 1 ? 0 : (i / (limbs - 1) - 0.5) * 2
      const next = (angle + side * habit.spread + between(random, -0.16, 0.16)) * (1 - habit.lift)
      const reach = length * habit.ratio * between(random, 0.8, 1.12) * (Math.abs(side) < 0.3 ? 1.08 : 1)
      branch(ex, ey, next, reach, width * (limbs > 2 ? 0.6 : 0.68), left - 1, order + 1)
    }
    if (order || habit.bare) return
    // 幹の途中から出る枝
    for (const side of [-1, 1]) {
      const at = between(random, 0.62, 0.9)
      const reach = length * between(random, 0.42, 0.6)
      branch(x + (ex - x) * at, y + (ey - y) * at, side * between(random, 0.75, 1.15), reach, width * 0.42, Math.max(1, left - 2), 2)
    }
  }
  const stems = habit.bare ? 1 + (seed % 3) : habit.stems
  for (let i = 0; i < stems; i++) {
    const off = stems > 1 ? i / (stems - 1) - 0.5 : 0
    const lean = off * 0.42 + between(random, -0.05, 0.05)
    branch(off * 0.1, 0, lean, habit.trunk * between(random, 0.92, 1.08), habit.girth, habit.depth, 0)
  }
  return fit(shape, habit.tuft)
}

/** 枝先に、葉を付ける。 */
function leafOut({ strands, leaves }: Shape, habit: Habit, x: number, y: number, rich: number, random: Random): void {
  const reach = habit.tuft * between(random, 0.85, 1.25)
  const count = Math.round(habit.leaves * rich * between(random, 0.8, 1.2))
  const own = seeded(Math.floor(random() * 2 ** 32))
  for (let i = 0; i < count; i++) {
    const [turn, far] = [own() * Math.PI * 2, Math.sqrt(own()) * reach]
    leaves.push({
      x: x + Math.cos(turn) * far * 1.15,
      y: y + Math.sin(turn) * far * 0.85,
      size: between(own, 0.008, 0.0165),
      angle: own() * Math.PI * 2,
      tone: own()
    })
  }
  if (!habit.weeping) return
  const hanging = Math.round(3 * Math.min(1.5, rich)) + 1
  for (let i = 0; i < hanging; i++) {
    const strand = seeded(Math.floor(random() * 2 ** 32))
    const length = between(strand, 0.12, 0.3)
    const top = x + between(strand, -0.05, 0.05)
    const sway = between(strand, -0.03, 0.03)
    strands.push([top, y, top + sway * 0.4, y - length * 0.5, top + sway, y - length])
    const start = strand()
    for (let k = 0, all = Math.round(7 * rich); k < all; k++) {
      const at = scatter(start, k)
      leaves.push({
        x: top + sway * at * at,
        y: y - length * at,
        size: between(strand, 0.007, 0.012),
        angle: Math.PI + between(strand, -0.5, 0.5),
        tone: strand()
      })
    }
  }
}

/** 高さを1にそろえる。葉の数で変わらないように、枝先の高さで決める。 */
function fit(shape: Shape, tuft: number): Shape {
  const top = Math.max(...shape.branches.map(({ curve }) => curve[5])) + tuft * 0.85
  const scale = (curve: Curve): Curve => curve.map((v) => v / top) as unknown as Curve
  for (const branch of shape.branches) branch.curve = scale(branch.curve)
  shape.strands = shape.strands.map(scale)
  for (const leaf of shape.leaves) {
    leaf.x /= top
    leaf.y = Math.max(0.01, leaf.y / top) // 垂れた枝が、地面に潜らないようにする
  }
  shape.wide = widthOf(shape)
  return shape
}

const widthOf = ({ branches, leaves }: Shape): number =>
  Math.max(
    branches.reduce((most, { curve }) => Math.max(most, Math.abs(curve[4])), 0.1),
    leaves.reduce((most, { x }) => Math.max(most, Math.abs(x)), 0)
  ) + 0.05

/** もみ。まっすぐな幹から、下ほど長い枝を出す。 */
function fir(seed: number, rich: number): Shape {
  const random = seeded(seed)
  const shape: Shape = { branches: [], strands: [], leaves: [], wide: 0 }
  const lean = between(random, -0.02, 0.02)
  shape.branches.push({ curve: [0, 0, lean * 0.6, 0.5, lean, 1], from: 0.02, to: 0.003, order: 0 })
  const rows = 17
  for (let i = 0; i < rows; i++) {
    const y = 0.13 + 0.84 * (i / (rows - 1)) ** 0.95
    const x = lean * y
    for (const side of [-1, 1]) {
      const length = ((1 - y) * 0.3 + 0.016) * between(random, 0.82, 1.12)
      const dip = length * between(random, 0.42, 0.58)
      shape.strands.push([x, y, x + side * length * 0.55, y - dip * 0.18, x + side * length, y - dip])
      const own = seeded(Math.floor(random() * 2 ** 32))
      const start = own()
      for (let k = 0, count = Math.ceil(length * 120 * rich); k < count; k++) {
        const at = scatter(start, k)
        shape.leaves.push({
          x: x + side * length * at,
          y: y - dip * (at * 0.36 + at * at * 0.64) - between(own, -0.004, 0.02),
          size: between(own, 0.008, 0.016),
          angle: -Math.PI / 2 + side * between(own, 0.35, 1),
          tone: own()
        })
      }
    }
  }
  shape.wide = widthOf(shape)
  return shape
}

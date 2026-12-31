import { clamp } from '../color'
import { approach, between, type Random } from '../tank/dice'
import { isMoving, newDeer, standStill, stepDeer, turnBetween, type Deer } from './gait'
import type { Spot } from './plants'
import type { ForestSpace } from './space'

/** 鹿の肩の高さ(メートル)。gait.tsは、これを1とする。 */
export const SHOULDER = 1.42

/** 森の中の場所(メートル)。 */
interface Point {
  x: number
  d: number
}

type Act =
  | { is: 'away' }
  | { is: 'walk'; left: number; to: Point; arriving: boolean }
  | { is: 'graze' | 'startled'; left: number }
  | { is: 'look'; left: number; glanced: boolean }
  | { is: 'flee'; left: number; to: Point }

/** 足を着いた所に広がる、光の輪。 */
export interface Print extends Point {
  age: number
  /** 強く着いたときほど大きい。 */
  size: number
}
export const PRINT_LIFE = 1.3

/** 奥へ消えるところの距離。いちばん奥の木より向こうを目指して走る。 */
const GONE = 26
const BEYOND = 34
/** 動きを減らす設定で、立たせておく場所。 */
const POSE = { x: -0.7, d: 11.6, yaw: 0.15 }
/** 出入りの道の候補の数。 */
const DOORS = 60

/** PCが静かな間だけ、草地に出てくる鹿。押しても、何も起きない。 */
export class Stag {
  readonly deer: Deer = newDeer(0, 14, 0)
  prints: Print[] = []
  private act: Act = { is: 'away' }

  constructor(
    private readonly space: ForestSpace,
    private readonly random: Random = Math.random
  ) {}

  /** 森の中に見えているか。 */
  get isHere(): boolean {
    return this.act.is !== 'away'
  }

  get doing(): Act['is'] {
    return this.act.is
  }

  /** 鹿のいる距離。木との前後を決めるのに使う。 */
  get distance(): number {
    return this.deer.d * SHOULDER
  }

  /** calmは、いてよいか。treesは、よけて通る木。 */
  step(seconds: number, calm: boolean, trees: Iterable<Spot>): void {
    for (const print of this.prints) print.age += seconds
    this.prints = this.prints.filter((print) => print.age < PRINT_LIFE)
    if (!this.isHere) {
      if (!calm) return
      this.enter(trees)
    }
    const { deer } = this
    if (!calm && this.act.is !== 'flee' && this.act.is !== 'startled') {
      this.act = { is: 'startled', left: 0.85 }
      deer.lookTo = 0
    }
    this.behave(seconds, trees)
    if (!this.isHere) return
    deer.ear += seconds * (this.act.is === 'look' ? 5 : 1.1)
    stepDeer(deer, seconds, ({ x, d }) => {
      this.prints.push({ x: x * SHOULDER, d: d * SHOULDER, age: 0, size: deer.running ? 1.5 : 1 })
    })
  }

  /** 見ていなかった間のことは見せず、いるはずなら草地に、いないはずなら消しておく。 */
  settle(calm: boolean): void {
    this.prints = []
    if (!calm) this.act = { is: 'away' }
    else if (!this.isHere || this.act.is === 'flee' || this.act.is === 'startled') {
      const { x, d } = this.meadow()
      this.place(x, d, this.random() < 0.5 ? between(this.random, -0.4, 0.4) : Math.PI + between(this.random, -0.4, 0.4))
      this.act = { is: 'graze', left: between(this.random, 4, 12) }
      this.deer.graze = 1
      standStill(this.deer)
    }
  }

  /** 動きを減らす設定のとき。いるはずの間だけ、決まった場所に立たせる。 */
  pose(calm: boolean): void {
    this.prints = []
    this.act = calm ? { is: 'graze', left: 0 } : { is: 'away' }
    this.place(POSE.x, POSE.d, POSE.yaw)
  }

  private place(x: number, d: number, yaw: number): void {
    Object.assign(this.deer, newDeer(x / SHOULDER, d / SHOULDER, yaw))
  }

  private enter(trees: Iterable<Spot>): void {
    const to = this.meadow()
    const from = this.door(to, trees, 20, 25)
    this.place(from.x, from.d, Math.atan2(to.d - from.d, to.x - from.x))
    this.deer.fade = 0
    this.act = { is: 'walk', left: 40, to, arriving: true }
  }

  private behave(seconds: number, trees: Iterable<Spot>): void {
    const { act, deer, random } = this
    if (act.is === 'away') return
    const ease = (key: 'graze' | 'alert', goal: number, rate: number): void => {
      deer[key] = approach(deer[key], goal, rate, seconds)
    }
    act.left -= seconds
    if (act.is !== 'flee') deer.fade = approach(deer.fade, 1, 1.4, seconds)
    switch (act.is) {
      case 'walk': {
        ease('graze', 0, 2.6)
        ease('alert', 0.12, 2)
        deer.lookTo = 0
        if (!this.head(act.to, act.arriving ? 0.8 : 0.6) && act.left > 0) return
        this.act =
          random() < 0.72
            ? { is: 'graze', left: between(random, 9, 17) }
            : { is: 'look', left: between(random, 3, 5.5), glanced: false }
        return
      }
      case 'graze':
        this.halt()
        ease('graze', isMoving(deer) ? 0 : 1, 1.7)
        ease('alert', 0, 2)
        deer.lookTo = 0
        if (act.left < 0) this.act = { is: 'look', left: between(random, 3.4, 6.5), glanced: false }
        return
      case 'look':
        this.halt()
        ease('graze', 0, 2.8)
        ease('alert', 0.62, 2.4)
        if (deer.graze < 0.2 && !act.glanced) {
          act.glanced = true
          // こちらのほうへ、首を回す
          deer.lookTo = clamp(turnBetween(deer.yaw, -Math.PI / 2) * between(random, 0.55, 1), -1.45, 1.45)
        }
        if (act.left > 0) return
        deer.lookTo = 0
        this.act =
          random() < 0.45
            ? { is: 'graze', left: between(random, 8, 15) }
            : { is: 'walk', left: 25, to: this.meadow(), arriving: false }
        return
      case 'startled':
        this.halt()
        ease('graze', 0, 9)
        ease('alert', 1, 10)
        if (act.left > 0) return
        this.act = { is: 'flee', left: 9, to: this.door({ x: deer.x * SHOULDER, d: this.distance }, trees, BEYOND, BEYOND) }
        deer.running = true
        return
      case 'flee':
        ease('alert', 0.4, 3)
        this.head(act.to, 4.7)
        if (this.distance > GONE || act.left < 0) deer.fade = approach(deer.fade, 0, 2.4, seconds)
        if (deer.fade < 0.03) this.act = { is: 'away' }
    }
  }

  private halt(): void {
    this.deer.wish = this.deer.veer = 0
  }

  /** 曲がりながら、目指す場所へ向かう。着いたらtrueを返す。 */
  private head({ x, d }: Point, speed: number): boolean {
    const { deer } = this
    const [dx, dd] = [x / SHOULDER - deer.x, d / SHOULDER - deer.d]
    const far = Math.hypot(dx, dd)
    const off = turnBetween(deer.yaw, Math.atan2(dd, dx))
    const limit = deer.running ? 2.8 : 1.15
    deer.veer = clamp(off * (deer.running ? 3.4 : 1.9), -limit, limit)
    // 大きく曲がる間は、ゆっくり進む。走るときに弧が大きくふくらむと、選んだ道から外れて、木を通り抜ける
    const ease = deer.running ? clamp(1.25 - Math.abs(off) * 1.2, 0.12) : clamp(1.25 - Math.abs(off) * 0.55, 0.38)
    deer.wish = far < 0.5 ? 0 : speed * ease
    return far < 0.55
  }

  /** 草地の中の、どこか。 */
  private meadow(): Point {
    const d = between(this.random, 10.4, 14.4)
    return { x: between(this.random, -0.24, 0.2) * this.space.half(d), d }
  }

  /** 出入りする、木の間。まっすぐ歩いたときに、木からいちばん離れている所を選ぶ。 */
  private door(meadow: Point, trees: Iterable<Spot>, near: number, far: number): Point {
    const trunks = [...trees].map(({ u, d }) => ({ x: u * this.space.half(d), d }))
    let best = { x: 0, d: near }
    let most = -1
    for (let i = 0; i < DOORS; i++) {
      const d = between(this.random, near, far)
      const door = { x: (i % 2 ? 1 : -1) * between(this.random, 0.12, 0.62) * this.space.half(d), d }
      const room = Math.min(9, ...trunks.map((trunk) => distanceTo(trunk, meadow, door)))
      if (room <= most) continue
      most = room
      best = door
    }
    return best
  }
}

/** 点から、2点をつなぐ線までの長さ。 */
function distanceTo({ x, d }: Point, from: Point, to: Point): number {
  const [dx, dd] = [to.x - from.x, to.d - from.d]
  const along = clamp(((x - from.x) * dx + (d - from.d) * dd) / (dx * dx + dd * dd || 1))
  return Math.hypot(from.x + dx * along - x, from.d + dd * along - d)
}

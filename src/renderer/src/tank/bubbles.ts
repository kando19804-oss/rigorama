import type { Rgb } from '../color'
import type { Dweller, Fish } from './creature'
import { between, type Random } from './dice'
import { DEPTH, SURFACE } from './space'

export interface Bubble {
  type: 'bubble'
  x: number
  y: number
  z: number
  radius: number
  speed: number
  /** 左右に揺れる速さと、ずれ。 */
  sway: number
  offset: number
  age: number
  /** 消えた生き物の色。ふつうの泡ならnull。 */
  color: Rgb | null
}

/** 飛び込んだ所から、水面を広がる輪。 */
export interface Ripple {
  x: number
  z: number
  radius: number
  age: number
}

/** 飛び込んだときの、水しぶき。 */
export interface Drop {
  x: number
  y: number
  z: number
  vx: number
  vy: number
  age: number
}

/** 水の中を漂う、小さなちり。xは、その奥行きの幅に対する割合(-1〜1)。 */
export interface Speck {
  x: number
  y: number
  z: number
  size: number
  speed: number
  offset: number
}

export const BUBBLE_LIFE = 9
const MAX_BUBBLES = 420
const RIPPLE_LIFE = 2.6
const DROP_LIFE = 0.8
const GRAVITY = 9
const SPECKS = 80

/** 泡、輪、しぶき、ちり。生き物ではない、水の動き。 */
export class Bubbles {
  bubbles: Bubble[] = []
  ripples: Ripple[] = []
  drops: Drop[] = []
  readonly specks: Speck[]

  constructor(private readonly random: Random) {
    this.specks = Array.from({ length: SPECKS }, () => ({
      x: between(random, -1, 1),
      y: between(random, 0, SURFACE),
      z: between(random, 0, DEPTH),
      size: between(random, 1, 2.4),
      speed: between(random, 0.03, 0.12),
      offset: between(random, 0, Math.PI * 2)
    }))
  }

  clear(): void {
    this.bubbles = []
    this.ripples = []
    this.drops = []
  }

  add(x: number, y: number, z: number, radius: number, color: Rgb | null = null): void {
    if (this.bubbles.length >= MAX_BUBBLES) return
    const { random } = this
    this.bubbles.push({
      type: 'bubble',
      x,
      y,
      z,
      radius,
      speed: between(random, 0.7, 1.3) + radius * 7,
      sway: between(random, 2, 5),
      offset: between(random, 0, Math.PI * 2),
      age: 0,
      color
    })
  }

  /** 水面から飛び込んだところ。 */
  splash({ x, z, length }: Fish): void {
    const { random } = this
    this.ripples.push({ x, z, age: 0, radius: 0.4 + Math.min(3.4, length) * 0.3 })
    for (let i = 0; i < 8 + length * 9; i++) {
      const side = between(random, -0.4, 0.4) * length
      this.add(x + side, SURFACE - between(random, 0.1, 1.5), z + between(random, -0.3, 0.3), between(random, 0.03, 0.12))
    }
    for (let i = 0; i < 9; i++) {
      const [vx, vy] = [between(random, -1.6, 1.6), between(random, 1.4, 3.6)]
      this.drops.push({ x: x + between(random, -0.3, 0.3), y: SURFACE, z, vx, vy, age: 0 })
    }
  }

  /** 生き物が、泡になって消えるところ。lengthは、窓の広さに合わせた長さ。 */
  burst(dweller: Dweller, length: number): void {
    const { random } = this
    const { x, y, z, yaw, app, type } = dweller
    for (let i = 0; i < (type === 'shrimp' ? 4 : 9 + length * 8); i++) {
      const along = between(random, -0.5, 0.5) * length * Math.cos(yaw)
      const radius = between(random, 0.03, 0.05 + length * 0.03)
      this.add(x + along, y + between(random, -0.12, 0.12) * length, z, radius, app.look.color)
    }
  }

  step(seconds: number, time: number): void {
    for (const b of this.bubbles) {
      b.y += b.speed * seconds
      b.x += Math.sin(time * b.sway + b.offset) * 0.25 * seconds
      b.age += seconds
    }
    this.bubbles = this.bubbles.filter((b) => b.y < SURFACE && b.age < BUBBLE_LIFE)
    for (const r of this.ripples) r.age += seconds
    this.ripples = this.ripples.filter((r) => r.age < RIPPLE_LIFE)
    for (const d of this.drops) {
      d.age += seconds
      d.vy -= GRAVITY * seconds
      d.x += d.vx * seconds
      d.y += d.vy * seconds
    }
    this.drops = this.drops.filter((d) => d.age < DROP_LIFE && d.y > SURFACE - 0.1)
    for (const s of this.specks) {
      s.y -= s.speed * seconds
      s.x += Math.sin(time * 0.2 + s.offset) * 0.006 * seconds
      if (s.y < 0) s.y = SURFACE
    }
  }
}

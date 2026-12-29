import type { CityBuilding, CityState, CityUpdate } from '../../../shared/city'
import { clamp } from '../color'
import { easeOut, easeOutBack } from '../scene/geometry'
import {
  citySide,
  ISLAND_HALF,
  planBlocks,
  takePlot,
  type Area,
  type PlacedBlock,
  type Plot
} from './plan'

/** 使用量のすべてが1棟に入ったときの高さ。ここからの割合の平方根で、低くする。 */
const FULL_HEIGHT = 8.4
const MIN_HEIGHT = 0.035
/** 柵は、敷地を分け合うときに、このくらいの高さのビルと同じに扱う。 */
const FENCE_WEIGHT = 0.5

/** 何もない島を見せてから、街区を区切り始めるまで(秒)。 */
const BLOCKS_AFTER = 0.7
/** 手前から奥の街区まで、区切り終わるのにかける時間(秒)。 */
const BLOCKS_SPREAD = 0.45
const BLOCK_TIME = 0.6
/** ビルを生やし始める時刻と、間隔(秒)。 */
const BUILDINGS_AFTER = 1.35
const BUILDING_GAP = 0.085
/** 一度にたくさん見つかっても、この時間で出しきる(秒)。 */
const QUEUE_TIME = 6
const STOPPED_QUEUE_TIME = 1
const GROW_TIME = 0.6

/** 始まりの光の輪が出る時刻(秒)。 */
const FIRST_RING = 0.35

/** 走査の間は少し寄り、終わったら引く。 */
const CLOSE_UP = 1.2

/** 立っているビルか、柵。 */
export interface Tower {
  building: CityBuilding
  plot: Plot
  /** 画面に出す場所。敷地を分け合ったときに、なめらかに狭くする。 */
  area: Area
  block: PlacedBlock
  height: number
  bornAt: number
  /** 伸びている勢い(0〜1)。屋上の光に使う。 */
  heat: number
  /** 中のフォルダーごとに分かれた時刻。 */
  splitAt: number | null
}

export interface CityDrive {
  /** 例: C: */
  name: string
  used: number
  total: number
}

/**
 * 街の動き。届いた集計から、ビルを1棟ずつ生やして伸ばす。画面には触れない。
 * 途中を見せるかどうかで、走査の速さは変わらない。
 */
export class CityModel {
  /** 島が現れてからの時間(秒)。 */
  time = 0
  state: CityState | 'stopped' = 'scanning'
  /** 走査が終わるか、やめるかして、ビルも生えきった時刻。まだならnull。 */
  settledAt: number | null = null
  readonly side: number
  readonly towers: Tower[] = []
  blocks: PlacedBlock[] = []
  /** 画面に出す、数えた容量とファイル数。なめらかに増やす。 */
  size = 0
  files = 0
  /** いちばん高いビルに合わせて変わる、空けておく高さ。 */
  headroom = 3
  closeUp = CLOSE_UP
  /** 今、大きくなっているビル。 */
  growing: CityBuilding[] = []

  private latest: CityUpdate | null = null
  private readonly sizes = new Map<number, number>()
  private readonly standing = new Map<number, Tower>()
  private readonly queued = new Set<number>()
  private queue: CityBuilding[] = []
  private nextBirth = BUILDINGS_AFTER
  private gap = BUILDING_GAP
  private blocksAt = 0
  private readonly fullHeight: number

  constructor(readonly drive: CityDrive) {
    this.side = citySide(drive.used / drive.total)
    // 空きの多いドライブは街が狭い。高さも抑えて、ビルが針のように細く見えないようにする
    this.fullHeight = FULL_HEIGHT * Math.sqrt(this.side / (ISLAND_HALF * 2))
  }

  /** 数え終わった容量とファイル数。 */
  get counted(): { size: number; files: number } {
    return this.latest ?? { size: 0, files: 0 }
  }

  /** 光の輪が広がり始めた時刻。始まりと、結果が決まったときに出る。 */
  get rings(): number[] {
    const { settledAt, state, time } = this
    const ends = settledAt !== null && state === 'done' ? [settledAt] : []
    return [FIRST_RING, ...ends].filter((at) => at <= time)
  }

  get waiting(): number {
    return this.queue.length
  }

  receive(update: CityUpdate): void {
    if (this.state !== 'scanning') return
    this.latest = update
    if (!this.blocks.length && update.blocks.length) {
      this.blocks = planBlocks(update.blocks, this.side)
      this.blocksAt = Math.max(BLOCKS_AFTER, this.time)
      this.nextBirth = Math.max(BUILDINGS_AFTER, this.blocksAt + BUILDINGS_AFTER - BLOCKS_AFTER)
    }
    this.growing = []
    let found = false
    for (const building of update.buildings) {
      const { id, size, kind } = building
      if (size > (this.sizes.get(id) ?? 0) && kind !== 'rest') this.growing.push(building)
      this.sizes.set(id, size)
      const tower = this.standing.get(id)
      if (tower) {
        // 中身の種類が変わると姿も変わるので、屋上を光らせて替える
        if (tower.building.genre?.name !== building.genre?.name) tower.heat = 1
        tower.building = building
      }
      else if (!this.queued.has(id)) {
        this.queued.add(id)
        this.queue.push(building)
        found = true
      }
      if (building.near !== null && !tower) {
        const origin = this.standing.get(building.near)
        if (origin) origin.splitAt ??= this.time
      }
    }
    if (found) this.sortQueue(update)
    this.state = update.state
    if (update.state !== 'scanning') this.growing = []
  }

  /** 途中でやめる。もう見つかっているビルは、待たせずに出す。 */
  stop(): void {
    if (this.state !== 'scanning') return
    this.state = 'stopped'
    this.growing = []
    this.gap = Math.min(this.gap, STOPPED_QUEUE_TIME / Math.max(1, this.queue.length))
  }

  step(seconds: number): void {
    this.time += seconds
    while (this.queue.length && this.blocks.length && this.time >= this.nextBirth) {
      // 遅れを取り戻そうとして、一度に何棟も生えないようにする
      this.nextBirth = Math.max(this.nextBirth, this.time - 0.1) + this.gap
      this.raise(this.queue.shift()!)
    }
    if (!this.queue.length) this.gap = BUILDING_GAP
    for (const t of this.towers) {
      const { area, plot } = t
      const move = 1 - Math.exp(-seconds * 6)
      for (const key of ['x', 'z', 'width', 'depth'] as const) area[key] += (plot[key] - area[key]) * move
      const rest = this.goal(t) - t.height
      t.height += rest * (1 - Math.exp(-seconds * 4.5))
      t.heat = Math.max(t.heat - seconds * 0.9, rest > 0.03 ? 0.75 : 0)
    }
    const { size, files } = this.counted
    const follow = 1 - Math.exp(-seconds * 9)
    this.size += (size - this.size) * follow
    this.files += (files - this.files) * follow
    if (this.settledAt === null && this.isSettling()) this.settle()

    const scanning = this.settledAt === null
    const tallest = this.towers.reduce((max, t) => Math.max(max, t.height), 1.6)
    const headroom = scanning ? Math.max(2.6, tallest) : tallest
    this.headroom += (headroom - this.headroom) * (1 - Math.exp(-seconds * (scanning ? 0.6 : 1.6)))
    const closeUp = scanning ? CLOSE_UP - 0.08 * Math.min(1, size / this.drive.used) : 1
    this.closeUp += (closeUp - this.closeUp) * (1 - Math.exp(-seconds * (scanning ? 0.8 : 1.5)))
  }

  /** 途中の動きを見せない。走査の間は数字だけを進め、終わったら、できあがった街を出す。 */
  stepStill(): void {
    if (this.state === 'scanning') {
      this.size = this.counted.size
      this.files = this.counted.files
      return
    }
    if (this.settledAt !== null && !this.queue.length) return
    this.time = Math.max(this.time, this.blocksAt) + 60 // どの動きも、とうに終わったことにする
    for (const building of this.queue.splice(0)) this.raise(building, 0)
    for (const t of this.towers) {
      t.height = this.goal(t)
      t.area = { ...t.plot }
      t.heat = 0
      t.splitAt = null
    }
    this.headroom = this.towers.reduce((max, t) => Math.max(max, t.height), 1.6)
    this.closeUp = 1
    this.settle()
  }

  /** 街区が区切られていく進み具合(0〜1)。 */
  shownBlock({ x, z }: PlacedBlock): number {
    if (!this.blocks.length) return 0
    const wait = ((x + z + this.side) / (2 * this.side)) * BLOCKS_SPREAD
    return easeOut((this.time - this.blocksAt - wait) / BLOCK_TIME)
  }

  /** 生えてくる動きも含めた、今の高さ。 */
  shownHeight(t: Tower): number {
    return t.height * easeOutBack((this.time - t.bornAt) / GROW_TIME)
  }

  heightOf(size: number): number {
    if (size <= 0) return 0
    return Math.max(MIN_HEIGHT, this.fullHeight * Math.sqrt(clamp(size / this.drive.used)))
  }

  private goal({ building }: Tower): number {
    return building.kind === 'locked' ? 0 : this.heightOf(building.size)
  }

  /** 島の端から波のように生やす。柵と「その他」は、ビルの後にする。 */
  private sortQueue(update: CityUpdate): void {
    const places = new Map(this.blocks.map((b) => [b.block.id, b.x + b.z]))
    const latest = new Map(update.buildings.map((b) => [b.id, b]))
    const order = (b: CityBuilding): number => places.get(b.block) ?? 0
    const last = ({ kind }: CityBuilding): number => (kind === 'rest' ? 2 : kind === 'locked' ? 1 : 0)
    this.queue = this.queue
      .map((b) => latest.get(b.id) ?? b)
      .sort((a, b) => last(a) - last(b) || order(a) - order(b))
    this.gap = Math.min(this.gap, QUEUE_TIME / this.queue.length) // 見つかり続けても、遅くしない
  }

  private raise(queued: CityBuilding, bornAt = this.time): void {
    const building = this.latest?.buildings.find((b) => b.id === queued.id) ?? queued
    const block = this.blocks.find((b) => b.block.id === building.block)
    if (!block) return
    const near = building.near === null ? null : (this.standing.get(building.near)?.plot ?? null)
    const heightOf = (id: number): number => {
      const other = this.standing.get(id)
      return !other || other.building.kind === 'locked' ? FENCE_WEIGHT : this.goal(other)
    }
    const plot = takePlot(block, building.id, near, building.kind === 'rest', heightOf)
    const { x, z, width, depth } = plot
    const area = { x, z, width, depth }
    const tower: Tower = { building, plot, area, block, height: 0, bornAt, heat: 1, splitAt: null }
    this.standing.set(building.id, tower)
    this.towers.push(tower)
  }

  private isSettling(): boolean {
    if (this.state === 'scanning' || this.queue.length || this.time < BUILDINGS_AFTER) return false
    return this.towers.every((t) => this.time > t.bornAt + GROW_TIME && this.goal(t) - t.height < 0.04)
  }

  private settle(): void {
    this.settledAt = this.time
    const { size, files } = this.counted
    this.size = size
    this.files = files
  }
}

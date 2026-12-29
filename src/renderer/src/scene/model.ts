import { KIND_LABELS, LAYERS, type Device, type Network } from '../../../shared/network'
import { easeInOut } from './geometry'

/** 走査の輪が広がる速さ(床の長さ/秒)。 */
export const SCAN_SPEED = 3
/** カメラが回り込み終わるまでの長さ(秒)。 */
export const INTRO_END = 7.7

/** 階層が変わった機器が、移動にかける時間(秒)。 */
const MOVE_SECONDS = 0.9
/** 機器が出る前に、ケーブルが伸びてくる時間(秒)。 */
const CABLE_LEAD = 0.5
/** まとめて見つかった機器を、1台ずつ見せる間隔(秒)。 */
const APPEAR_GAP = 0.14
/** 一度に多く見つかっても、この時間(秒)のうちに出し終える。 */
const MAX_BACKLOG = 4

/** 機器が出てから、名前まで見えるようになるまでの時間(秒)。 */
const APPEAR_SECONDS = 1.6
/** 動きを減らす設定のときに描く時刻(秒)。演出がこれより遅く終わるときは、終わりに余裕を足した時刻にする。 */
const SETTLED_TIME = 99
const SETTLED_MARGIN = 10

/** 動画の中で、最初と最後の機器が出る時刻(秒)。 */
const VIDEO_BUILD_START = 1
const VIDEO_BUILD_END = 6.2

/** 自分のPCが出る時刻(秒)。カメラがPCから引いてくるので、図には初めからある。 */
const SELF_AT = -9

interface Timeline {
  /** 階層ごとに床が見え始める時刻(秒)。 */
  floorShown: readonly number[]
  /** 階層ごとに走査が始まる時刻(秒)。 */
  floorStart: readonly number[]
  /** 走査の輪を繰り返す間隔(秒)。1回だけならnull。 */
  ringPeriod: number | null
}

const SAMPLE_TIMELINE: Timeline = {
  floorShown: [1.7, 0.2, 3.4],
  floorStart: [2.2, 1.5, 3.9],
  ringPeriod: null
}
const SCAN_TIMELINE: Timeline = {
  floorShown: [0.7, 0.2, 0.2],
  floorStart: [1, 1.4, 1.8],
  ringPeriod: 2.8
}

/** 図の中での位置と大きさ。 */
export interface Pose {
  x: number
  z: number
  /** 0=出入口、1=有線、2=無線。移動中は間の値になる。 */
  level: number
  width: number
  height: number
  depth: number
}

export interface SceneNode {
  device: Device
  /** 名前を隠すときの呼び名。例: スマホ 2 */
  alias: string
  /** 出現する時刻(秒)。 */
  appearAt: number
  upstream: SceneNode | null
  /** 今の位置。 */
  pose: Pose
  from: Pose
  to: Pose
  movedAt: number
}

export class SceneModel {
  nodes: SceneNode[] = []
  private byId = new Map<string, SceneNode>()
  private scanEndedAt = Infinity
  private lastAppearAt = 0
  private lastMovedAt = 0

  private constructor(readonly timeline: Timeline) {}

  /** すべて分かっているデータを、決まった順に組み上げる。 */
  static forSample(network: Network): SceneModel {
    const model = new SceneModel(SAMPLE_TIMELINE)
    model.setDevices(network.devices, (device) => {
      if (device.isSelf) return SELF_AT
      const start = SAMPLE_TIMELINE.floorStart[LAYERS.indexOf(device.layer)]!
      return device.foundAt ?? start + Math.hypot(device.position.x, device.position.z) / SCAN_SPEED
    })
    return model
  }

  /** 空の図から始め、自分のPCと、見つかった機器をupdateで足していく。 */
  static forScan(): SceneModel {
    return new SceneModel(SCAN_TIMELINE)
  }

  /** スキャンの途中経過を反映する。新しい機器は順に出し、変わった機器は動かす。 */
  update(network: Network, time: number): void {
    this.advance(time)
    const added = network.devices.filter((d) => !this.byId.has(d.id) && !d.isSelf).length
    // 前の分がまだ出きっていなければ、残りの時間に収まるように間隔を詰める
    const waiting = Math.max(0, this.lastAppearAt - time)
    const gap = Math.min(APPEAR_GAP, Math.max(0, MAX_BACKLOG - waiting) / Math.max(1, added))
    let next = Math.max(time + CABLE_LEAD, this.lastAppearAt + gap)
    this.setDevices(
      network.devices,
      (device) => {
        if (device.isSelf) return SELF_AT
        const at = next
        next += gap
        return at
      },
      time
    )
  }

  endScan(time: number): void {
    this.scanEndedAt = time
  }

  /**
   * 10秒の動画に収まるように、出現の時刻を詰めた写しを作る。見つかった順番は変えない。
   * 実際のスキャンは10秒ほどかかるので、そのままでは組み上がったところを見せる時間がない。
   */
  forVideo(): SceneModel {
    const model = new SceneModel(this.timeline)
    const order = this.nodes
      .filter((n) => !n.device.isSelf)
      .sort((a, b) => a.appearAt - b.appearAt)
    const retime = this.timeline.ringPeriod !== null
    const gap = Math.min(0.5, (VIDEO_BUILD_END - VIDEO_BUILD_START) / Math.max(1, order.length - 1))
    const times = new Map(
      order.map((n, i) => [n.device.id, retime ? VIDEO_BUILD_START + i * gap : n.appearAt])
    )
    model.setDevices(
      this.nodes.map((n) => n.device),
      (device) => times.get(device.id) ?? SELF_AT
    )
    if (retime) model.scanEndedAt = model.lastAppearAt
    return model
  }

  /** 移動の途中にある機器を、その時刻の位置まで進める。 */
  advance(time: number): void {
    for (const n of this.nodes) {
      if (n.from === n.to) continue
      const ratio = easeInOut((time - n.movedAt) / MOVE_SECONDS)
      if (ratio >= 1) n.from = n.to
      n.pose = ratio >= 1 ? n.to : mixPose(n.from, n.to, ratio)
    }
  }

  /**
   * もう一度最初から見せる準備をする。移動は終わったことにし、スキャンの後で足した機器は、
   * スキャンで見つかった機器に続けて出す。
   */
  rewind(): void {
    let last = 0
    for (const n of [...this.nodes].sort((a, b) => a.appearAt - b.appearAt)) {
      n.pose = n.from = n.to
      n.appearAt = Math.min(n.appearAt, Math.max(this.scanEndedAt, last + APPEAR_GAP))
      last = n.appearAt
    }
    this.lastAppearAt = last
    this.lastMovedAt = 0
  }

  /** ここまでに決まった演出が、すべて終わっている時刻(秒)。動きを減らす設定のときに描く。 */
  get settledTime(): number {
    const scanEnd = Number.isFinite(this.scanEndedAt) ? this.scanEndedAt : 0
    const last = Math.max(scanEnd, this.lastAppearAt, this.lastMovedAt)
    return Math.max(SETTLED_TIME, last + SETTLED_MARGIN)
  }

  /** 演出なしで、すぐにその位置へ動かす。ドラッグ中に使う。 */
  place(node: SceneNode, pose: Pose): void {
    node.pose = node.from = node.to = pose
  }

  get(id: string | null): SceneNode | null {
    return id === null ? null : (this.byId.get(id) ?? null)
  }

  /** 機器が見つかっていく演出の途中か。 */
  isBuilding(time: number): boolean {
    if (this.timeline.ringPeriod === null) return time < INTRO_END - 0.8
    return time < Math.max(this.scanEndedAt, this.lastAppearAt + APPEAR_SECONDS)
  }

  /** 演出がすべて終わって、図が落ち着いたか。 */
  isSettled(time: number): boolean {
    const end =
      this.timeline.ringPeriod === null
        ? INTRO_END
        : Math.max(this.scanEndedAt, this.lastAppearAt + APPEAR_SECONDS)
    return time > end
  }

  /** このアプリを動かしているPC。 */
  self(): SceneNode | null {
    return this.nodes.find((n) => n.device.isSelf) ?? null
  }

  /** 走査の輪の、床の中心からの半径。出ていなければnull。 */
  ringRadius(floor: number, time: number): number | null {
    const { floorStart, ringPeriod } = this.timeline
    const elapsed = time - floorStart[floor]!
    const cycle = ringPeriod === null ? 0 : Math.max(0, Math.floor(elapsed / ringPeriod))
    const cycleStart = cycle * (ringPeriod ?? 0)
    if (floorStart[floor]! + cycleStart > this.scanEndedAt) return null
    const radius = (elapsed - cycleStart) * SCAN_SPEED
    return radius > 0 && radius < 7 ? radius : null
  }

  /**
   * いちばん新しい走査の輪が、出た時刻。まだならnull。
   * 輪は階ごとに少しずれて出るので、1周のうちの1つ目だけを数える。
   */
  ringStartedAt(time: number): number | null {
    const { floorStart, ringPeriod } = this.timeline
    const first = Math.min(...floorStart)
    const elapsed = Math.min(time, this.scanEndedAt) - first
    if (elapsed < 0) return null
    return first + (ringPeriod === null ? 0 : Math.floor(elapsed / ringPeriod) * ringPeriod)
  }

  private setDevices(
    devices: readonly Device[],
    appearAt: (device: Device) => number,
    time = 0
  ): void {
    const kindCount = new Map<string, number>()
    this.nodes = devices.map((device) => {
      const n = (kindCount.get(device.kind) ?? 0) + 1
      kindCount.set(device.kind, n)
      const alias = isExternal(device) ? 'インターネット' : `${KIND_LABELS[device.kind]} ${n}`
      const target = poseOf(device)
      const known = this.byId.get(device.id)
      if (!known) {
        const at = appearAt(device)
        this.lastAppearAt = Math.max(this.lastAppearAt, at)
        const pose = { pose: target, from: target, to: target, movedAt: 0 }
        return { device, alias, appearAt: at, upstream: null, ...pose }
      }
      known.device = device
      known.alias = alias
      if (!samePose(known.to, target)) {
        known.to = target
        if (time < known.appearAt) known.pose = known.from = target // まだ見えていない
        else {
          known.from = known.pose
          known.movedAt = this.lastMovedAt = time
        }
      }
      return known
    })
    this.byId = new Map(this.nodes.map((n) => [n.device.id, n]))
    for (const n of this.nodes) n.upstream = this.get(n.device.parent)
  }
}

function poseOf({ layer, position, size }: Device): Pose {
  return { ...position, level: LAYERS.indexOf(layer), ...size }
}

const POSE_KEYS = ['x', 'z', 'level', 'width', 'height', 'depth'] as const

const samePose = (a: Pose, b: Pose): boolean => POSE_KEYS.every((k) => a[k] === b[k])

function mixPose(from: Pose, to: Pose, ratio: number): Pose {
  const mixed = { ...to }
  for (const k of POSE_KEYS) mixed[k] = from[k] + (to[k] - from[k]) * ratio
  return mixed
}

/** 自宅の機器ではないもの。 */
export function isExternal(device: Device): boolean {
  return device.kind === 'internet'
}

/** 検出した機器として数えるか。手で追加したものは数えない。 */
export function isDetected(device: Device): boolean {
  return !isExternal(device) && !device.added
}

/** その機器から最上流までの経路。自分を先頭に含む。 */
export function pathToTop(node: SceneNode): SceneNode[] {
  const path: SceneNode[] = []
  for (let cur: SceneNode | null = node; cur; cur = cur.upstream) path.push(cur)
  return path
}

import { LAYERS } from '../../shared/network'
import type { DeviceEdit } from '../../shared/saved'
import { FLOOR_HALF, floorHeight } from './scene/geometry'
import { isExternal, pathToTop, type Pose, type SceneNode } from './scene/model'
import type { SceneView } from './scene/view'

/** 箱が床からはみ出さないように、端から少し内側までにする。 */
const LIMIT = FLOOR_HALF - 0.4

/** 別の階の機器が画面上で近くに見えていても、箱の真上に来るまではつながない。 */
const CONNECT_REACH = 0.6

/** 機器をつかんで動かしている間の処理。 */
export class DeviceDrag {
  private readonly original: Pose
  /** つかんだ場所と、機器の足元とのずれ(ピクセル)。 */
  private readonly offset: [x: number, y: number]
  private result: DeviceEdit | null = null

  private constructor(
    private readonly view: SceneView,
    private readonly node: SceneNode,
    x: number,
    y: number
  ) {
    this.original = node.pose
    const { camera } = view
    const foot = camera.project([
      node.pose.x,
      floorHeight(node.pose.level, camera.gap),
      node.pose.z
    ])
    this.offset = [foot[0] - x, foot[1] - y]
  }

  get id(): string {
    return this.node.device.id
  }

  /** その場所に、動かせる機器がなければnull。 */
  static start(view: SceneView, x: number, y: number): DeviceDrag | null {
    const node = view.nodeAt(x, y)
    return node && !isExternal(node.device) ? new DeviceDrag(view, node, x, y) : null
  }

  move(x: number, y: number): void {
    const { view, node } = this
    // 自分より下流の機器につなぐと輪になるので、相手にしない
    const over = view.nodeAt(x, y, (n) => !pathToTop(n).includes(node), CONNECT_REACH)
    view.dropTargetId = over?.device.id ?? null

    const place = this.floorPoint(x + this.offset[0], y + this.offset[1])
    view.place(node, { ...node.pose, ...place })
    this.result = over
      ? { parent: over.device.id }
      : { layer: LAYERS[place.level]!, position: { x: place.x, z: place.z } }
  }

  /** 手を離したときの、直す内容。動かしていなければnull。 */
  drop(): DeviceEdit | null {
    this.view.dropTargetId = null
    return this.result
  }

  cancel(): void {
    this.view.dropTargetId = null
    this.view.place(this.node, this.original)
  }

  /** 今の階の床から外れ、別の階の床の上に来たら、その階へ移す。 */
  private floorPoint(x: number, y: number): { x: number; z: number; level: number } {
    const { camera } = this.view
    const current = Math.round(this.node.pose.level)
    const levels = LAYERS.map((_, level) => level).sort(
      (a, b) => Math.abs(a - current) - Math.abs(b - current)
    )
    const pointOn = (level: number): { x: number; z: number; level: number } => ({
      ...camera.unproject(x, y, floorHeight(level, camera.gap)),
      level
    })
    const inside = levels
      .map(pointOn)
      .find((p) => Math.abs(p.x) <= FLOOR_HALF && Math.abs(p.z) <= FLOOR_HALF)
    const point = inside ?? pointOn(current)
    const clamp = (v: number): number => Math.max(-LIMIT, Math.min(LIMIT, v))
    return { x: clamp(point.x), z: clamp(point.z), level: point.level }
  }
}

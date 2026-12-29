import { mix, rgba, type Rgb } from '../color'
import { Camera, type Margins, type Projected } from './camera'
import {
  cableRoute,
  easeOut,
  easeOutBack,
  FLOOR_HALF,
  floorHeight,
  partialPath,
  type Vec3
} from './geometry'
import {
  INTRO_END,
  isDetected,
  pathToTop,
  type Pose,
  type SceneModel,
  type SceneNode
} from './model'
import { Painter } from './painter'
import { corners, drawShape } from './shapes'

const FLOORS: readonly { label: string; color: Rgb }[] = [
  { label: '出入口', color: [255, 255, 255] },
  { label: '有線', color: [98, 222, 240] },
  { label: '無線', color: [255, 150, 120] }
]
const HIGHLIGHT: Rgb = [255, 106, 85]
/** 「知っている」にしていない機器の印。警告に見えないように、赤は使わない。 */
const NEW_COLOR: Rgb = [255, 209, 102]
export const FONT = '"IBM Plex Sans JP",sans-serif'
const MASKED_IP = '•••.•••.•.•••'
/** 推測した接続を描く点線の、線と隙間の長さ。 */
const GUESSED_DASH = [5, 7]

interface HitArea {
  id: string
  x: number
  y: number
  radius: number
}

/** 階層の色。移動中は、前後の階層の色を混ぜる。光の画像を作りすぎないよう、8段階にする。 */
function levelColor(level: number): Rgb {
  const lower = Math.floor(level)
  const from = FLOORS[lower]!.color
  const to = FLOORS[Math.ceil(level)]!.color
  const ratio = Math.round((level - lower) * 8) / 8
  return mix(from, to, ratio)
}

/** 選んだ機器や、見つかった機器の説明。 */
export interface Description {
  title: string
  detail: string
  /** 選んだ機器からインターネットまでの、機器の名前。 */
  route: string[]
}

export class SceneView {
  readonly camera = new Camera()
  /** 名前とIPを隠すか。 */
  masked = false
  /** 新しい機器の印と、自分のPCの光の輪を出すか。 */
  showMarks = true
  /** 自分のPCの色。稼働状況に合わせて変わる。 */
  selfColor: Rgb = [98, 214, 240]
  selectedId: string | null = null
  /** ドラッグ中に、手を離すとつながる相手。 */
  dropTargetId: string | null = null

  private readonly g: CanvasRenderingContext2D
  private readonly painter: Painter
  private hitAreas: HitArea[] = []
  private diving = false

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private model: SceneModel
  ) {
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Canvas 2Dを使えない')
    this.g = context
    this.painter = new Painter(context, this.camera)
  }

  /** 別の図に差し替える。 */
  show(model: SceneModel): void {
    this.model = model
    this.selectedId = null
  }

  /** ratioは、1ピクセル分を何ピクセルの細かさで描くか。 */
  resize(width: number, height: number, ratio: number, margins?: Margins): void {
    this.canvas.width = width * ratio
    this.canvas.height = height * ratio
    this.g.setTransform(ratio, 0, 0, ratio, 0, 0)
    this.camera.resize(width, height, margins)
  }

  /**
   * timeはスキャン開始からの秒。signalsがfalseなら、流れる信号を描かない。
   * diveは、自分のPCの中へ寄っていく進み具合(0〜1)。
   */
  draw(time: number, signals: boolean, dive = 0): void {
    const { g, camera } = this
    this.model.advance(time)
    this.diving = dive > 0
    camera.update(easeOut(time / INTRO_END), dive, this.selfCenter())
    this.drawBackground()
    this.hitAreas = []

    const selected = this.selected()
    const route = selected ? new Set(pathToTop(selected)) : null
    g.lineCap = g.lineJoin = 'round'
    // 下の階から順に重ねる
    for (let floor = FLOORS.length - 1; floor >= 0; floor--) {
      this.drawFloor(floor, time, signals)
      const nodes = this.model.nodes.filter((n) => Math.ceil(n.pose.level) === floor)
      for (const n of nodes) this.drawCable(n, time, route, signals)
      const depth = (n: SceneNode): number => camera.project([n.pose.x, 0, n.pose.z])[2]
      nodes.sort((a, b) => depth(a) - depth(b))
      for (const n of nodes) this.drawBox(n, time, route, signals)
    }
    if (dive < 0.04) this.drawLabels(time, route)
  }

  private selfCenter(): Vec3 {
    const pose = this.model.self()?.pose
    if (!pose) return [0, 0, 0]
    return [pose.x, floorHeight(pose.level, this.camera.gap) + pose.height / 2, pose.z]
  }

  /** 稼働状況で色が変わる、自分のPCだけは特別な色にする。 */
  private baseColor(n: SceneNode): Rgb {
    return n.device.isSelf ? this.selfColor : levelColor(n.pose.level)
  }

  /** 画面上の位置にある機器を選ぶ。同じ機器か、何もない場所なら選択を解除する。 */
  selectAt(x: number, y: number): void {
    const id = this.nodeAt(x, y)?.device.id ?? null
    this.selectedId = id === this.selectedId ? null : id
  }

  /** 画面上の位置に、いちばん近い機器。reachは、押しやすくするための余白をどれだけ残すか(1で全部)。 */
  nodeAt(
    x: number,
    y: number,
    accept: (n: SceneNode) => boolean = () => true,
    reach = 1
  ): SceneNode | null {
    let nearest: SceneNode | null = null
    let shortest = Infinity
    for (const area of this.hitAreas) {
      const distance = Math.hypot(area.x - x, area.y - y)
      if (distance >= area.radius * reach || distance >= shortest) continue
      const node = this.model.get(area.id)
      if (!node || !accept(node)) continue
      nearest = node
      shortest = distance
    }
    return nearest
  }

  /** 手を離すとつながる相手の名前。いなければnull。 */
  dropTargetName(): string | null {
    const target = this.model.get(this.dropTargetId)
    return target && this.displayName(target)
  }

  place(node: SceneNode, pose: Pose): void {
    this.model.place(node, pose)
  }

  foundCount(time: number): number {
    return this.model.nodes.filter((n) => isDetected(n.device) && n.appearAt <= time).length
  }

  /** 画面下の説明。操作の案内だけを出すときはnull。 */
  describe(time: number): Description | null {
    const selected = this.selected()
    if (selected) {
      const path = pathToTop(selected)
      const { ip, link } = selected.device
      return {
        title: this.displayName(selected),
        detail: ip ? [this.displayIp(selected), link].filter(Boolean).join('　') : '',
        route: path.length > 1 ? path.map((n) => this.displayName(n)) : []
      }
    }
    if (!this.model.isBuilding(time)) return null
    let latest: SceneNode | null = null
    for (const n of this.model.nodes) {
      if (n.appearAt > time || !n.device.ip || n.device.isSelf) continue
      if (!latest || n.appearAt >= latest.appearAt) latest = n
    }
    return latest
      ? { title: `${this.displayName(latest)}を発見`, detail: this.displayIp(latest), route: [] }
      : { title: 'スキャンを開始', detail: '', route: [] }
  }

  selected(): SceneNode | null {
    return this.model.get(this.selectedId)
  }

  private marksAsNew(n: SceneNode): boolean {
    return this.showMarks && n.device.isNew === true
  }

  private displayName(n: SceneNode): string {
    return this.masked ? n.alias : n.device.name
  }

  private displayIp(n: SceneNode): string {
    return this.masked ? 'IPは非表示' : n.device.ip
  }

  private drawBackground(): void {
    const { g } = this
    const { width, height } = this.camera
    const [x, y] = [width / 2, height * 0.5]
    const gradient = g.createRadialGradient(x, y, 0, x, y, Math.max(width, height) * 0.7)
    gradient.addColorStop(0, '#10313a')
    gradient.addColorStop(1, '#07151a')
    g.fillStyle = gradient
    g.fillRect(0, 0, width, height)
  }

  private drawFloor(floor: number, time: number, signals: boolean): void {
    const { g, camera, painter } = this
    const alpha = easeOut((time - this.model.timeline.floorShown[floor]!) / 0.8)
    if (!alpha) return
    const { label, color } = FLOORS[floor]!
    const y = floorHeight(floor, camera.gap)
    const q = FLOOR_HALF
    const outline = corners(q, q).map(([x, z]) => camera.project([x, y, z]))

    painter.polygon(outline, rgba([14, 44, 53], 0.38 * alpha), rgba(color, 0.45 * alpha))
    for (let i = -3; i <= 3; i++) {
      const e = i * 1.2
      painter.line([[e, y, -q], [e, y, q]], rgba(color, 0.07 * alpha), 1)
      painter.line([[-q, y, e], [q, y, e]], rgba(color, 0.07 * alpha), 1)
    }

    const radius = signals ? this.model.ringRadius(floor, time) : null
    if (radius !== null) this.drawScanRing(outline, y, radius, color)

    // 階層名は、画面でいちばん左にある角に置く
    const corner = [...outline].sort((a, b) => a[0] - b[0])[0]!
    g.font = `600 14px ${FONT}`
    g.fillStyle = rgba(color, 0.9 * alpha)
    g.textAlign = 'left'
    g.fillText(label, Math.max(camera.left + 12, corner[0]), corner[1] + 24)
  }

  /** 床の中心から広がる走査の輪。後ろに尾を引く。 */
  private drawScanRing(outline: Projected[], y: number, radius: number, color: Rgb): void {
    const { g, camera, painter } = this
    const fade = 1 - radius / 7
    const [cx, cy] = camera.project([0, y, 0])
    g.save()
    painter.trace(outline)
    g.clip()
    for (let i = 0; i < 7; i++) {
      const r = radius - i * 0.14
      if (r <= 0) continue
      g.strokeStyle = rgba(color, (1 - i / 7) * fade * 0.95)
      g.lineWidth = i ? camera.baseScale * 0.12 : 2.5
      g.beginPath()
      g.ellipse(cx, cy, r * camera.scale, r * camera.scale * camera.tilt, 0, 0, 7)
      g.stroke()
    }
    g.restore()
  }

  private drawCable(
    n: SceneNode,
    time: number,
    route: Set<SceneNode> | null,
    signals: boolean
  ): void {
    if (!n.upstream) return
    const { painter } = this
    const { upstream } = n
    const grown = easeOut((time - Math.max(n.appearAt, upstream.appearAt) + 0.75) / 0.75)
    if (grown <= 0) return
    const active = !route || route.has(n)
    const color = route && active ? HIGHLIGHT : levelColor(n.pose.level)
    const path = cableRoute(n.pose, upstream.pose, this.camera.gap)
    // 先に出ている機器の側から伸ばす
    const fromBelow = upstream.appearAt > n.appearAt
    const visible = partialPath(fromBelow ? path.toReversed() : path, grown)

    if (!active) {
      painter.line(visible, rgba(color, 0.14), 1)
      return
    }
    painter.line(visible, rgba(color, 0.16), 7)
    if (!n.device.confirmed) this.g.setLineDash(GUESSED_DASH)
    painter.line(visible, rgba(color, 0.85), route ? 2.6 : 1.6)
    this.g.setLineDash([])
    if (grown < 1 || !signals) return

    // 上りと下りの信号を1つずつ流す。機器ごとに位置をずらす
    for (let i = 0; i < 2; i++) {
      let v = (time * 0.32 + i * 0.5 + n.pose.x * 0.17 + n.pose.z * 0.09) % 1
      if (v < 0) v += 1
      if (i) v = 1 - v
      const at = partialPath(path, v).at(-1)!
      painter.glow(this.camera.project(at), color, route ? 13 : 9, 1)
    }
  }

  private drawBox(
    n: SceneNode,
    time: number,
    route: Set<SceneNode> | null,
    signals: boolean
  ): void {
    const { g, camera, painter } = this
    const grown = easeOutBack((time - n.appearAt) / 0.55)
    if (grown <= 0) return
    const { x, z, width, depth } = n.pose
    const y = floorHeight(n.pose.level, camera.gap)
    const height = n.pose.height * grown
    const isDropTarget = n.device.id === this.dropTargetId
    const active = !route || route.has(n) || isDropTarget
    const color = isDropTarget || (route && active) ? HIGHLIGHT : this.baseColor(n)
    const alpha = active ? 1 : 0.28

    const base = camera.project([x, y, z])
    // 中へ入れることを知らせる、自分のPCの光の輪
    const invites = n.device.isSelf && this.showMarks && signals && !route && !this.diving
    if (invites && this.model.isSettled(time)) {
      const pulse = (time * 0.6) % 1
      this.drawRing(base, 0.8 + pulse * 1.1, color, (1 - pulse) * 0.9)
    }
    painter.glow(base, color, (width + 0.9) * camera.scale, 0.32 * alpha)
    const reach = Math.max(width, depth) / 2 + 0.2
    if (isDropTarget) this.drawRing(base, reach + 0.15, HIGHLIGHT, 1)
    else if (this.marksAsNew(n)) {
      const pulse = signals ? (time * 0.6) % 1 : 0.3
      this.drawRing(base, reach + pulse * 0.5, NEW_COLOR, (1 - pulse) * alpha)
    }

    g.globalAlpha = alpha
    drawShape(painter, n.device.kind, { x, y, z, width, height, depth }, color, time)
    g.globalAlpha = 1

    // 見つかった瞬間の光
    const flash = 1 - (time - n.appearAt) / 0.9
    if (flash > 0 && flash < 1) {
      const center = camera.project([x, y + height / 2, z])
      painter.glow(center, color, (1.2 + (1 - flash) * 2) * camera.scale, flash)
    }

    const topCenter = camera.project([x, y + height, z])
    this.hitAreas.push({
      id: n.device.id,
      x: base[0],
      y: (base[1] + topCenter[1]) / 2,
      radius: Math.max(24, width * camera.scale * 0.7)
    })
  }

  /** 機器の足元を囲む輪。 */
  private drawRing([x, y]: Projected, radius: number, color: Rgb, alpha: number): void {
    const { g, camera } = this
    const r = radius * camera.scale
    g.strokeStyle = rgba(color, alpha)
    g.lineWidth = 2
    g.beginPath()
    g.ellipse(x, y, r, r * camera.tilt, 0, 0, Math.PI * 2)
    g.stroke()
  }

  /** 重なる名前は、優先度の低いほうを省く。 */
  private drawLabels(time: number, route: Set<SceneNode> | null): void {
    const { g, camera } = this
    const { width, height, narrow, margins } = camera
    const fontSize = narrow ? 13 : 14
    const nameFont = `600 ${fontSize}px ${FONT}`
    const ipFont = `400 ${fontSize - 1}px ${FONT}`
    const selected = this.selected()
    const justFound = (n: SceneNode): boolean => time - n.appearAt < 1.1

    const order = this.model.nodes
      .filter((n) => time > n.appearAt + 0.15)
      .sort(
        (a, b) =>
          Number(b === selected) - Number(a === selected) ||
          Number(justFound(b)) - Number(justFound(a)) ||
          a.device.labelPriority - b.device.labelPriority
      )

    const used: [left: number, top: number, right: number, bottom: number][] = []
    for (const n of order) {
      if (route && !route.has(n)) continue
      if (narrow && n.device.labelPriority > 4 && !route && !justFound(n)) continue

      const y = floorHeight(n.pose.level, camera.gap) + n.pose.height
      const anchor = camera.project([n.pose.x, y, n.pose.z])
      const name = this.displayName(n)
      const ip = n.device.ip && (this.masked ? MASKED_IP : n.device.ip)
      g.font = nameFont
      const isNew = this.marksAsNew(n)
      const tagWidth = isNew ? fontSize + 10 : 0
      let textWidth = g.measureText(name).width + tagWidth
      g.font = ipFont
      if (ip) textWidth = Math.max(textWidth, g.measureText(ip).width)

      const boxHeight = ip ? fontSize * 2 + 8 : fontSize + 8
      const x = Math.max(camera.left + 8, Math.min(width - textWidth - 8, anchor[0] - textWidth / 2))
      const top = anchor[1] - boxHeight - 13
      const [left, right, bottom] = [x - 4, x + textWidth + 4, top + boxHeight]
      const overlaps = used.some((u) => left < u[2] && right > u[0] && top < u[3] && bottom > u[1])
      // 見出しと操作部にも重ねない
      const lowest = height - margins.labelBottom - camera.foot
      if (top < margins.labelTop || bottom > lowest || overlaps) continue
      used.push([left, top, right, bottom])

      g.globalAlpha = easeOut((time - n.appearAt - 0.15) / 0.4)
      g.fillStyle = 'rgba(5,17,21,.74)'
      g.fillRect(left, top, right - left, bottom - top)
      g.strokeStyle = rgba(isNew ? NEW_COLOR : levelColor(n.pose.level), 0.6)
      g.lineWidth = 1
      g.beginPath()
      g.moveTo(anchor[0], bottom)
      g.lineTo(anchor[0], anchor[1] - 1)
      g.stroke()
      g.textAlign = 'left'
      g.font = nameFont
      if (tagWidth) {
        g.fillStyle = rgba(NEW_COLOR, 1)
        g.fillRect(x, top + 3, fontSize + 4, fontSize + 1)
        g.fillStyle = '#1d1503'
        g.fillText('新', x + 2, top + fontSize + 1)
      }
      g.fillStyle = '#eefaf9'
      g.fillText(name, x + tagWidth, top + fontSize + 1)
      if (ip) {
        g.fillStyle = '#a9c9ce'
        g.font = ipFont
        g.fillText(ip, x, top + fontSize * 2 + 3)
      }
      g.globalAlpha = 1
    }
  }
}

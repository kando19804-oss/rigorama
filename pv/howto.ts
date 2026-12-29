/** 2本目のPV(使い方)の絵。直す処理も、アプリのものをそのまま動かす。写すのは架空のデータだけ。 */
import sampleData from '../data/sample-network.json'
import { clamp, rgba } from '../src/renderer/src/color'
import { ICE } from '../src/renderer/src/pc/heat'
import { SamplePc } from '../src/renderer/src/pc/model'
import { PcView } from '../src/renderer/src/pc/view'
import { easeInOut, easeOut, floorHeight, type Vec3 } from '../src/renderer/src/scene/geometry'
import { INTRO_END, type Pose, type SceneNode } from '../src/renderer/src/scene/model'
import { SceneView } from '../src/renderer/src/scene/view'
import { HomeSession } from '../src/renderer/src/session'
import { KIND_LABELS, parseNetwork, type Device, type DeviceKind } from '../src/shared/network'
import { DEFAULT_CASE, type CaseConfig } from '../src/shared/pc'
import { emptySaved, type SavedNetwork } from '../src/shared/saved'
import { SELF_ID, type ScannedDevice } from '../src/shared/scan-result'
import {
  BEAT,
  CHANGES,
  DRAG_AT,
  DROP_AT,
  EDIT_AT,
  FPS,
  GRAB_AT,
  HOME_AT,
  KEPT_AT,
  KIND_AT,
  LOGO_AT,
  NAME,
  OVER_AT,
  PICK_AT,
  PULL_AT,
  PULL_SECONDS,
  RESCAN_AT,
  RESCAN_SPEED,
  TAP_AT,
  TYPE_AT,
  TYPE_GAP,
  type CaseRow
} from './howto-timeline'
import {
  along,
  DIM,
  drawEnding,
  drawGrain,
  drawIcon,
  drawLine,
  drawShade,
  FONT,
  HEIGHT,
  INK,
  LEFT,
  lerp,
  loadFonts,
  LOGO,
  ramp,
  RATIO,
  ring,
  SCENE,
  TEXT_ROOM,
  WIDTH,
  YELLOW,
  type Caption,
  type G,
  type Movie
} from './parts'

type Point = readonly [x: number, y: number]

/** SCENEの長さを、画面の長さにする倍率。 */
const UP = WIDTH / SCENE.width
const HOT = '#ff6a55'
const LINE = '#24434b'
const FIELD = '#0e252c'

// ---- 写すもの ----

/** 種類も名前も分からない機器。これを直していく。 */
const TARGET_ID = 'target'
const TARGET_IP = '192.168.1.150'
/** 説明用に決められた範囲のMAC。実在の機器のものではない。 */
const TARGET_MAC = '00:00:5E:00:53:2A'
const PARENT_ID = 'ap2'
const PICKED: DeviceKind = 'laptop'
/** 機器の真ん中から、つかむところまでのずれ(床の長さの単位)。重ねたときに、両方が見えるように、奥の端をつかむ。 */
const GRIP = { x: 0.3, z: -0.55 }

// 直した機器と紛れないように、見本にあるノートPCは外す
const sample = parseNetwork(sampleData).devices.filter((d) => d.kind !== 'internet' && d.kind !== PICKED)
const parentName = sample.find((d) => d.id === PARENT_ID)!.name
const idOf = (d: Device): string => (d.isSelf ? SELF_ID : d.id)

const scannedDevice = (id: string, kind: DeviceKind, name: string | null, ip: string): ScannedDevice => ({
  id,
  ips: [ip],
  mac: null,
  randomMac: false,
  vendor: null,
  name,
  hostnames: [],
  manufacturer: null,
  model: null,
  kind,
  confidence: null,
  evidence: [],
  isGateway: false,
  isSelf: id === SELF_ID,
  foundBy: ['ping'],
  foundAt: 0
})

/** 調べて見つかったもの。直す機器は、終わりのほうで見つかる。 */
const SCANNED: readonly ScannedDevice[] = (() => {
  const devices = sample.map((d) => ({
    ...scannedDevice(idOf(d), d.kind, d.name, d.ip),
    isGateway: d.kind === 'router'
  }))
  devices.splice(-4, 0, { ...scannedDevice(TARGET_ID, 'unknown', null, TARGET_IP), isGateway: false, mac: TARGET_MAC })
  return devices
})()

/** 直す機器のほかは、もう直してある家。 */
const SAVED: SavedNetwork = {
  ...emptySaved(),
  known: sample.map(idOf),
  edits: Object.fromEntries(
    sample.map((d) => [
      idOf(d),
      { layer: d.layer, position: d.position, parent: d.parent === 'net' ? 'internet' : d.parent! }
    ])
  )
}

const HOME_NETWORK = {
  id: 'pv',
  interfaceName: 'イーサネット',
  subnet: '192.168.1.0/24',
  range: '192.168.1.0/24',
  narrowed: false,
  gateway: sample.find((d) => d.kind === 'router')!.ip
}

// ---- 言葉 ----

const CAPTIONS: readonly Caption[] = [
  {
    from: -1,
    to: CHANGES[0]!.at - 0.15,
    lines: ['うちは、', '空冷なんだけど？'],
    mark: { text: '空冷', color: () => YELLOW }
  },
  { from: CHANGES[0]!.at + 0.1, to: PULL_AT - 0.3, lines: ['構成は、', '変えられる。'] },
  { from: PULL_AT + 0.1, to: HOME_AT - 0.3, lines: ['家の図も、', '直せる。'] },
  { from: HOME_AT, to: EDIT_AT - 0.3, lines: ['押して、', '確かめる。'] },
  { from: EDIT_AT, to: DRAG_AT - 0.3, lines: ['名前と種類を、', '直す。'] },
  { from: DRAG_AT, to: DROP_AT - 0.1, lines: ['重ねて離すと、', 'つながる。'] },
  {
    from: DROP_AT + 0.25,
    to: RESCAN_AT - 0.3,
    lines: ['点線は推測、', '実線は確定。'],
    mark: { text: '実線', color: () => [255, 140, 115] }
  },
  { from: RESCAN_AT + 0.05, to: LOGO_AT - 0.7, lines: ['調べ直しても、', '消えない。'] }
]

const STEPS: readonly { label: string; at: number }[] = [
  { label: '確かめる', at: HOME_AT },
  { label: '直す', at: EDIT_AT },
  { label: 'つなぐ', at: DRAG_AT }
]

/** 「構成」の画面の言葉。src/renderer/index.html と合わせる。 */
const CASE_ROWS: readonly { row: CaseRow; label: string; at: readonly [number, number, number] }[] = [
  { row: 'cooler', label: 'CPUの冷却', at: [-0.45, 0.78, 0] },
  { row: 'gpuMount', label: 'GPUの向き', at: [-0.15, -0.7, 0.2] },
  { row: 'frontFans', label: '前のファン', at: [2.12, 0.4, 0] },
  { row: 'topFans', label: '上のファン', at: [-0.1, 2.12, 0] },
  { row: 'rearFans', label: '後ろのファン', at: [-2.12, 0.8, -0.1] },
  { row: 'memorySticks', label: 'メモリの枚数', at: [0.85, 0.8, -0.6] }
]
const COOLER_TEXT = { aio: '水冷(ラジエーターは上)', 'aio-front': '水冷(ラジエーターは前)', air: '空冷' }
const GPU_TEXT = { vertical: '縦置き(ファンが横を向く)', horizontal: '横置き(ファンが下を向く)' }

function caseText(row: CaseRow, config: CaseConfig): string {
  if (row === 'cooler') return COOLER_TEXT[config.cooler]
  if (row === 'gpuMount') return GPU_TEXT[config.gpuMount]
  if (row === 'memorySticks') return `${config.memorySticks}枚`
  return config[row] ? `${config[row]}個` : 'なし'
}

/** 種類の欄を開いたときに見せる分。 */
const KIND_CHOICES: readonly DeviceKind[] = ['server', 'pc', 'laptop', 'phone', 'tablet']

// ---- 左の欄 ----

const PANEL = { x: LEFT, y: 262, width: 500, pad: 18, row: 58, field: 46 }
const LABEL_WIDTH = 158
const rowY = (i: number): number => PANEL.y + PANEL.pad + PANEL.row * (i + 0.5)
const fieldX = PANEL.x + PANEL.pad + LABEL_WIDTH
const fieldWidth = PANEL.width - PANEL.pad * 2 - LABEL_WIDTH
const EDIT_BUTTON = { x: PANEL.x, y: 566, width: 150, height: 54 }
const RESCAN_BUTTON = { x: PANEL.x, y: 268, width: 200, height: 58 }
const centerOf = (b: { x: number; y: number; width: number; height: number }): Point => [
  b.x + b.width * 0.62,
  b.y + b.height * 0.6
]

interface Row {
  label: string
  text: string
  /** 選ぶ欄か、文字を打つ欄か。どちらでもなければ、値だけを出す。 */
  field?: 'select' | 'input'
  /** 今さわっているか(0〜1)。 */
  focus?: number
  /** 打っている途中の縦棒を出すか。 */
  caret?: boolean
}

export class HowTo implements Movie {
  private readonly g: G
  private readonly pc = new SamplePc()
  private readonly pcCanvas = document.createElement('canvas')
  private readonly before = document.createElement('canvas')
  private readonly homeCanvas = document.createElement('canvas')
  private readonly pcView = new PcView(this.pcCanvas, DEFAULT_CASE)
  private readonly homeView: SceneView
  private pcZoom = 1
  /** 家の図の時計(秒)。 */
  private clock = 0
  private session: HomeSession
  /** 直す機器の、つかむ前の位置。 */
  private seat: Pose | null = null
  /** 図の一部に寄っているときの、SCENEの位置から画面の位置への変換。 */
  private crop = { x: 0, y: 0, zoom: 1 }
  /** 時刻が来たら1回だけすること。 */
  private readonly events: { at: number; run: () => void }[]

  static async create(canvas: HTMLCanvasElement): Promise<HowTo> {
    const words = [CAPTIONS, STEPS, CASE_ROWS, COOLER_TEXT, GPU_TEXT, KIND_LABELS, sampleData]
    const others =
      '個枚なし名前種類階層接続先メーカー不明編集再スキャン中…台を検出推測に任せる(今は)確定離すと「」につながります別の機器に重ねてそこ出入口有線無線新映像のデータは架空です。時間は縮めています✓→▾:.°0123456789ABCDEF'
    await loadFonts(JSON.stringify(words) + NAME + others)
    return new HowTo(canvas)
  }

  private constructor(canvas: HTMLCanvasElement) {
    this.g = canvas.getContext('2d')!
    // 初めから、ゲームで熱くなっているところを見せる
    this.pc.setMode('game')
    for (let i = 0; i < 8 * FPS; i++) this.pc.step(1 / FPS, true)

    const { width, height } = SCENE
    this.pcView.resize(width, height, SCENE.ratio, { top: 20, bottom: 20, right: 0 })
    this.pcView.camera.setLeft(TEXT_ROOM)
    this.before.width = this.pcCanvas.width
    this.before.height = this.pcCanvas.height

    this.session = this.scan(SAVED)
    this.session.finish(SCANNED)
    this.homeView = new SceneView(this.homeCanvas, this.session.model)
    // 寄っても粗くならないように、細かく描く
    this.homeView.resize(width, height, 3, { top: 22, bottom: 22, labelTop: 6, labelBottom: 6 })
    this.homeView.camera.setInsets(TEXT_ROOM + 40, 0) // 左の欄に、図が隠れないように

    const edit = (patch: Parameters<HomeSession['edit']>[1]) => (): void => this.session.edit(TARGET_ID, patch)
    this.events = [
      { at: KIND_AT, run: edit({ name: NAME }) }, // 欄から離れると、名前が決まる
      { at: PICK_AT, run: edit({ kind: PICKED }) },
      { at: GRAB_AT, run: () => (this.seat = this.target().pose) },
      { at: DROP_AT, run: edit({ parent: PARENT_ID }) },
      {
        at: RESCAN_AT,
        run: () => {
          this.clock = 0
          this.session = this.scan(this.session.savedData)
          this.session.progress(SCANNED)
          this.homeView.show(this.session.model)
        }
      }
    ]
  }

  private scan(saved: SavedNetwork): HomeSession {
    return new HomeSession(HOME_NETWORK, saved, () => {}, () => this.clock)
  }

  private target(): SceneNode {
    return this.session.model.get(TARGET_ID)!
  }

  step(i: number): void {
    const t = i / FPS
    if (i) this.pc.step(1 / FPS, true)
    // 1回目に調べ終わって、しばらくたったところから見せる
    this.clock = t < RESCAN_AT ? t + 40 : (t - RESCAN_AT) * RESCAN_SPEED
    // 描かないコマがあっても、同じ位置になるように進めておく
    this.session.model.advance(this.clock)
    while (this.events[0] && this.events[0].at <= t) this.events.shift()!.run()
    if (t >= GRAB_AT && t < DROP_AT) {
      const to = this.session.model.get(PARENT_ID)!.pose
      const from = this.seat!
      const p = easeInOut((t - GRAB_AT - 0.15) / (OVER_AT - GRAB_AT))
      const place = { x: lerp(from.x, to.x - GRIP.x, p), z: lerp(from.z, to.z - GRIP.z, p) }
      this.session.model.place(this.target(), { ...from, ...place })
    }
  }

  draw(t: number): void {
    const { g } = this
    g.setTransform(RATIO, 0, 0, RATIO, 0, 0)
    g.globalAlpha = 1
    g.textBaseline = 'alphabetic'
    if (t >= LOGO_AT) drawEnding(g, t)
    else {
      this.drawScenes(t)
      drawShade(g)
      this.drawSteps(t)
      this.drawCaptions(t)
      this.drawCase(t)
      this.drawFacts(t)
      this.drawForm(t)
      this.drawHint(t)
      this.drawRescan(t)
      this.drawNote(t)
      this.drawCursor(t)
      this.drawLeaving(t)
    }
    drawGrain(g, Math.round(t * FPS))
  }

  // ---- 図 ----

  private drawScenes(t: number): void {
    const near = 1 - ramp(t, PULL_AT, PULL_SECONDS)
    const dive = easeInOut(near)
    const show = easeInOut((near - 0.55) / 0.45)
    if (dive < 1) this.drawHome(t, dive)
    if (show > 0) this.drawPc(t, show)
  }

  private drawPc(t: number, show: number): void {
    const { g, pcView: view } = this
    const { camera } = view
    const rear = CHANGES.find((c) => c.row === 'rearFans')!.at
    const last = CHANGES.at(-1)!.at
    // 後ろのファンを変えるときだけ、後ろが見える向きへ回す
    camera.yaw = along(t, [[0, 0.7], [rear - BEAT, 0.46], [rear - 0.05, -0.34], [last, -0.2], [PULL_AT + PULL_SECONDS, 0.6]])
    const done = CHANGES.filter((c) => c.at <= t)
    const latest = done.at(-1)
    const since = latest ? t - latest.at : Infinity
    const zoom = along(t, [[0, 1.1], [CHANGES[0]!.at, 1.04], [PULL_AT, 1.06]]) + Math.exp(-since * 6) * 0.045
    camera.zoomBy(zoom / this.pcZoom)
    this.pcZoom = zoom

    const configOf = (changes: typeof done): CaseConfig =>
      changes.reduce<CaseConfig>((config, c) => ({ ...config, ...c.patch }), DEFAULT_CASE)
    const place = (): void => {
      camera.update(this.pc.clock, show, false)
      const [x, y] = camera.project(0, 0, 0)
      camera.centerX += 704 - x
      camera.centerY += 276 - y
    }
    const fresh = since / 0.16
    if (fresh < 1) {
      view.config = configOf(done.slice(0, -1))
      place()
      view.draw(this.pc, show, false)
      this.before.getContext('2d')!.drawImage(this.pcCanvas, 0, 0)
    }
    view.config = configOf(done)
    place()
    view.draw(this.pc, show, false)

    const alpha = Math.min(1, show * 1.6)
    if (fresh < 1) {
      g.globalAlpha = alpha
      g.drawImage(this.before, 0, 0, WIDTH, HEIGHT)
    }
    g.globalAlpha = alpha * (fresh < 1 ? easeInOut(fresh) : 1)
    g.drawImage(this.pcCanvas, 0, 0, WIDTH, HEIGHT)
    g.globalAlpha = 1
    if (!latest || since > 0.8) return
    // 変わったところの輪
    const [x, y] = camera.project(...CASE_ROWS.find((r) => r.row === latest.row)!.at)
    const p = since / 0.8
    ring(g, x * UP, y * UP, 34 + easeOut(p) * 120, [255, 255, 255], (1 - p) ** 1.6 * 0.9)
  }

  private drawHome(t: number, dive: number): void {
    const { g, homeView: view, crop } = this
    const { camera } = view
    const rescanned = t >= RESCAN_AT
    view.selfColor = this.pc.color
    view.selectedId = (t >= TAP_AT && t < GRAB_AT) || (t >= DROP_AT && !rescanned) ? TARGET_ID : null
    view.dropTargetId = t >= OVER_AT && t < DROP_AT ? PARENT_ID : null
    // 調べ直すと、アプリではカメラが回り込む。ここでは、向きも大きさも変えずに続ける
    const intro = easeOut(this.clock / INTRO_END)
    camera.yaw = 0.42 + (t - PULL_AT) * 0.012 + (1 - intro) * 1.5
    camera.zoom = 0.95 / (1 + (1 - intro) * 0.35)
    view.draw(this.clock, true, dive)

    // 直す機器の近くに寄る。つなぐ間は、相手も入るように少し引く
    const near = along(t, [[HOME_AT, 0], [TAP_AT + 0.7, 1], [DROP_AT + 0.5, 1], [DROP_AT + 1.9, 0]])
    const aside = along(t, [[DRAG_AT - 0.4, 0], [GRAB_AT, 1]])
    crop.zoom = 1 + near * lerp(0.62, 0.3, aside)
    let focus = this.center(this.target(), t >= GRAB_AT && this.seat ? this.seat : undefined)
    if (aside) {
      const parent = this.center(this.session.model.get(PARENT_ID)!)
      focus = [lerp(focus[0], (focus[0] + parent[0]) / 2, aside), lerp(focus[1], (focus[1] + parent[1]) / 2, aside)]
    }
    const [toX, toY] = [lerp(focus[0], 690, near), lerp(focus[1], 290, near)]
    // 図の外側が見えないところまでにする
    crop.x = clamp(toX - focus[0] * crop.zoom, SCENE.width * (1 - crop.zoom), 0)
    crop.y = clamp(toY - focus[1] * crop.zoom, SCENE.height * (1 - crop.zoom), 0)
    g.drawImage(this.homeCanvas, crop.x * UP, crop.y * UP, WIDTH * crop.zoom, HEIGHT * crop.zoom)
    if (rescanned) this.drawKept(t)
  }

  /** 機器の真ん中の、SCENEでの位置。 */
  private center(node: SceneNode, pose: Pose = node.pose): Point {
    const { camera } = this.homeView
    const at: Vec3 = [pose.x, floorHeight(pose.level, camera.gap) + pose.height / 2, pose.z]
    const [x, y] = camera.project(at)
    return [x, y]
  }

  /** 機器の真ん中の、画面での位置。asideは、そこからのずれ(床の長さの単位)。 */
  private spot(id: string, aside = { x: 0, z: 0 }): Point {
    const node = this.session.model.get(id)!
    const { x: px, z: pz } = node.pose
    const [x, y] = this.center(node, { ...node.pose, x: px + aside.x, z: pz + aside.z })
    const { crop } = this
    return [(x * crop.zoom + crop.x) * UP, (y * crop.zoom + crop.y) * UP]
  }

  /** 調べ直した後も、直したままの機器を指す。 */
  private drawKept(t: number): void {
    const { g } = this
    const p = easeOut((t - KEPT_AT) / 0.35)
    if (p <= 0) return
    const [x, y] = this.spot(TARGET_ID)
    const age = (t - KEPT_AT) / 0.9
    if (age < 1) ring(g, x, y, 30 + easeOut(age) * 90, YELLOW, (1 - age) ** 1.5)
    ring(g, x, y, 46, YELLOW, p)
    const text = '✓ 直したまま'
    g.font = `700 30px ${FONT}`
    const width = g.measureText(text).width + 36
    const left = Math.min(x - width / 2, WIDTH - width - 24)
    const top = y + 58 + (1 - p) * 14
    g.globalAlpha = p
    g.fillStyle = rgba(YELLOW, 1)
    g.beginPath()
    g.roundRect(left, top, width, 50, 10)
    g.fill()
    g.fillStyle = '#1d1503'
    g.textAlign = 'left'
    g.fillText(text, left + 18, top + 36)
    g.globalAlpha = 1
  }

  // ---- 言葉 ----

  private drawCaptions(t: number): void {
    for (const c of CAPTIONS) {
      if (t < c.from || t > c.to + 0.3) continue
      const gone = easeInOut(ramp(t, c.to, 0.3))
      c.lines.forEach((line, i) => drawLine(this.g, t, c, line, 156 + i * 72, i * 0.12, gone))
    }
  }

  /** 直し方の3つの段階のうち、今どこか。 */
  private drawSteps(t: number): void {
    const { g } = this
    const shown = easeOut((t - HOME_AT + 0.2) / 0.4) * (1 - ramp(t, RESCAN_AT - 0.35, 0.3))
    if (shown <= 0) return
    let x = LEFT
    STEPS.forEach(({ label, at }, i) => {
      const next = STEPS[i + 1]?.at ?? Infinity
      const on = ramp(t, at - 0.1, 0.25) * (1 - ramp(t, next - 0.1, 0.25))
      g.globalAlpha = shown * lerp(0.5, 1, on)
      g.beginPath()
      g.arc(x + 17, 66, 17, 0, 7)
      g.fillStyle = on > 0.5 ? rgba(ICE, 1) : LINE
      g.fill()
      g.fillStyle = on > 0.5 ? '#07151a' : INK
      g.font = `700 22px ${FONT}`
      g.textAlign = 'center'
      g.fillText(String(i + 1), x + 17, 74)
      g.fillStyle = INK
      g.textAlign = 'left'
      g.font = `600 24px ${FONT}`
      g.fillText(label, x + 43, 75)
      x += 43 + g.measureText(label).width + 28
    })
    g.globalAlpha = 1
  }

  private drawNote(t: number): void {
    const { g } = this
    g.globalAlpha = 0.75 * (1 - ramp(t, LOGO_AT - 0.6, 0.3))
    g.fillStyle = DIM
    g.font = `400 16px ${FONT}`
    g.textAlign = 'left'
    g.fillText('映像のデータは架空です。時間は縮めています', LEFT, 690)
    g.globalAlpha = 1
  }

  // ---- 左の欄 ----

  /** 欄の見え具合。 */
  private shown(t: number, from: number, to: number): number {
    return easeOut((t - from) / 0.3) * (1 - ramp(t, to - 0.2, 0.2))
  }

  private drawPanel(rows: readonly Row[], alpha: number, extra = 0): void {
    const { g } = this
    if (alpha <= 0) return
    g.save()
    g.globalAlpha = alpha
    g.translate(0, (1 - alpha) * 12)
    g.beginPath()
    g.roundRect(PANEL.x, PANEL.y, PANEL.width, rows.length * PANEL.row + PANEL.pad * 2 + extra, 10)
    g.fillStyle = 'rgba(5,17,21,.86)'
    g.fill()
    g.strokeStyle = LINE
    g.lineWidth = 1.5
    g.stroke()
    rows.forEach((row, i) => this.drawRow(row, rowY(i)))
    g.restore()
  }

  private drawRow({ label, text, field, focus = 0, caret }: Row, y: number): void {
    const { g } = this
    g.textAlign = 'left'
    g.font = `600 24px ${FONT}`
    g.fillStyle = focus > 0.3 ? INK : DIM
    g.fillText(label, PANEL.x + PANEL.pad, y + 9)
    if (field) {
      g.beginPath()
      g.roundRect(fieldX, y - PANEL.field / 2, fieldWidth, PANEL.field, 7)
      g.fillStyle = FIELD
      g.fill()
      g.strokeStyle = LINE
      g.lineWidth = 1.5
      g.stroke()
      if (focus > 0) {
        g.strokeStyle = `rgba(238,250,249,${focus})`
        g.lineWidth = 3
        g.stroke()
      }
    }
    const left = fieldX + (field ? 12 : 0)
    const room = fieldWidth - (field === 'select' ? 40 : field ? 24 : 0)
    g.font = `600 ${field ? 22 : 24}px ${FONT}`
    g.fillStyle = INK
    const fitted = fit(g, text, room)
    g.fillText(fitted, left, y + 8)
    if (caret) g.fillRect(left + g.measureText(fitted).width + 2, y - 14, 2.5, 28)
    if (field !== 'select') return
    g.strokeStyle = DIM
    g.lineWidth = 2.4
    g.lineCap = 'round'
    g.beginPath()
    const x = fieldX + fieldWidth - 22
    g.moveTo(x - 6, y - 3)
    g.lineTo(x, y + 4)
    g.lineTo(x + 6, y - 3)
    g.stroke()
  }

  /** PCの「構成」。 */
  private drawCase(t: number): void {
    const config = CHANGES.filter((c) => c.at <= t).reduce<CaseConfig>((c, { patch }) => ({ ...c, ...patch }), DEFAULT_CASE)
    const rows = CASE_ROWS.map(({ row, label }): Row => {
      const { at } = CHANGES.find((c) => c.row === row)!
      const focus = ramp(t, at - 0.12, 0.1) * (1 - ramp(t, at + BEAT * 0.8, 0.2))
      return { label, text: caseText(row, config), field: 'select', focus }
    })
    this.drawPanel(rows, 1 - ramp(t, PULL_AT - 0.1, 0.3))
  }

  /** 押した機器の詳細。 */
  private drawFacts(t: number): void {
    const { g } = this
    const alpha = this.shown(t, TAP_AT, EDIT_AT + 0.12)
    if (alpha <= 0) return
    const rows: Row[] = [
      { label: '種類', text: KIND_LABELS.unknown },
      { label: 'メーカー', text: '不明' },
      { label: 'IP', text: TARGET_IP },
      { label: 'MAC', text: TARGET_MAC }
    ]
    this.drawPanel(rows, alpha)
    this.drawButton(EDIT_BUTTON, '編集', alpha * easeOut((t - TAP_AT - 0.5) / 0.3), t - EDIT_AT + 0.12)
    g.globalAlpha = 1
  }

  /** 名前や種類を直す欄。 */
  private drawForm(t: number): void {
    const dragging = t >= GRAB_AT && t < DROP_AT
    const alpha = dragging ? 1 - ramp(t, GRAB_AT, 0.2) : t < DROP_AT ? this.shown(t, EDIT_AT, Infinity) : this.shown(t, DROP_AT + 0.1, RESCAN_AT - 0.35)
    if (alpha <= 0) return
    const node = this.target()
    const { device, upstream } = node
    const typing = t >= TYPE_AT - BEAT / 2 && t < KIND_AT
    const typed = NAME.slice(0, Math.max(0, Math.floor((t - TYPE_AT) / TYPE_GAP) + 1))
    const joined = ramp(t, DROP_AT + 0.1, 0.2)
    const layers = { gateway: '出入口', wired: '有線', wireless: '無線' }
    const rows: Row[] = [
      {
        label: '名前',
        text: typing ? typed : device.name,
        field: 'input',
        focus: typing ? 1 : 0,
        caret: typing && Math.floor((t - TYPE_AT) / 0.4) % 2 === 0
      },
      {
        label: '種類',
        text: KIND_LABELS[device.kind],
        field: 'select',
        focus: ramp(t, KIND_AT - 0.05, 0.1) * (1 - ramp(t, PICK_AT + 0.8, 0.3))
      },
      { label: '階層', text: layers[device.layer], field: 'select' },
      {
        label: '接続先',
        text: device.confirmed ? upstream!.device.name : `推測に任せる(今は${upstream!.device.name})`,
        field: 'select',
        focus: joined * (1 - ramp(t, DROP_AT + 1.6, 0.4))
      }
    ]
    const legend = joined * alpha
    this.drawPanel(rows, alpha, 46 * joined)
    if (legend > 0) this.drawLegend(rowY(rows.length) - 4, legend)
    if (t >= KIND_AT && t < PICK_AT + 0.12) this.drawChoices(t)
  }

  /** 開いた種類の欄。 */
  private drawChoices(t: number): void {
    const { g } = this
    const height = 44
    const top = rowY(1) + PANEL.field / 2 + 5
    g.globalAlpha = easeOut((t - KIND_AT) / 0.15) * (1 - ramp(t, PICK_AT, 0.12))
    g.beginPath()
    g.roundRect(fieldX, top, fieldWidth, height * KIND_CHOICES.length + 12, 7)
    g.fillStyle = '#143039'
    g.fill()
    g.strokeStyle = DIM
    g.lineWidth = 1.5
    g.stroke()
    KIND_CHOICES.forEach((kind, i) => {
      const y = top + 6 + height * i
      if (kind === PICKED && t > PICK_AT - 0.25) {
        g.fillStyle = 'rgba(98,214,240,.32)'
        g.fillRect(fieldX + 4, y, fieldWidth - 8, height)
      }
      g.fillStyle = INK
      g.textAlign = 'left'
      g.font = `600 22px ${FONT}`
      g.fillText(KIND_LABELS[kind], fieldX + 14, y + 30)
    })
    g.globalAlpha = 1
  }

  /** 点線と実線の見分け方。 */
  private drawLegend(y: number, alpha: number): void {
    const { g } = this
    g.globalAlpha = alpha
    g.textAlign = 'left'
    g.font = `600 23px ${FONT}`
    g.lineWidth = 3.4
    ;(['推測', '確定'] as const).forEach((text, i) => {
      const x = PANEL.x + PANEL.pad + i * 210
      g.strokeStyle = i ? HOT : DIM
      g.setLineDash(i ? [] : [8, 9])
      g.beginPath()
      g.moveTo(x, y)
      g.lineTo(x + 72, y)
      g.stroke()
      g.setLineDash([])
      g.fillStyle = i ? INK : DIM
      g.fillText(text, x + 88, y + 8)
    })
    g.globalAlpha = 1
  }

  /** つかんでいる間の案内。言葉は、アプリの画面の下に出るものと同じ。 */
  private drawHint(t: number): void {
    const { g } = this
    const alpha = this.shown(t, GRAB_AT + 0.15, DROP_AT)
    if (alpha <= 0) return
    const over = t >= OVER_AT
    const lines = over ? [`離すと「${parentName}」に`, 'つながります'] : ['別の機器に重ねて離すと、', 'そこにつながります']
    g.globalAlpha = alpha
    g.beginPath()
    g.roundRect(PANEL.x, PANEL.y, PANEL.width, 112, 10)
    g.fillStyle = 'rgba(5,17,21,.86)'
    g.fill()
    g.strokeStyle = over ? HOT : LINE
    g.lineWidth = over ? 2.5 : 1.5
    g.stroke()
    g.fillStyle = over ? INK : DIM
    g.font = `600 27px ${FONT}`
    g.textAlign = 'left'
    lines.forEach((line, i) => g.fillText(line, PANEL.x + PANEL.pad, PANEL.y + 46 + i * 40))
    g.globalAlpha = 1
  }

  /** 調べ直すボタンと、見つかった台数。 */
  private drawRescan(t: number): void {
    const { g } = this
    const alpha = this.shown(t, RESCAN_AT - 0.45, LOGO_AT - 0.4)
    if (alpha <= 0) return
    const running = t >= RESCAN_AT && t < KEPT_AT + 0.4
    this.drawButton(RESCAN_BUTTON, running ? 'スキャン中…' : '再スキャン', alpha, t - RESCAN_AT, HOT)
    if (t < RESCAN_AT) return
    const count = String(this.homeView.foundCount(this.clock))
    g.globalAlpha = alpha * easeOut((t - RESCAN_AT) / 0.3)
    g.textAlign = 'left'
    g.fillStyle = INK
    g.font = `700 66px ${FONT}`
    g.fillText(count, LEFT, 416)
    const { width } = g.measureText(count)
    g.fillStyle = DIM
    g.font = `600 26px ${FONT}`
    g.fillText('台を検出', LEFT + width + 8, 416)
    g.globalAlpha = 1
  }

  /** pressedは、押してからの秒。押す前は負。 */
  private drawButton(
    { x, y, width, height }: { x: number; y: number; width: number; height: number },
    text: string,
    alpha: number,
    pressed: number,
    color = FIELD
  ): void {
    if (alpha <= 0) return
    const { g } = this
    const push = pressed > 0 ? Math.exp(-pressed * 9) * 0.07 : 0
    g.save()
    g.globalAlpha = alpha
    g.translate(x + width / 2, y + height / 2)
    g.scale(1 - push, 1 - push)
    g.beginPath()
    g.roundRect(-width / 2, -height / 2, width, height, 8)
    g.fillStyle = color
    g.fill()
    g.strokeStyle = color === FIELD ? DIM : color
    g.lineWidth = 1.5
    g.stroke()
    g.fillStyle = color === FIELD ? INK : '#1d0603'
    g.font = `700 26px ${FONT}`
    g.textAlign = 'center'
    g.fillText(text, 0, 9)
    g.restore()
  }

  // ---- 矢印 ----

  /** 矢印の行き先。その時刻に着き、そこで押す。 */
  private readonly path: readonly { at: number; to: () => Point; click?: boolean }[] = [
    { at: -1, to: () => [600, 560] },
    ...CHANGES.map(({ at, row }) => ({
      at,
      click: true,
      to: (): Point => [fieldX + 210, rowY(CASE_ROWS.findIndex((r) => r.row === row)) + 6]
    })),
    { at: HOME_AT - 0.2, to: () => [700, 610] },
    { at: TAP_AT, to: () => this.spot(TARGET_ID), click: true },
    { at: TAP_AT + 1.1, to: () => [660, 560] },
    { at: EDIT_AT - 0.12, to: () => centerOf(EDIT_BUTTON), click: true },
    { at: TYPE_AT - BEAT / 2, to: () => [fieldX + 230, rowY(0) + 8], click: true },
    { at: KIND_AT, to: () => [fieldX + 230, rowY(1) + 8], click: true },
    { at: PICK_AT, to: () => [fieldX + 170, rowY(1) + PANEL.field / 2 + 11 + 44 * 2.6], click: true },
    { at: GRAB_AT, to: () => this.spot(TARGET_ID, GRIP), click: true },
    { at: DROP_AT, to: () => this.spot(PARENT_ID), click: true },
    { at: DROP_AT + 0.9, to: () => [600, 640] },
    { at: RESCAN_AT, to: () => centerOf(RESCAN_BUTTON), click: true },
    { at: RESCAN_AT + 1, to: () => [500, 520] }
  ]

  private drawCursor(t: number): void {
    const { g } = this
    const hidden = Math.max(
      ramp(t, PULL_AT - 0.2, 0.3) * (1 - ramp(t, HOME_AT - 0.2, 0.3)),
      ramp(t, RESCAN_AT + 0.6, 0.3)
    )
    if (hidden >= 1) return
    const next = this.path.findIndex((k) => k.at > t)
    const from = this.path[(next < 0 ? this.path.length : next) - 1]!
    const to = this.path[next]
    let [x, y] = from.to()
    if (t >= GRAB_AT && t < DROP_AT) [x, y] = this.spot(TARGET_ID, GRIP) // つかんだまま動かす
    else if (to) {
      const seconds = Math.min(0.55, (to.at - from.at) * 0.8)
      const p = easeInOut((t - (to.at - 0.04 - seconds)) / seconds)
      const [toX, toY] = to.to()
      ;[x, y] = [lerp(x, toX, p), lerp(y, toY, p)]
    }
    const clicked = this.path.filter((k) => k.click && k.at <= t).at(-1)
    const since = clicked ? t - clicked.at : Infinity
    const holding = t >= GRAB_AT && t < DROP_AT
    if (since < 0.45) ring(g, x, y, 10 + easeOut(since / 0.45) * 34, ICE, 1 - since / 0.45)
    if (holding) ring(g, x, y, 24, [255, 140, 115], 0.9)
    const size = holding ? 0.9 : 1 - Math.exp(-since * 14) * 0.16
    drawArrow(g, x, y, 1.75 * size, 1 - hidden)
  }

  /** 最後は暗くなり、図の真ん中からアイコンが出てくる。 */
  private drawLeaving(t: number): void {
    const { g } = this
    const p = easeInOut(ramp(t, LOGO_AT - 0.5, 0.5))
    if (!p) return
    g.fillStyle = `rgba(7,21,26,${p})`
    g.fillRect(0, 0, WIDTH, HEIGHT)
    const [x, y] = this.spot(SELF_ID)
    g.globalAlpha = Math.min(1, p * 3)
    drawIcon(g, lerp(x, LOGO.x, p), lerp(y, LOGO.y, p), lerp(30, LOGO.size, p), 1, 1)
    g.globalAlpha = 1
  }
}

/** 入りきらない文字は、終わりを「…」にする。 */
function fit(g: G, text: string, width: number): string {
  if (g.measureText(text).width <= width) return text
  let short = text
  while (short && g.measureText(`${short}…`).width > width) short = short.slice(0, -1)
  return `${short}…`
}

/** 矢印。先が(x, y)に来る。 */
function drawArrow(g: G, x: number, y: number, size: number, alpha: number): void {
  g.save()
  g.globalAlpha = clamp(alpha)
  g.translate(x, y)
  g.scale(size, size)
  g.beginPath()
  g.moveTo(0, 0)
  g.lineTo(0, 21)
  g.lineTo(5, 16.6)
  g.lineTo(8.6, 24.6)
  g.lineTo(12.4, 23)
  g.lineTo(8.9, 15.2)
  g.lineTo(15.4, 14.8)
  g.closePath()
  g.shadowColor = 'rgba(0,0,0,.6)'
  g.shadowBlur = 8
  g.fillStyle = '#ffffff'
  g.fill()
  g.shadowColor = 'transparent'
  g.strokeStyle = '#07151a'
  g.lineWidth = 1.4
  g.lineJoin = 'round'
  g.stroke()
  g.restore()
}

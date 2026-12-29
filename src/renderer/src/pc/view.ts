import type { CaseConfig } from '../../../shared/pc'
import { clamp, mix, rgba, type Rgb } from '../color'
import { PcCamera, type PcMargins } from './camera'
import { heatColor, ICE } from './heat'
import type { PcModel } from './model'

type Vec3 = readonly [x: number, y: number, z: number]
type Point = readonly [x: number, y: number]
/** 円盤の軸。x=左右、y=上下、z=手前と奥。 */
type Axis = 'x' | 'y' | 'z'

const WHITE: Rgb = [225, 245, 246]
const DARK: Rgb = [7, 24, 30]
/** 値が取れない部分の、消灯した色。 */
const OFF: Rgb = [86, 112, 118]
const FONT = '"IBM Plex Sans JP",sans-serif'
const TAU = 6.2832

/** ファンの数ごとの取り付け位置。 */
const FRONT_FANS: readonly number[][] = [[], [0.4], [-0.35, 1.15], [-0.85, 0.4, 1.62]]
const TOP_FANS: readonly number[][] = [[], [-0.1], [-0.65, 0.5], [-1.15, -0.1, 0.95]]
const REAR_FANS: readonly number[][] = [[], [1.3], [1.4, 0.2]]
/** メモリの枚数ごとの、使うスロット。 */
const MEMORY_SLOTS: readonly number[][] = [[], [1], [1, 3], [0, 1, 3], [0, 1, 2, 3]]
const CPU_CENTER: readonly [number, number] = [-0.45, 0.78]

/** 決まった順番の、ばらばらな数(0〜1)。 */
const scatter = (i: number): number => {
  const v = Math.sin(i * 127.1 + 3.7) * 43758.5453
  return v - Math.floor(v)
}

interface AirLine {
  offset: number
  x: number
  y: number
  z: number
  speed: number
  /** 上のファンがあるときに、上へ抜けるか。 */
  rises: boolean
}

const AIR: readonly AirLine[] = Array.from({ length: 150 }, (_, i) => ({
  offset: scatter(i),
  y: scatter(i + 200) * 3.2 - 1.35,
  z: scatter(i + 400) * 1.5 - 0.62,
  speed: 0.75 + scatter(i + 600) * 0.5,
  rises: scatter(i + 800) > 0.55,
  x: scatter(i + 900) * 2.4 - 1.2
}))

/** ケースの中が見える、PCの模型。 */
export class PcView {
  readonly camera = new PcCamera()
  private readonly g: CanvasRenderingContext2D
  private readonly glows = new Map<string, HTMLCanvasElement>()

  constructor(
    private readonly canvas: HTMLCanvasElement,
    public config: CaseConfig
  ) {
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Canvas 2Dを使えない')
    this.g = context
  }

  resize(width: number, height: number, ratio: number, margins: PcMargins): void {
    this.canvas.width = width * ratio
    this.canvas.height = height * ratio
    this.g.setTransform(ratio, 0, 0, ratio, 0, 0)
    this.camera.resize(width, height, margins)
  }

  private get radiatorInFront(): boolean {
    return this.config.cooler === 'aio-front'
  }

  /** 奥にあるものから順に描く。 */
  draw(pc: PcModel, show: number, still: boolean): void {
    const { g, camera } = this
    const time = pc.clock
    camera.update(time, show, still)
    const cpuColor = pc.cpuLevel === null ? OFF : heatColor(pc.cpuLevel)
    const gpuColor = pc.gpuLevel === null ? OFF : heatColor(pc.gpuLevel)
    const cpuLevel = pc.cpuLevel ?? 30
    const gpuLevel = pc.gpuLevel ?? 30
    const hot = clamp((Math.max(cpuLevel, gpuLevel) - 45) / 45)
    const hotColor = cpuLevel > gpuLevel ? cpuColor : gpuColor

    this.drawBackground(hotColor, hot)
    g.lineJoin = g.lineCap = 'round'
    this.glow(0, -2.3, 0, 3.4, hotColor, 0.12 + hot * 0.18)
    this.panel(-1.05, 'rgba(8,28,35,.9)', rgba(WHITE, 0.35), 1)
    const fromRight = camera.sinYaw > 0
    // 前から入った風が、中で温まって出ていく色
    const warm = heatColor(30 + (gpuLevel - 30) * 0.75)
    const drawRear = (): void => this.drawRearFans(pc, warm)
    const drawFront = (): void => this.drawFrontSide(pc, cpuColor, cpuLevel)
    if (fromRight) drawRear()
    else drawFront()
    this.drawPowerSupply(pc, hotColor, hot)
    this.drawBoard(pc, gpuColor, still)
    this.drawAir(pc, false, cpuLevel, gpuLevel)
    this.drawMemory(pc)
    this.drawCooler(pc, cpuColor, cpuLevel, hot, still)
    this.drawTopSide(pc, cpuColor, cpuLevel, warm)
    this.drawGpu(pc, gpuColor, gpuLevel)
    this.drawAir(pc, true, cpuLevel, gpuLevel)
    if (fromRight) drawFront()
    else drawRear()
    this.drawGlass()
    this.drawLabels()
  }

  private drawBackground(color: Rgb, hot: number): void {
    const { g } = this
    const { centerX: x, centerY: y, width, height } = this.camera
    const gradient = g.createRadialGradient(x, y, 0, x, y, Math.max(width, height) * 0.65)
    gradient.addColorStop(0, rgba(mix([16, 49, 58], color, hot * 0.2), 1))
    gradient.addColorStop(1, '#07151a')
    g.fillStyle = gradient
    g.fillRect(0, 0, width, height)
  }

  private drawRearFans(pc: PcModel, warm: Rgb): void {
    for (const y of REAR_FANS[this.config.rearFans]!) {
      this.fan([-2.12, y, -0.1], 'x', 0.55, -pc.spin + y - 1.3, warm, pc.fan)
    }
  }

  /** 前のファンと、前に付けたラジエーター。ファンは、ラジエーターの外側に付く。 */
  private drawFrontSide(pc: PcModel, cpuColor: Rgb, cpuLevel: number): void {
    const color = this.radiatorInFront ? cpuColor : ICE
    const drawFans = (): void => {
      for (const y of FRONT_FANS[this.config.frontFans]!) {
        this.fan([2.12, y, 0], 'x', 0.57, pc.spin + y, color, pc.fan)
      }
    }
    const fromRight = this.camera.sinYaw > 0
    if (!fromRight) drawFans()
    if (this.radiatorInFront) {
      this.box(1.86, 2.04, -1.5, 2.17, -0.55, 0.6, cpuColor, radiatorShade(cpuLevel), 0.6)
    }
    if (fromRight) drawFans()
  }

  /** 上のファンと、上に付けたラジエーター。 */
  private drawTopSide(pc: PcModel, cpuColor: Rgb, cpuLevel: number, warm: Rgb): void {
    if (this.config.cooler === 'aio') {
      this.box(-1.75, 1.55, 1.86, 2.04, -0.55, 0.6, cpuColor, radiatorShade(cpuLevel), 0.6)
    }
    for (const x of TOP_FANS[this.config.topFans]!) {
      this.fan([x, 2.12, 0.02], 'y', 0.5, pc.spin + x, this.radiatorInFront ? warm : cpuColor, pc.fan)
    }
  }

  /** 電源カバー。並んだ灯りは、PC全体の消費電力。取れなければ消灯する。 */
  private drawPowerSupply(pc: PcModel, hotColor: Rgb, hot: number): void {
    this.box(-2.2, 2.2, -2.2, -1.55, -1.05, 1.05, [120, 170, 180], 0.13, 0.4)
    const { power } = pc.values
    const count = 22
    for (let i = 0; i < count; i++) {
      const x = -1.9 + i * 0.13
      const on = power !== null && i / count < power / 500
      const color = on ? rgba(mix(ICE, hotColor, hot), 1) : 'rgba(150,190,196,.2)'
      this.line([[x, -1.98, 1.06], [x, -1.76, 1.06]], color, 3)
    }
  }

  private drawBoard(pc: PcModel, gpuColor: Rgb, still: boolean): void {
    const { cpu, gpu, memory, disk } = pc.values
    const time = pc.clock
    this.box(-1.75, 1.2, -1.35, 1.75, -0.98, -0.88, [70, 150, 165], 0.28, 0.6)
    for (let i = 0; i < 9; i++) {
      const [x, y] = [-0.9 + i * 0.09, -1.2 + i * 0.16]
      this.line(
        [[-1.6, y, -0.87], [x, y, -0.87], [-0.75 + i * 0.09, -1.05 + i * 0.16, -0.87]],
        rgba(ICE, 0.16),
        1
      )
    }
    // 部品の間を流れる信号
    const z = -0.86
    const toMemory = ((memory ?? 0) / 100) * ((cpu ?? 0) / 100 + 0.15)
    this.trace([[-0.45, 0.75, z], [0.1, 0.75, z], [0.62, 0.75, z]], toMemory, ICE, time, still)
    this.trace([[-0.45, 0.4, z], [-0.45, -0.1, z], [-0.45, -0.6, z]], (gpu ?? 0) / 100, gpuColor, time, still)
    this.trace([[0.05, -0.02, z], [-0.2, 0.15, z], [-0.4, 0.45, z]], (disk ?? 0) / 100, WHITE, time, still)
    for (let i = 0; i < 5; i++) {
      const x = i * 0.2
      this.box(-1.55 + x, -1.42 + x, 1.45, 1.62, -0.88, -0.72, [120, 160, 170], 0.35, 0.5)
    }
    // SSD。読み書きに合わせて灯りが点滅する
    const ssd = disk === null ? OFF : WHITE
    this.box(-0.05, 0.95, -0.18, 0.06, -0.88, -0.8, ssd, 0.25 + (disk ?? 0) / 250, 0.8)
    if (disk !== null && Math.sin(time * 17) * Math.sin(time * 7.3) < disk / 60 - 0.4) {
      this.glow(0.85, -0.06, -0.78, 0.2, WHITE, 1)
    }
  }

  private drawMemory(pc: PcModel): void {
    const { memory } = pc.values
    const color = memory === null ? OFF : ICE
    for (const i of MEMORY_SLOTS[this.config.memorySticks]!) {
      const x = 0.55 + i * 0.17
      this.box(x, x + 0.08, 0.15, 1.4, -0.88, -0.42, color, 0.22, 0.6)
      if (memory === null) continue
      const top = 0.15 + 1.25 * clamp(memory / 100 + Math.sin(pc.clock * 2 + i) * 0.015)
      const bar: Vec3[] = [[x + 0.04, 0.15, -0.41], [x + 0.04, top, -0.41]]
      this.line(bar, rgba(ICE, 0.25), 7)
      this.line(bar, rgba(mix(ICE, WHITE, 0.5), 1), 2.6)
    }
  }

  private drawCooler(pc: PcModel, color: Rgb, level: number, hot: number, still: boolean): void {
    const [x, y] = CPU_CENTER
    const strength = clamp((level - 34) / 54)
    const water = this.config.cooler !== 'air'
    if (water) this.drawPipes(pc, color, still)
    this.glow(x, y, -0.5, 1.25 + hot * 0.4, color, 0.2 + clamp((level - 34) / 50) * 0.7)
    let front: Vec3 = [x, y, -0.42]
    if (water) {
      this.face(this.ring([x, y, -0.86], 'z', 0.5), '#0a1f26', rgba(color, 0.5))
    } else {
      // 空冷: 重なった金属の板と、右側から風を送るファン
      this.fan([x + 0.66, y, -0.28], 'x', 0.52, pc.spin * 1.2, color, pc.fan)
      this.box(x - 0.58, x + 0.58, y - 0.6, y + 0.6, -0.72, 0.16, color, 0.16 + strength * 0.3, 0.7)
      for (let i = 1; i < 10; i++) {
        const finY = y - 0.6 + i * 0.12
        this.line([[x - 0.58, finY, 0.165], [x + 0.58, finY, 0.165]], rgba(color, 0.28), 1)
      }
      front = [x, y, 0.18]
    }
    this.face(this.ring(front, 'z', 0.5), rgba(mix([6, 20, 26], color, 0.12 + strength * 0.35), 1), rgba(color, 1), 2)
    this.drawCoreMeter(pc, front, color)
    this.drawCpuNumber(pc, front)
  }

  /** CPUからラジエーターまでの、水冷の管。片方は温まった水、もう片方は冷えた水が流れる。 */
  private drawPipes(pc: PcModel, color: Rgb, still: boolean): void {
    for (const o of [0, 0.16]) {
      const pipe: Vec3[] = []
      for (let i = 0; i <= 14; i++) {
        const u = i / 14
        const v = 1 - u
        const [x, y] = this.radiatorInFront
          ? [
              v * v * (-0.3 + o) + 2 * u * v * (0.3 + o * 0.6) + u * u * 1.88,
              v * v * (1 - o * 0.6) + 2 * u * v * (1.9 - o * 1.1) + u * u * (1.55 - o * 1.4)
            ]
          : [
              v * v * (-0.75 - o) + 2 * u * v * (-1.35 - o) + u * u * (-1.15 - o * 1.4),
              v * v * (0.85 - o * 0.6) + 2 * u * v * 1.1 + u * u * 1.92
            ]
        pipe.push([x, y, -0.45 + u * 0.35 + Math.sin(u * 3.14) * 0.35])
      }
      this.line(pipe, '#0a1f26', 8)
      this.line(pipe, rgba(color, 0.55), 8)
      this.line(pipe, '#0c242c', 5)
      if (still) continue
      for (let j = 0; j < 3; j++) {
        const u = (pc.clock * (0.25 + pc.fan * 0.5) + j / 3) % 1
        const [x, y, z] = pipe[Math.min(13, Math.floor((o ? 1 - u : u) * 14))]!
        this.glow(x, y, z, 0.13, o ? ICE : color, 1)
      }
    }
  }

  /** コアごとの使用率を、円形に並んだ目盛りの長さで表す。 */
  private drawCoreMeter(pc: PcModel, center: Vec3, color: Rgb): void {
    const { cpu, cores } = pc.values
    if (cpu === null) return
    const count = cores?.length ?? 16
    const width = 3.4 * Math.min(1, 16 / count)
    for (let i = 0; i < count; i++) {
      const load = cores
        ? cores[i]! / 100
        : (cpu / 100) * (0.75 + 0.5 * Math.sin(pc.clock * 3.1 + i * 2.3)) + (cpu > 98 ? 0.3 : 0)
      const v = clamp(load, 0.06, 1)
      const angle = 1.571 - i * (count === 16 ? 0.3927 : TAU / count)
      const from = this.onCircle(center, 'z', angle, 0.36)
      const to = this.onCircle(center, 'z', angle, 0.36 + 0.11 * v)
      this.stroke([from, to], rgba(mix(color, WHITE, 0.3), 0.45 + v * 0.55), width)
    }
  }

  /** CPUの上の数字。温度が取れなければ使用率にする。 */
  private drawCpuNumber(pc: PcModel, [x, y, z]: Vec3): void {
    const { cpuTemperature, cpu } = pc.values
    const [text, size] =
      cpuTemperature !== null
        ? [`${Math.round(cpuTemperature)}°`, 38]
        : [cpu === null ? '—' : `${Math.round(cpu)}%`, 30]
    const { g, camera } = this
    const origin = camera.project(x, y, z)
    const right = camera.project(x + 1, y, z)
    const down = camera.project(x, y - 1, z)
    g.save()
    g.transform(
      (right[0] - origin[0]) / 100,
      (right[1] - origin[1]) / 100,
      (down[0] - origin[0]) / 100,
      (down[1] - origin[1]) / 100,
      origin[0],
      origin[1]
    )
    g.font = `600 ${size}px ${FONT}`
    g.textAlign = 'center'
    g.fillStyle = '#fff'
    g.fillText(text, size === 38 ? 3 : 0, size === 38 ? 14 : 11)
    g.restore()
  }

  private drawGpu(pc: PcModel, color: Rgb, level: number): void {
    const strength = clamp((level - 34) / 46)
    const load = (pc.values.gpu ?? 0) / 100
    const shade = 0.16 + strength * 0.34
    const vertical = this.config.gpuMount === 'vertical'
    this.glow(-0.1, -0.72, vertical ? 0.4 : 0.1, 2.1, color, 0.12 + strength * 0.55)
    // 縦置きはファンがガラス側、横置きは下を向く
    const fans = (): void => {
      for (const x of [-1.22, -0.15, 0.92]) {
        const [center, axis]: [Vec3, Axis] = vertical ? [[x, -0.75, 0.53], 'z'] : [[x, -0.78, -0.2], 'y']
        this.fan(center, axis, 0.47, pc.gpuFanAngle + x, color, pc.gpuFanLight)
      }
    }
    if (!vertical) fans()
    if (vertical) this.box(-1.8, 1.5, -1.32, -0.18, 0.15, 0.52, color, shade, 0.95)
    else this.box(-1.8, 1.5, -0.76, -0.4, -0.86, 0.42, color, shade, 0.95)
    if (vertical) fans()
    const [y, z] = vertical ? [-0.18, 0.52] : [-0.4, 0.42]
    const bar: Vec3[] = [[-1.7, y, z], [-1.7 + 3.1 * load, y, z]]
    if (pc.values.gpu === null) return
    this.line(bar, rgba(color, 0.3), 9)
    this.line(bar, rgba(mix(color, WHITE, 0.55), 1), 3)
  }

  /** 風の流れ。測った値ではなく演出。frontなら、部品より手前の分だけを描く。 */
  private drawAir(pc: PcModel, front: boolean, cpuLevel: number, gpuLevel: number): void {
    const { g, camera } = this
    const { frontFans, topFans, rearFans } = this.config
    const amount = Math.min(1, (frontFans + topFans + rearFans) / 7)
    g.lineCap = 'round'
    for (const a of AIR.slice(0, Math.round(AIR.length * amount))) {
      if (a.z > 0.35 !== front) continue
      const p = (a.offset + pc.flow * a.speed) % 1
      const rising = topFans > 0 && a.rises && a.y > -0.4
      const head = airPosition(a, p, rising)
      const tail = airPosition(a, Math.max(0, p - 0.022 - pc.fan * 0.02), rising)
      // 前のラジエーターを通った風は、CPUの熱さで入ってきて、奥へ行くほど薄れる
      const base =
        this.radiatorInFront && head[0] < 1.95
          ? 32 + (cpuLevel - 32) * (0.35 + 0.65 * clamp((head[0] - 0.6) / 1.3))
          : 32
      const level = rising
        ? head[1] > 1.75 && !this.radiatorInFront
          ? cpuLevel + 4
          : base
        : base + clamp((1.4 - head[0]) / 1.8) * Math.max(0, gpuLevel - base) * (a.y < 0.5 ? 1 : 0.55)
      this.stroke(
        [camera.project(...tail), camera.project(...head)],
        rgba(heatColor(level), Math.sin(p * Math.PI) * (0.3 + pc.fan * 0.6)),
        1.4 + pc.fan
      )
    }
  }

  private drawGlass(): void {
    for (const y of [-2.2, 2.2]) {
      for (const x of [-2.2, 2.2]) this.line([[x, y, -1.05], [x, y, 1.05]], rgba(WHITE, 0.35), 1.2)
    }
    this.panel(1.05, 'rgba(200,240,245,.025)', rgba(WHITE, 0.75), 1.8)
    const { camera } = this
    this.face(
      [
        camera.project(-1.6, 2.2, 1.05),
        camera.project(-0.9, 2.2, 1.05),
        camera.project(-2.2, 0.2, 1.05),
        camera.project(-2.2, 1.2, 1.05)
      ],
      'rgba(225,245,246,.045)'
    )
  }

  private drawLabels(): void {
    const vertical = this.config.gpuMount === 'vertical'
    this.label('CPU', [-0.8, 0.62, -0.4], -66, -26)
    this.label('GPU', vertical ? [1.35, -0.4, 0.53] : [1.35, -0.5, 0.42], 26, 34)
    this.label('メモリ', [1.1, 1.3, -0.42], 34, -24)
    this.label('SSD', [0.8, -0.06, -0.8], 48, 6)
    this.label('電源', [-1.2, -2, 1.06], -20, 38)
  }

  private label(text: string, at: Vec3, dx: number, dy: number): void {
    const { g, camera } = this
    const [px, py] = camera.project(...at)
    g.font = `600 13px ${FONT}`
    const width = g.measureText(text).width
    const x = clamp(px + dx, camera.left + 8, camera.width - width - 16)
    const y = py + dy
    g.strokeStyle = 'rgba(225,245,246,.55)'
    g.lineWidth = 1
    g.beginPath()
    g.moveTo(px, py)
    g.lineTo(x + width / 2 + 4, y)
    g.stroke()
    g.fillStyle = 'rgba(5,17,21,.82)'
    g.fillRect(x, y - 11, width + 8, 22)
    g.fillStyle = '#eefaf9'
    g.textAlign = 'left'
    g.fillText(text, x + 4, y + 5)
  }

  /** ケースの奥や手前の、正方形の面。 */
  private panel(z: number, fill: string, stroke: string, width: number): void {
    const { camera } = this
    const corners = [
      camera.project(-2.2, -2.2, z),
      camera.project(2.2, -2.2, z),
      camera.project(2.2, 2.2, z),
      camera.project(-2.2, 2.2, z)
    ]
    this.face(corners, fill, stroke, width)
  }

  private trace(path: readonly Vec3[], activity: number, color: Rgb, time: number, still: boolean): void {
    this.line(path, rgba(color, 0.28), 1.5)
    if (still) return
    const count = Math.ceil(activity * 4)
    for (let j = 0; j < count; j++) {
      const u = ((time * (0.5 + activity) + j / count) % 1) * (path.length - 1)
      const i = Math.floor(u)
      const [x, y, z] = mix(path[i]!, path[i + 1]!, u - i)
      this.glow(x, y, z, 0.12, color, 1)
    }
  }

  private fan(center: Vec3, axis: Axis, radius: number, angle: number, color: Rgb, light: number): void {
    this.face(this.ring(center, axis, radius), 'rgba(6,22,28,.72)', rgba(color, 0.95), 2)
    for (let blade = 0; blade < 7; blade++) {
      const start = angle + blade * 0.8976
      const outline: Point[] = []
      for (let i = 0; i <= 5; i++) {
        outline.push(this.onCircle(center, axis, start + i * 0.11, radius * (0.26 + i * 0.128)))
      }
      for (let i = 5; i >= 0; i--) {
        outline.push(this.onCircle(center, axis, start + 0.42 + i * 0.09, radius * (0.26 + i * 0.128)))
      }
      this.face(outline, rgba(color, 0.2 + light * 0.3))
    }
    const { g } = this
    this.trackPath(this.ring(center, axis, radius * 1.08), true)
    g.strokeStyle = rgba(color, 0.18 + light * 0.25)
    g.lineWidth = 5
    g.stroke()
    this.face(this.ring(center, axis, radius * 0.27), rgba(mix(DARK, color, 0.45), 1), rgba(color, 0.9))
  }

  /** 直方体。見えている横の面と、上と手前だけを描く。 */
  private box(
    x0: number,
    x1: number,
    y0: number,
    y1: number,
    z0: number,
    z1: number,
    color: Rgb,
    brightness: number,
    edge: number
  ): void {
    const P = this.camera.project.bind(this.camera)
    const fill = (n: number): string => rgba(mix(DARK, color, brightness * n), 1)
    const stroke = rgba(color, edge)
    const x = this.camera.sinYaw > 0 ? x1 : x0
    this.face([P(x, y0, z0), P(x, y1, z0), P(x, y1, z1), P(x, y0, z1)], fill(0.55), stroke)
    this.face([P(x0, y1, z0), P(x1, y1, z0), P(x1, y1, z1), P(x0, y1, z1)], fill(1.35), stroke)
    this.face([P(x0, y0, z1), P(x1, y0, z1), P(x1, y1, z1), P(x0, y1, z1)], fill(0.9), stroke)
  }

  private onCircle([x, y, z]: Vec3, axis: Axis, angle: number, radius: number): Point {
    const u = Math.cos(angle) * radius
    const v = Math.sin(angle) * radius
    if (axis === 'x') return this.camera.project(x, y + v, z + u)
    if (axis === 'y') return this.camera.project(x + u, y, z + v)
    return this.camera.project(x + u, y + v, z)
  }

  private ring(center: Vec3, axis: Axis, radius: number): Point[] {
    const steps = 36
    return Array.from({ length: steps + 1 }, (_, i) =>
      this.onCircle(center, axis, (TAU * i) / steps, radius)
    )
  }

  private trackPath(points: readonly Point[], close: boolean): void {
    const { g } = this
    g.beginPath()
    points.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)))
    if (close) g.closePath()
  }

  private face(points: readonly Point[], fill: string, stroke?: string, width = 1): void {
    const { g } = this
    this.trackPath(points, true)
    g.fillStyle = fill
    g.fill()
    if (!stroke) return
    g.strokeStyle = stroke
    g.lineWidth = width
    g.stroke()
  }

  private line(path: readonly Vec3[], color: string, width: number): void {
    this.stroke(path.map((p) => this.camera.project(...p)), color, width)
  }

  private stroke(points: readonly Point[], color: string, width: number): void {
    const { g } = this
    this.trackPath(points, false)
    g.strokeStyle = color
    g.lineWidth = width
    g.stroke()
  }

  private glow(x: number, y: number, z: number, radius: number, color: Rgb, alpha: number): void {
    const { g, camera } = this
    const [px, py] = camera.project(x, y, z)
    const r = radius * camera.scale
    g.globalAlpha = clamp(alpha)
    g.drawImage(this.glowImage(color), px - r, py - r, r * 2, r * 2)
    g.globalAlpha = 1
  }

  /** 色が少しずつ変わり続けるので、近い色をまとめて、画像を作りすぎないようにする。 */
  private glowImage(color: Rgb): HTMLCanvasElement {
    const rounded = color.map((v) => Math.round(v / 12) * 12)
    const key = rounded.join()
    const cached = this.glows.get(key)
    if (cached) return cached
    const image = document.createElement('canvas')
    image.width = image.height = 64
    const g = image.getContext('2d')!
    const gradient = g.createRadialGradient(32, 32, 0, 32, 32, 32)
    gradient.addColorStop(0, rgba(rounded, 0.9))
    gradient.addColorStop(0.35, rgba(rounded, 0.35))
    gradient.addColorStop(1, rgba(rounded, 0))
    g.fillStyle = gradient
    g.fillRect(0, 0, 64, 64)
    this.glows.set(key, image)
    return image
  }
}

/** ラジエーターの明るさ。CPUが熱いほど明るい。 */
const radiatorShade = (cpuLevel: number): number => 0.14 + clamp((cpuLevel - 34) / 54) * 0.4

/** 前から入った風の位置。risingなら上のファンへ、そうでなければ後ろへ抜ける。 */
function airPosition(a: AirLine, p: number, rising: boolean): Vec3 {
  if (rising) {
    const turn = 0.55
    if (p < turn) {
      const u = p / turn
      return [2.75 + (a.x - 2.75) * u, a.y + u * u * 0.35, a.z]
    }
    const u = (p - turn) / (1 - turn)
    return [a.x - u * 0.25, a.y + 0.35 + (3.35 - a.y - 0.35) * u, a.z * (1 - u * 0.2)]
  }
  return [2.75 - 5.5 * p, a.y + (p > 0.6 ? (1.25 - a.y) * (p - 0.6) * 1.1 : 0), a.z]
}

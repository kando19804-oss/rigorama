import { clamp, mix, rgba, type Rgb } from '../color'
import { DARK, FigureBrush, FONT, OFF, WHITE, type Point, type Vec3 } from './brush'
import type { PcPose } from './camera'
import { heatColor, ICE } from './heat'
import type { PcModel } from './model'

/** 開いたノート型。上から見下ろし、少し右を向く。 */
const POSE: PcPose = {
  // 揺れの端まで含めた大きさ。ふたの左の角は、右の角より外に出る
  ...{ width: 6.1, height: 5.2, center: 0.525, middle: 0.568 },
  ...{ yaw: -0.3, stillYaw: -0.3, sway: 0.24 },
  ...{ pitch: 0.66, minPitch: 0.3, maxPitch: 1.2 }
}
/** 模型の原点の高さ。ふたの分だけ、上に寄っている。 */
const ORIGIN = 0.85

const QUARTER = Math.PI / 2
/** ふたの長さと、後ろへの倒れ具合(ラジアン)。 */
const LID = 2.15
const TILT = 0.32
/** 本体の上の面の高さ。 */
const TOP = 0.22
/** 部品の色。値を出さない部品は、目立たせない。 */
const BOARD: Rgb = [70, 150, 165]
const PLAIN: Rgb = [96, 140, 150]
const PACKAGE: Rgb = [120, 170, 180]
const BASE = '#081b22'

/** 電池の並び。残量は読まないので、灯りは付けない。 */
const BATTERIES: readonly [x0: number, x1: number][] = [[-2.1, -1.5], [-1.42, -0.86], [0.86, 1.42], [1.5, 2.1]]
const MEMORY_AT = [-1.6, -1.27] as const
const SSD_AT = [-1.24, -0.72] as const
/** 値を見せる部品のある所(左右の範囲)。ここでは、キーの線を薄くする。 */
const PARTS: readonly [from: number, to: number][] = [[-0.72, 0.72], [-1.6, -1], [1.26, 1.86]]

/** キーの1つ。 */
interface Key {
  x: number
  width: number
  z: number
  depth: number
  /** 値を見せる部品に重なるか。 */
  isOver: boolean
}

const KEYS: readonly Key[] = layKeys()

/** 決まった形の並びで、文字は書かない。 */
function layKeys(): Key[] {
  const edge = 1.95
  const gap = 0.05
  const keys: Key[] = []
  const add = (x: number, width: number, z: number, depth: number): void => {
    const isOver = PARTS.some(([from, to]) => x + width > from && x < to) && z + depth > -1.27 && z < -0.3
    keys.push({ x, width, z, depth, isOver })
  }
  /** 両端のキーだけ、幅を変えて並べる。 */
  const row = (count: number, z: number, depth: number, left: number, right: number): void => {
    const unit = (2 * edge) / (count + left + right)
    add(-edge, left * unit - gap, z, depth)
    for (let i = 0; i < count; i++) add(-edge + (left + i) * unit, unit - gap, z, depth)
    add(edge - right * unit, right * unit - gap, z, depth)
  }
  row(12, -1.4, 0.13, 1.2, 1)
  row(12, -1.22, 0.21, 1, 1.6)
  row(12, -0.96, 0.21, 1.6, 1)
  row(11, -0.7, 0.21, 1.9, 1.9)
  row(10, -0.44, 0.21, 2.4, 2.4)
  const bottom = [[-1.95, 0.27], [-1.65, 0.27], [-1.35, 0.27], [-1.05, 0.34], [-0.68, 1.4], [0.75, 0.34], [1.12, 0.27], [1.42, 0.22], [1.67, 0.23]] as const
  for (const [x, width] of bottom) add(x, width, -0.18, 0.22)
  return keys
}

/** 水平な四角。 */
const flat = (x0: number, x1: number, z0: number, z1: number, y: number): Vec3[] => [[x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1]]

/** 角の丸い、水平な板。 */
function slab(x: number, z: number, radius: number, y: number, shift = 0): Vec3[] {
  const corners = [[x - radius, z - radius], [radius - x, z - radius], [radius - x, radius - z], [x - radius, radius - z]] as const
  return corners.flatMap(([cx, cz], corner) =>
    Array.from({ length: 7 }, (_, i): Vec3 => {
      const angle = (corner + i / 6) * QUARTER
      return [cx + Math.cos(angle) * radius, y, cz + Math.sin(angle) * radius + shift]
    })
  )
}

/** ふたの上の点。hは、本体からの長さ。 */
const onLid = (x: number, h: number): Vec3 => [x, 0.1 + h * Math.cos(TILT), -1.6 - h * Math.sin(TILT)]

/** 上の角だけが丸い、ふたの上の板。 */
function sheet(x: number, from: number, to: number, radius: number): Vec3[] {
  const corner = (side: 1 | -1, start: number): Vec3[] =>
    Array.from({ length: 9 }, (_, i) => {
      const angle = (start + i / 8) * QUARTER
      return onLid(side * (x - radius) + Math.cos(angle) * radius, to - radius + Math.sin(angle) * radius)
    })
  return [...corner(1, 0), ...corner(-1, 1), onLid(-x, from), onLid(x, from)]
}

/**
 * 中が透けて見える、ノート型の模型。特定の機種の形や寸法には、合わせていない。
 * CPUとGPUが1つのチップに入っているので、全体の色は、チップの温度で決める。
 */
export class LaptopView extends FigureBrush {
  constructor(canvas: HTMLCanvasElement) {
    super(canvas, POSE)
  }

  protected override project(x: number, y: number, z: number): Point {
    return this.camera.project(x, y - ORIGIN, z)
  }

  /** 奥にあるものから順に描く。 */
  draw(pc: PcModel, show: number, still: boolean): void {
    const { g, camera } = this
    camera.update(pc.clock, show, still)
    const level = pc.cpuLevel ?? 30
    const color = pc.cpuLevel === null ? OFF : heatColor(level)
    const hot = clamp((level - 34) / 50)
    this.drawBackground(color, hot * 0.9)
    g.lineJoin = g.lineCap = 'round'
    this.drawLid(pc, color, hot, still)
    this.drawBase(pc, color, hot, still)
    this.drawBoard(pc, still)
    this.drawMemory(pc)
    this.drawStorage(pc, still)
    this.drawChip(pc, color, hot)
    this.drawCover()
    this.drawLabels()
  }

  private plate(points: readonly Vec3[], fill: string, stroke?: string, width = 1): void {
    this.face(points.map((p) => this.project(...p)), fill, stroke, width)
  }

  /** 画面は、薄いガラスとして描き、ゆっくり動く波だけを映す。 */
  private drawLid(pc: PcModel, color: Rgb, hot: number, still: boolean): void {
    const outer = sheet(2.3, 0, LID, 0.2)
    this.plate(outer.map(([x, y, z]): Vec3 => [x, y - 0.03, z - 0.05]), BASE, rgba(WHITE, 0.35))
    this.plate(outer, 'rgba(10,34,42,.9)', rgba(WHITE, 0.75), 1.8)
    this.plate(sheet(2.24, 0.1, LID - 0.06, 0.15), rgba(mix([12, 42, 51], ICE, 0.06), 0.95), rgba(ICE, 0.4))
    const time = still ? 0 : pc.clock
    for (let row = 0; row < 5; row++) {
      const wave = Array.from({ length: 61 }, (_, i) => {
        const x = -2.1 + i * 0.07
        const swell = Math.sin(x * 1.7 + time * 0.35 + row * 0.7) * 0.13 + Math.sin(x * 3.1 - time * 0.22 + row) * 0.05
        return onLid(x, 0.45 + row * 0.31 + swell)
      })
      this.line(wave, rgba(mix(ICE, color, hot * 0.6), 0.1 + row * 0.05), 1.4)
    }
  }

  /** 本体の底と、チップから広がる熱。広がり方は、測った値ではなく演出。 */
  private drawBase(pc: PcModel, color: Rgb, hot: number, still: boolean): void {
    this.glow(0, -0.1, 0.2, 3.3, color, 0.1 + hot * 0.16)
    this.plate(slab(2.3, 1.6, 0.24, -0.04), BASE, rgba(WHITE, 0.35))
    this.plate(slab(2.3, 1.6, 0.24, 0), 'rgba(9,31,38,.95)', rgba(WHITE, 0.3))
    for (let i = 0; i < 5; i++) {
      const u = still ? i / 5 : (pc.clock * 0.13 + i / 5) % 1
      const ring = Array.from({ length: 49 }, (_, j): Vec3 => {
        const angle = (j / 48) * Math.PI * 2
        return [
          clamp(Math.cos(angle) * (0.7 + u * 2), -2.2, 2.2),
          0.02,
          clamp(-0.78 + Math.sin(angle) * (0.45 + u * 2), -1.5, 1.5)
        ]
      })
      this.line(ring, rgba(color, (1 - u) * (0.06 + hot * 0.42)), 2)
    }
    for (const [x0, x1] of BATTERIES) this.box(x0, x1, 0, 0.05, 0.02, 1.42, PLAIN, 0.2, 0.4)
  }

  private drawBoard(pc: PcModel, still: boolean): void {
    const { cpu, memory, disk } = pc.values
    this.box(-2.08, 2.08, 0.01, 0.05, -1.42, -0.14, BOARD, 0.26, 0.6)
    for (let i = 0; i < 7; i++) {
      const z = -1.3 + i * 0.17
      const color = rgba(ICE, 0.18)
      this.line([[-2, 0.055, z], [-1.65 + i * 0.05, 0.055, z], [-1.5 + i * 0.05, 0.055, z + 0.06]], color, 1)
      this.line([[2, 0.055, z], [1.9 - i * 0.03, 0.055, z], [1.8 - i * 0.03, 0.055, z + 0.05]], color, 1)
    }
    // 部品の間を流れる信号
    const y = 0.06
    const toMemory = ((memory ?? 0) / 100) * ((cpu ?? 0) / 100 + 0.15)
    this.trace([[0.62, y, -1], [0.95, y, -1], [1.25, y, -1]], (disk ?? 0) / 100, WHITE, pc.clock, still)
    this.trace([[-0.95, y, -0.78], [-0.8, y, -0.78], [-0.62, y, -0.78]], toMemory, ICE, pc.clock, still)
  }

  /** 使っている分だけ、手前から光る。 */
  private drawMemory(pc: PcModel): void {
    const { memory } = pc.values
    for (const x of MEMORY_AT) {
      this.box(x, x + 0.27, 0.05, 0.12, -1.24, -0.32, memory === null ? OFF : ICE, 0.2, 0.65)
      if (memory === null) continue
      const bar: Vec3[] = [[x + 0.135, 0.125, -0.36], [x + 0.135, 0.125, -0.36 - 0.84 * clamp(memory / 100)]]
      this.line(bar, rgba(ICE, 0.28), 8)
      this.line(bar, rgba(mix(ICE, WHITE, 0.5), 1), 3)
    }
  }

  /** SSD。読み書きに合わせて灯りが点滅する。 */
  private drawStorage(pc: PcModel, still: boolean): void {
    const { disk } = pc.values
    for (const z of SSD_AT) {
      this.box(1.26, 1.86, 0.05, 0.11, z, z + 0.4, disk === null ? OFF : WHITE, 0.2 + (disk ?? 0) / 260, 0.75)
      if (disk === null || still) continue
      if (Math.sin(pc.clock * 17 + z) * Math.sin(pc.clock * 7.3) < disk / 60 - 0.4) this.glow(1.76, 0.12, z + 0.32, 0.17, WHITE, 1)
    }
  }

  /** 左がCPU、右がGPU。マスは使用率で光る。数は飾りで、コアの数ではない。 */
  private drawChip(pc: PcModel, color: Rgb, hot: number): void {
    const { cpu, gpu } = pc.values
    this.glow(0, 0.15, -0.78, 1.5 + hot * 0.5, color, 0.2 + hot * 0.6)
    this.box(-0.78, 0.78, 0.05, 0.1, -1.32, -0.24, PACKAGE, 0.2, 0.6)
    this.box(-0.7, 0.7, 0.1, 0.17, -1.25, -0.31, color, 0.2 + hot * 0.25, 1)
    this.drawCells(-0.655, cpu, 0, pc.clock, color)
    this.drawCells(0.04, gpu, 5, pc.clock, color)
    this.drawNumber(pc)
  }

  private drawCells(left: number, usage: number | null, phase: number, time: number, color: Rgb): void {
    const [columns, rows, width, depth] = [5, 2, 0.124, 0.15]
    const base = usage === null ? OFF : color
    for (let i = 0; i < columns * rows; i++) {
      const x = left + (i % columns) * width
      const z = -1.2 + Math.floor(i / columns) * depth
      const wave = 0.5 + 0.5 * Math.sin(time * (1.1 + (i % 3) * 0.4) + i * 2.3 + phase)
      const load = clamp(((usage ?? 0) / 100) * (0.7 + 0.6 * wave), 0.04, 1)
      const fill = mix(mix(DARK, base, 0.25), mix(base, WHITE, 0.45), load)
      this.plate(flat(x, x + width - 0.025, z, z + depth - 0.025, 0.172), rgba(fill, 1), rgba(base, 0.55), 0.8)
    }
  }

  /** チップの上の数字。温度が取れなければ、CPUの使用率にする。 */
  private drawNumber(pc: PcModel): void {
    const { cpuTemperature, cpu } = pc.values
    const [text, size] =
      cpuTemperature !== null
        ? [`${Math.round(cpuTemperature)}°`, 46]
        : [cpu === null ? '—' : `${Math.round(cpu)}%`, 38]
    const { g } = this
    const [x, y, z] = [0, 0.175, -0.6]
    const origin = this.project(x, y, z)
    const right = this.project(x + 1, y, z)
    const down = this.project(x, y, z + 1)
    g.save()
    g.transform(
      (right[0] - origin[0]) / 100,
      (right[1] - origin[1]) / 100,
      (down[0] - origin[0]) / 100,
      (down[1] - origin[1]) / 100,
      ...origin
    )
    g.font = `600 ${size}px ${FONT}`
    g.textAlign = 'center'
    g.fillStyle = '#fff'
    g.fillText(text, 0, size * 0.36)
    g.restore()
  }

  /** 透けて見えるキーボードと、本体の上の面。 */
  private drawCover(): void {
    for (const { x, width, z, depth, isOver } of KEYS) {
      const fill = isOver ? 'rgba(0,0,0,0)' : 'rgba(4,14,18,.3)'
      this.plate(flat(x, x + width, z, z + depth, TOP), fill, rgba(WHITE, isOver ? 0.13 : 0.34), 0.9)
    }
    this.plate(slab(1, 0.56, 0.08, TOP, 0.92), 'rgba(200,240,245,.035)', rgba(WHITE, 0.5), 1.3)
    this.plate(slab(2.3, 1.6, 0.24, TOP), 'rgba(200,240,245,.025)', rgba(WHITE, 0.8), 1.8)
    for (const x of [2.23, -2.23]) this.line([[x, 0, 1.53], [x, TOP, 1.53]], rgba(WHITE, 0.4), 1.2)
  }

  private drawLabels(): void {
    this.label('CPU', [-0.5, 0.17, -1.1], -70, -46)
    this.label('GPU', [0.5, 0.17, -1.1], 36, -46)
    this.label('メモリ', [-1.5, 0.12, -0.9], -96, -30)
    this.label('SSD', [1.7, 0.11, -0.9], 66, -20)
    this.label('電池', [-1.8, 0.05, 1.2], -40, 30)
  }
}

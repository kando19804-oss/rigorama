import { UNAVAILABLE, type FanPort, type PcMetrics } from '../../../shared/pc'
import { clamp, type Rgb } from '../color'
import { onMac } from '../os'
import { heatColor, heatLevel, ICE } from './heat'
import { PumpWatch, roundSpeed, speedText } from './pump'

/** 画面に出している値。割合は0〜100、取れない値はnull。 */
export interface PcValues {
  cpu: number | null
  cores: readonly number[] | null
  memory: number | null
  memoryTotalGb: number | null
  disk: number | null
  gpu: number | null
  cpuTemperature: number | null
  gpuTemperature: number | null
  gpuFan: number | null
  /** PC全体の消費電力(W)。 */
  power: number | null
  gpuPower: number | null
  /** 水冷のポンプの回転数(rpm)。止まっていれば0、選んでいないか読めなければnull。 */
  pump: number | null
  /** ポンプを除いた、回っているファンの回転数(rpm)。 */
  fans: readonly number[] | null
}

/** 何も熱を持っていないときの強さ。 */
const COOL = 30

const approach = (speed: number, seconds: number): number => 1 - Math.exp(-seconds * speed)

export abstract class PcModel {
  abstract readonly values: PcValues
  /** 最初の値を待っているところか。 */
  waiting = false
  /** 演出の時計(秒)。 */
  clock = 0
  /** 風の流れの進み具合。 */
  flow = 0
  /** ケースのファンの角度。 */
  spin = 0
  /** ケースのファンの勢い(0〜1)。実際の回転数ではなく、熱さに合わせた演出。 */
  fan = 0.1

  /** insideは、PCの画面に切り替わり終わっているか。 */
  abstract step(seconds: number, inside: boolean): void
  /** 動きを止める設定のときに、今の値だけを反映する。 */
  abstract settle(): void
  /** 書き出し用に、画面とは別に動かせる写しを作る。 */
  abstract forVideo(): PcModel

  /** 今の瞬間の写し。画面が動き続けても変わらない。 */
  snapshot(): this {
    return Object.assign(Object.create(Object.getPrototypeOf(this)), this)
  }

  get cpuLevel(): number | null {
    return onMac ? this.chipLevel : heatLevel(this.values.cpuTemperature, this.values.cpu)
  }

  get gpuLevel(): number | null {
    return onMac ? this.chipLevel : heatLevel(this.values.gpuTemperature, this.values.gpu)
  }

  /** MacのCPUとGPUは、1つのチップに入っているので、同じ熱さになる。 */
  private get chipLevel(): number | null {
    const { cpuTemperature, cpu, gpu } = this.values
    return heatLevel(cpuTemperature, cpu === null && gpu === null ? null : Math.max(cpu ?? 0, gpu ?? 0))
  }

  get hottest(): number {
    return Math.max(this.cpuLevel ?? COOL, this.gpuLevel ?? COOL)
  }

  /** 家全体の図で、自分のPCに付ける色。 */
  get color(): Rgb {
    return heatColor(this.hottest)
  }

  /** GPUのファンの角度と、光の強さ(0〜1)。 */
  abstract readonly gpuFanAngle: number
  abstract readonly gpuFanLight: number

  protected stepMotion(seconds: number): void {
    const target = clamp((this.hottest - 34) / 52, 0.08, 1)
    this.fan += (target - this.fan) * approach(1.4, seconds)
    this.flow += seconds * (0.09 + this.fan * 0.5)
    this.spin += seconds * (1.5 + this.fan * 13)
  }
}

/** 実際の稼働状況。1秒ごとに届く値へ、なめらかに近づける。 */
export class LivePc extends PcModel {
  values: PcValues = {
    cpu: null,
    cores: null,
    memory: null,
    memoryTotalGb: null,
    disk: null,
    gpu: null,
    cpuTemperature: null,
    gpuTemperature: null,
    gpuFan: null,
    power: null, // PC全体の消費電力は、標準の機能では取れない
    gpuPower: null,
    pump: null,
    fans: null
  }
  waiting = true
  gpuFanAngle = 0
  /** 今の端子。温度とファンを測っていなければnull。 */
  ports: readonly FanPort[] | null = null
  private target = this.values
  private pumpId: string | null = null
  private readonly pumpWatch = new PumpWatch()

  /** ポンプの端子を決める。nullなら、どれもファンとして数える。 */
  choosePump(id: string | null): void {
    if (id === this.pumpId) return
    this.pumpId = id
    this.pumpWatch.reset()
    this.target = { ...this.target, ...this.speeds() }
    this.values = { ...this.values, pump: this.target.pump, fans: this.target.fans }
  }

  private speeds(): Pick<PcValues, 'pump' | 'fans'> {
    const { ports, pumpId } = this
    if (!ports) this.pumpWatch.reset()
    const pump = ports && pumpId !== null ? (ports.find((p) => p.id === pumpId)?.rpm ?? null) : null
    return {
      pump: ports && pumpId !== null ? this.pumpWatch.next(pump) : null,
      fans: ports && ports.filter((p) => p.rpm > 0 && p.id !== pumpId).map((p) => p.rpm)
    }
  }

  receive(m: PcMetrics): void {
    this.waiting = false
    this.ports = m.fans
    this.target = {
      cpu: m.cpu,
      cores: m.cores,
      memory: m.memory && (m.memory.used / m.memory.total) * 100,
      memoryTotalGb: m.memory && m.memory.total / 1024 ** 3,
      disk: m.disk,
      gpu: m.gpu,
      cpuTemperature: m.cpuTemperature,
      gpuTemperature: m.gpuTemperature,
      gpuFan: m.gpuFan,
      power: null,
      gpuPower: m.gpuPower,
      ...this.speeds()
    }
  }

  get gpuFanLight(): number {
    return this.gpuFanStrength()
  }

  step(seconds: number): void {
    this.clock += seconds
    const ratio = approach(3, seconds)
    const near = (from: number | null, to: number | null): number | null =>
      from === null || to === null ? to : from + (to - from) * ratio
    const { values: v, target: t } = this
    this.values = {
      cpu: near(v.cpu, t.cpu),
      cores: t.cores && t.cores.map((to, i) => near(v.cores?.[i] ?? null, to)!),
      memory: near(v.memory, t.memory),
      memoryTotalGb: t.memoryTotalGb,
      disk: near(v.disk, t.disk),
      gpu: near(v.gpu, t.gpu),
      cpuTemperature: near(v.cpuTemperature, t.cpuTemperature),
      gpuTemperature: near(v.gpuTemperature, t.gpuTemperature),
      gpuFan: near(v.gpuFan, t.gpuFan),
      power: null,
      gpuPower: near(v.gpuPower, t.gpuPower),
      pump: t.pump,
      fans: t.fans
    }
    this.stepMotion(seconds)
    // 止まっているファンは、図でも止める
    const strength = this.gpuFanStrength()
    this.gpuFanAngle += seconds * (strength > 0.01 ? 2 + strength * 12 : 0)
  }

  settle(): void {
    this.values = this.target
  }

  forVideo(): LivePc {
    const copy = new LivePc()
    copy.waiting = this.waiting
    copy.values = this.values
    copy.target = this.target
    copy.fan = this.fan
    return copy
  }

  private gpuFanStrength(): number {
    const { gpuFan } = this.values
    if (gpuFan !== null) return clamp(gpuFan / 100)
    return this.gpuLevel === null ? 0 : clamp((this.gpuLevel - 34) / 46, 0.1, 1)
  }
}

export const SAMPLE_MODES = ['idle', 'game', 'render'] as const
export type SampleMode = (typeof SAMPLE_MODES)[number]

interface SampleValues {
  cpu: number
  gpu: number
  memory: number
  disk: number
  cpuTemperature: number
  gpuTemperature: number
  power: number
}

const CASE_MODES: Record<SampleMode, SampleValues> = {
  idle: { cpu: 4, gpu: 3, memory: 28, disk: 3, cpuTemperature: 36, gpuTemperature: 34, power: 62 },
  game: { cpu: 48, gpu: 97, memory: 58, disk: 18, cpuTemperature: 66, gpuTemperature: 78, power: 432 },
  render: { cpu: 100, gpu: 35, memory: 76, disk: 60, cpuTemperature: 88, gpuTemperature: 55, power: 318 }
}

/** チップの温度だけを使う。ほかの温度と消費電力は、画面には出さない。 */
const LAPTOP_MODES: Record<SampleMode, SampleValues> = {
  idle: { cpu: 5, gpu: 4, memory: 41, disk: 2, cpuTemperature: 34, gpuTemperature: 34, power: 0 },
  game: { cpu: 46, gpu: 88, memory: 68, disk: 18, cpuTemperature: 74, gpuTemperature: 74, power: 0 },
  render: { cpu: 98, gpu: 64, memory: 83, disk: 34, cpuTemperature: 91, gpuTemperature: 91, power: 0 }
}
const MODES = onMac ? LAPTOP_MODES : CASE_MODES
const SAMPLE_MEMORY = onMac ? 24 : 64

/** 値の細かい揺れ。[項目, 揺れの幅, 揺れ始めの位置] */
const JITTER: readonly [key: keyof SampleValues, amount: number, phase: number][] = [
  ['cpu', 4, 108],
  ['gpu', 4, 112],
  ['memory', 0.3, 118],
  ['disk', 14, 124],
  ['power', 6, 122]
]

/** 見本の、架空の稼働状況。 */
export class SamplePc extends PcModel {
  mode: SampleMode = 'idle'
  /** 待機から始めて、少ししたらゲームに切り替える演出の途中か。 */
  private demo = true
  /** 本人が状態を選んだか。 */
  private chosen = false
  private state: SampleValues = { ...MODES.idle }

  snapshot(): this {
    const copy = super.snapshot()
    copy.state = { ...this.state }
    return copy
  }

  get values(): PcValues {
    const { cpu, gpu, memory, disk, cpuTemperature, gpuTemperature, power } = this.state
    const live = { cores: null, memoryTotalGb: SAMPLE_MEMORY, gpuFan: null, gpuPower: null, pump: null, fans: null }
    const usage = { cpu, gpu, memory, disk, cpuTemperature }
    return { ...usage, gpuTemperature: onMac ? null : gpuTemperature, power: onMac ? null : power, ...live }
  }

  get gpuFanAngle(): number {
    return this.spin * (0.3 + this.gpuHeat())
  }

  get gpuFanLight(): number {
    return this.fan * 0.5 + this.gpuHeat() * 0.5
  }

  setMode(mode: SampleMode): void {
    this.demo = false
    this.chosen = true
    this.mode = mode
  }

  step(seconds: number, inside: boolean): void {
    this.clock += seconds
    if (this.demo && !inside) this.clock = Math.min(this.clock, 0.5)
    if (this.demo && this.clock > 2.5) this.startGame()
    const target = MODES[this.mode]
    const s = this.state
    const fast = approach(3, seconds)
    const slow = approach(0.55, seconds)
    const calm = this.mode === 'idle' ? 0.3 : 1
    for (const [key, amount, phase] of JITTER) {
      const wave = Math.sin(this.clock * 2.7 + phase) * amount * calm
      s[key] += (target[key] + wave - s[key]) * fast
      if (key !== 'power') s[key] = clamp(s[key], 0, 100)
    }
    s.cpuTemperature += (target.cpuTemperature - s.cpuTemperature) * slow
    s.gpuTemperature += (target.gpuTemperature - s.gpuTemperature) * slow
    this.stepMotion(seconds)
  }

  settle(): void {
    if (this.demo) this.startGame()
    for (let i = 0; i < 300; i++) this.step(0.05, true)
  }

  /** 最初の状態に戻し、演出をやり直す。 */
  restart(): void {
    this.state = { ...MODES.idle }
    this.clock = 0
    this.fan = 0.1
    this.mode = 'idle'
    this.demo = true
    this.chosen = false
  }

  /** 状態を選んでいればそのまま、選んでいなければ演出を最初から写す。 */
  forVideo(): SamplePc {
    const copy = new SamplePc()
    if (this.chosen) {
      copy.setMode(this.mode)
      copy.state = { ...this.state }
      copy.fan = this.fan
    }
    return copy
  }

  private startGame(): void {
    this.demo = false
    this.mode = 'game'
  }

  private gpuHeat(): number {
    return clamp((this.state.gpuTemperature - 34) / 46)
  }
}

/** 下に並べる数字1つ分。 */
export interface Readout {
  label: string
  value: string
  unit: string
  note: string
  /** 棒の長さ(0〜100)。 */
  ratio: number
  color: Rgb
  /** 注記の後ろに添える言葉。途中では折り返さない。 */
  extra?: { text: string; alert: boolean }
}

export const WAITING = '読み取り中'

/** measuredOnlyなら、測っていないCPUの温度のことは書かない。 */
export function readouts(pc: PcModel, measuredOnly = false): Readout[] {
  const v = pc.values
  const usage = (label: string, value: number | null, level: number | null, note: string): Readout => ({
    label,
    value: value === null ? '—' : String(Math.round(value)),
    unit: value === null ? '' : '%',
    note: value !== null ? note : pc.waiting ? WAITING : UNAVAILABLE,
    ratio: value ?? 0,
    color: level === null ? ICE : heatColor(level)
  })
  const temperature = (t: number | null): string => {
    if (onMac) return t === null ? `チップの温度: ${UNAVAILABLE}` : `チップの温度 ${Math.round(t)}℃`
    return t === null ? `温度: ${UNAVAILABLE}` : `${Math.round(t)}℃`
  }
  // 1つのチップの温度を、2つの棒の両方に付けると、別々に測ったように見える
  const levels = onMac ? [heatLevel(null, v.cpu), heatLevel(null, v.gpu)] : [pc.cpuLevel, pc.gpuLevel]
  const gpuNote = [
    onMac ? 'CPUと同じチップ' : temperature(v.gpuTemperature),
    v.gpuFan === null ? '' : `ファン ${Math.round(v.gpuFan)}%`
  ]
  const memory = usage('メモリ', v.memory, null, '')
  if (v.memory !== null && v.memoryTotalGb !== null) {
    memory.value = ((v.memory / 100) * v.memoryTotalGb).toFixed(1)
    memory.unit = 'GB'
    memory.note = `${Math.round(v.memoryTotalGb)}GB中`
  }
  const isUnmeasured = measuredOnly && v.cpuTemperature === null
  const cpu = usage('CPU', v.cpu, levels[0]!, isUnmeasured ? '' : temperature(v.cpuTemperature))
  if (v.pump !== null) {
    // 止まるとCPUを冷やせなくなるので、目立たせる
    const alert = v.pump === 0
    cpu.extra = { text: alert ? 'ポンプ 停止' : `ポンプ ${speedText(v.pump)}`, alert }
  }
  const items = [
    cpu,
    usage('GPU', v.gpu, levels[1]!, gpuNote.filter(Boolean).join('　')),
    memory,
    usage('ディスク', v.disk, null, '読み書きの忙しさ') // 右の欄の、容量と間違えないように
  ]
  if (v.fans?.length) {
    // どの端子がどのファンかは分からないので、いちばん速いものを代表にする
    const fastest = Math.max(...v.fans)
    items.push({
      // ポンプを選ぶ前や空冷では、CPUのファンやポンプも混ざる
      label: v.pump === null ? 'ファン' : 'ケースのファン',
      value: String(roundSpeed(fastest)),
      unit: 'rpm',
      note: v.fans.length > 1 ? `${v.fans.length}個のうち最速` : '1個',
      ratio: Math.min(100, fastest / 30),
      color: ICE
    })
  }
  return items
}

/** 見出しの下の、消費電力の文。取れなければ空。 */
export function powerText({ values }: PcModel): string {
  if (values.power !== null) return `消費電力 ${Math.round(values.power)}W`
  return values.gpuPower === null ? '' : `GPUの消費電力 ${Math.round(values.gpuPower)}W`
}

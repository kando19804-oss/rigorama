import { cpus, type CpuInfo } from 'node:os'
import type { MemoryUse, PcMetrics } from '../../shared/pc'
import { cpuUsage } from './cpu'
import { readMemory } from './memory'
import { NvidiaGpu, type NvidiaReading } from './nvml'
import { gpuUsage, PerformanceCounters, type CounterItem } from './pdh'

const INTERVAL = 1000

/** 値の読み取り口。テストでは差し替える。 */
export interface Sources {
  cpus(): CpuInfo[]
  memory(): MemoryUse
  counters: { read(): { diskIdle: number | null; gpuEngines: CounterItem[] | null } } | null
  /** GPUの値を、直接読む口。WindowsではNVIDIAだけ。読めない値はnull。 */
  gpu: { read(): NvidiaReading } | null
}

/** 使用率とは別の口で読む、温度とファン。読めない値はnull。 */
export type HeatReading = Pick<PcMetrics, 'cpuTemperature' | 'fans'>

/** 使えない機能があっても、ほかの値は出せるようにする。 */
export function openSources(): Sources {
  const open = <T>(name: string, create: () => T): T | null => {
    try {
      return create()
    } catch (error) {
      console.warn(`${name}は使えない:`, error instanceof Error ? error.message : error)
      return null
    }
  }
  return {
    cpus,
    memory: readMemory,
    counters: open('パフォーマンスカウンター', () => new PerformanceCounters()),
    gpu: open('NVIDIAの情報', () => new NvidiaGpu())
  }
}

/** このPCの稼働状況を、1秒ごとに読んで知らせる。 */
export class PcMonitor {
  private sources: Sources | null = null
  private timer: NodeJS.Timeout | null = null
  private before: CpuInfo[] = []

  constructor(
    private readonly onMetrics: (metrics: PcMetrics) => void,
    /** 読めない間はnull。 */
    private readonly readSensors: () => HeatReading | null = () => null,
    private readonly open: () => Sources = openSources
  ) {}

  start(): void {
    if (this.timer) return
    this.sources ??= this.open()
    this.before = this.sources.cpus()
    this.timer = setInterval(() => this.onMetrics(this.read()), INTERVAL)
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer)
    this.timer = null
  }

  read(): PcMetrics {
    const sources = (this.sources ??= this.open())
    const after = sources.cpus()
    const cpu = cpuUsage(this.before, after)
    this.before = after
    const memory = sources.memory()
    const counters = sources.counters?.read()
    const gpu = sources.gpu?.read()
    const sensors = this.readSensors()
    const idle = counters?.diskIdle ?? null
    const engines = counters?.gpuEngines ?? null
    return {
      cpu: cpu?.total ?? null,
      cores: cpu?.cores ?? null,
      memory: memory.total > 0 ? memory : null,
      disk: idle === null ? null : Math.max(0, Math.min(100, 100 - idle)),
      gpu: gpu?.usage ?? (engines && gpuUsage(engines)),
      cpuTemperature: sensors?.cpuTemperature ?? null,
      gpuTemperature: gpu?.temperature ?? null,
      gpuFan: gpu?.fan ?? null,
      gpuPower: gpu?.power ?? null,
      fans: sensors?.fans ?? null
    }
  }
}

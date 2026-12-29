import { cpus, freemem, totalmem, type CpuInfo } from 'node:os'
import type { PcMetrics } from '../../shared/pc'
import { cpuUsage } from './cpu'
import { NvidiaGpu, type NvidiaReading } from './nvml'
import { gpuUsage, PerformanceCounters, type CounterItem } from './pdh'
import type { SensorReading } from './sensors'

const INTERVAL = 1000

/** 値の読み取り口。テストでは差し替える。 */
export interface Sources {
  cpus(): CpuInfo[]
  memory(): { free: number; total: number }
  counters: { read(): { diskIdle: number | null; gpuEngines: CounterItem[] | null } } | null
  nvidia: { read(): NvidiaReading } | null
}

/** 使えない機能があっても、ほかの値は出せるようにする。 */
function openSources(): Sources {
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
    memory: () => ({ free: freemem(), total: totalmem() }),
    counters: open('パフォーマンスカウンター', () => new PerformanceCounters()),
    nvidia: open('NVIDIAの情報', () => new NvidiaGpu())
  }
}

/** このPCの稼働状況を、1秒ごとに読んで知らせる。 */
export class PcMonitor {
  private sources: Sources | null = null
  private timer: NodeJS.Timeout | null = null
  private before: CpuInfo[] = []

  constructor(
    private readonly onMetrics: (metrics: PcMetrics) => void,
    /** 本人がオンにしたときだけ読める、温度とファン。 */
    private readonly readSensors: () => SensorReading | null = () => null,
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
    const { free, total } = sources.memory()
    const counters = sources.counters?.read()
    const nvidia = sources.nvidia?.read()
    const sensors = this.readSensors()
    const idle = counters?.diskIdle ?? null
    const engines = counters?.gpuEngines ?? null
    return {
      cpu: cpu?.total ?? null,
      cores: cpu?.cores ?? null,
      memory: total > 0 ? { used: total - free, total } : null,
      disk: idle === null ? null : Math.max(0, Math.min(100, 100 - idle)),
      gpu: nvidia?.usage ?? (engines && gpuUsage(engines)),
      cpuTemperature: sensors?.cpuTemperature ?? null,
      gpuTemperature: nvidia?.temperature ?? null,
      gpuFan: nvidia?.fan ?? null,
      gpuPower: nvidia?.power ?? null,
      fans: sensors?.fans ?? null
    }
  }
}

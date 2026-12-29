import koffi from 'koffi'
import { system32 } from '../system32'

export interface NvidiaReading {
  usage: number | null
  temperature: number | null
  fan: number | null
  power: number | null
}

const TEMPERATURE_GPU = 0

/** NVIDIAのドライバーに付いてくる機能。管理者権限なしで温度まで読める。 */
export class NvidiaGpu {
  private readonly lib = koffi.load(system32('nvml.dll'))
  private readonly utilization = this.lib.func(
    'int nvmlDeviceGetUtilizationRates(void *device, _Out_ uint32 *rates)'
  )
  private readonly temperature = this.lib.func(
    'int nvmlDeviceGetTemperature(void *device, int sensor, _Out_ uint32 *value)'
  )
  private readonly fanSpeed = this.lib.func(
    'int nvmlDeviceGetFanSpeed(void *device, _Out_ uint32 *percent)'
  )
  private readonly powerUsage = this.lib.func(
    'int nvmlDeviceGetPowerUsage(void *device, _Out_ uint32 *milliwatts)'
  )
  private readonly device: unknown

  /** NVIDIAのGPUがなければ例外になる。 */
  constructor() {
    const init = this.lib.func('int nvmlInit_v2()')
    const getDevice = this.lib.func('int nvmlDeviceGetHandleByIndex_v2(uint32 i, _Out_ void **device)')
    const device = [null]
    if (init() !== 0 || getDevice(0, device) !== 0) throw new Error('NVIDIAのGPUがない')
    this.device = device[0]
  }

  read(): NvidiaReading {
    // 結果は「GPU、メモリ」の順に、4バイトずつ並ぶ
    const rates = Buffer.alloc(8)
    const usage = this.utilization(this.device, rates) === 0 ? rates.readUInt32LE(0) : null
    const power = this.number((out) => this.powerUsage(this.device, out))
    return {
      usage,
      temperature: this.number((out) => this.temperature(this.device, TEMPERATURE_GPU, out)),
      fan: this.number((out) => this.fanSpeed(this.device, out)),
      power: power === null ? null : power / 1000
    }
  }

  /** 機種によって読めない項目は、nullにする。 */
  private number(call: (out: number[]) => number): number | null {
    const out = [0]
    return call(out) === 0 ? out[0]! : null
  }
}

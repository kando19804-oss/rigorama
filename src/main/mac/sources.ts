import { cpus } from 'node:os'
import type { HeatReading, Sources } from '../pc/monitor'
import { coreFoundation } from './core-foundation'
import { openHeat } from './heat'
import { openMemory } from './memory'
import { registry, type Entry } from './registry'
import { isRealDisk } from './drives'

/** 使えない機能があっても、ほかの値は出せるようにする。 */
function attempt<T>(name: string, open: () => T): T | null {
  try {
    return open()
  } catch (error) {
    console.warn(`${name}は使えない:`, error instanceof Error ? error.message : error)
    return null
  }
}

/** 読み書きにかかった時間の合計(ナノ秒)。ディスクごとに持つ。 */
export type BusyTimes = ReadonlyMap<number, number>

/**
 * 前に読んだときから、読み書きしていた時間の割合(0〜100)。ディスクがいくつかあれば、その平均。
 * 同時に行う処理の分も足されていて、100を超えることがあるので、1台ごとに100までにする。
 */
export function diskBusy(before: BusyTimes, after: BusyTimes, elapsed: number): number | null {
  if (elapsed <= 0) return null
  const shares = [...after].flatMap(([id, time]) => {
    const old = before.get(id)
    return old === undefined ? [] : [Math.max(0, Math.min(100, ((time - old) / 1e6 / elapsed) * 100))]
  })
  return shares.length ? shares.reduce((sum, share) => sum + share, 0) / shares.length : null
}

/** ディスクの忙しさを読む口。値は、前に読んだときとの差で決まる。 */
function openDiskBusy(): () => number | null {
  const { each, read, idOf } = registry()
  const cf = coreFoundation()
  const timeOf = (driver: Entry): number | null =>
    read(driver, 'Statistics', (table) => {
      const reading = cf.number(cf.get(table, 'Total Time (Read)'))
      const writing = cf.number(cf.get(table, 'Total Time (Write)'))
      return reading === null || writing === null ? null : reading + writing
    })
  const look = (): BusyTimes =>
    new Map(
      each('IOBlockStorageDriver', (driver): [number, number][] => {
        const time = isRealDisk(driver) ? timeOf(driver) : null
        return time === null ? [] : [[idOf(driver), time]]
      }).flat()
    )
  let before = look()
  let at = performance.now()
  return () => {
    const now = performance.now()
    const after = look()
    const busy = diskBusy(before, after, now - at)
    before = after
    at = now
    return busy
  }
}

/** GPUの使用率を読む口。 */
function openGpu(): () => number | null {
  const { each, read } = registry()
  const cf = coreFoundation()
  return () => {
    const usages = each('IOAccelerator', (gpu) =>
      read(gpu, 'PerformanceStatistics', (table) => cf.number(cf.get(table, 'Device Utilization %')))
    ).filter((usage) => usage !== null)
    return usages.length ? Math.max(0, Math.min(100, Math.max(...usages))) : null
  }
}

export function openSources(): Sources {
  const memory = attempt('メモリの情報', openMemory)
  const busy = attempt('ディスクの忙しさ', openDiskBusy)
  const gpu = attempt('GPUの使用率', openGpu)
  return {
    cpus,
    memory: memory ?? (() => ({ used: 0, total: 0 })),
    counters: busy && {
      read() {
        const share = busy()
        return { diskIdle: share === null ? null : 100 - share, gpuEngines: null }
      }
    },
    // 温度はチップ全体のものしか読めないので、GPUの温度とはしない
    gpu: gpu && { read: () => ({ usage: gpu(), temperature: null, fan: null, power: null }) }
  }
}

let heat: (() => number | null) | null | undefined
/** チップの温度。ファンの回転数は読まない。 */
export function readChip(): HeatReading {
  if (heat === undefined) heat = attempt('チップの温度', openHeat)
  return { cpuTemperature: heat?.() ?? null, fans: null }
}

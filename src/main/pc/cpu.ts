import type { CpuInfo } from 'node:os'

/** 前回との差から、その間の使用率(0〜100)を出す。 */
export function cpuUsage(
  before: readonly CpuInfo[],
  after: readonly CpuInfo[]
): { total: number; cores: number[] } | null {
  if (!after.length || before.length !== after.length) return null
  let busySum = 0
  let allSum = 0
  const cores = after.map(({ times }, i) => {
    const old = before[i]!.times
    const idle = times.idle - old.idle
    const all = (Object.keys(times) as (keyof typeof times)[]).reduce(
      (sum, key) => sum + times[key] - old[key],
      0
    )
    busySum += all - idle
    allSum += all
    return percent(all - idle, all)
  })
  return allSum > 0 ? { total: percent(busySum, allSum), cores } : null
}

const percent = (part: number, whole: number): number =>
  whole > 0 ? Math.max(0, Math.min(100, (part / whole) * 100)) : 0

import { fail, finite, oneOf, record, text } from './validate'

/** マザーボードの、ファンの端子。水冷のポンプがつながっていることもある。 */
export interface PumpChoice {
  /** 端子を見分ける番号。起動し直しても変わらない。 */
  id: string
  /** 画面に出す名前。 */
  name: string
}

export interface FanPort extends PumpChoice {
  /** 回転数(rpm)。止まっているか、つながっていなければ0。 */
  rpm: number
}

/** Windowsが使っているメモリと、全体のメモリ(バイト)。 */
export interface MemoryUse {
  used: number
  total: number
}

/** このPCの稼働状況。取れない値はnullにし、推測値は入れない。割合は0〜100。 */
export interface PcMetrics {
  cpu: number | null
  /** 論理コアごとの使用率。 */
  cores: number[] | null
  memory: MemoryUse | null
  disk: number | null
  gpu: number | null
  cpuTemperature: number | null
  gpuTemperature: number | null
  /** GPUのファンの回転の強さ(%)。止まっていれば0。 */
  gpuFan: number | null
  /** GPUだけの消費電力(W)。 */
  gpuPower: number | null
  /** マザーボードの、ファンの端子。温度とファンを測っていなければnull。 */
  fans: FanPort[] | null
}

/** 取れない値の代わりに出す文。 */
export const UNAVAILABLE = '取得できません'

export const COOLERS = ['aio', 'aio-front', 'air'] as const
export const GPU_MOUNTS = ['vertical', 'horizontal'] as const

/** ケースの中の構成。ポンプのほかは、見た目だけに使う。 */
export interface CaseConfig {
  /** aio=ラジエーターが上の水冷、aio-front=ラジエーターが前の水冷、air=空冷。 */
  cooler: (typeof COOLERS)[number]
  /** 水冷のポンプがつながっている端子。選んでいなければnull。 */
  pump: PumpChoice | null
  gpuMount: (typeof GPU_MOUNTS)[number]
  frontFans: number
  topFans: number
  rearFans: number
  memorySticks: number
}

export const DEFAULT_CASE: CaseConfig = {
  cooler: 'aio',
  pump: null,
  gpuMount: 'vertical',
  frontFans: 3,
  topFans: 3,
  rearFans: 1,
  memorySticks: 4
}

export const MAX_FANS = 3
export const MAX_REAR_FANS = 2
export const MAX_MEMORY_STICKS = 4

/** ラジエーターの付く側には、ファンが1つは要る。 */
export const minFrontFans = (cooler: CaseConfig['cooler']): number => (cooler === 'aio-front' ? 1 : 0)
export const minTopFans = (cooler: CaseConfig['cooler']): number => (cooler === 'aio' ? 1 : 0)

export function parseCaseConfig(input: unknown): CaseConfig {
  const c = withRearFans(record(input, 'case'))
  const count = (key: string, min: number, max: number): number => {
    const n = finite(c[key], `case.${key}`)
    if (!Number.isInteger(n) || n < min || n > max) fail(`case.${key}`, `${min}から${max}の整数が必要`)
    return n
  }
  const cooler = oneOf(c.cooler, COOLERS, 'case.cooler')
  return {
    cooler,
    // 前の版では、ポンプを選べなかった
    pump: c.pump === undefined || c.pump === null ? null : parsePumpChoice(c.pump, 'case.pump'),
    gpuMount: oneOf(c.gpuMount, GPU_MOUNTS, 'case.gpuMount'),
    frontFans: count('frontFans', minFrontFans(cooler), MAX_FANS),
    topFans: count('topFans', minTopFans(cooler), MAX_FANS),
    rearFans: count('rearFans', 0, MAX_REAR_FANS),
    memorySticks: count('memorySticks', 1, MAX_MEMORY_STICKS)
  }
}

export function parsePumpChoice(input: unknown, at: string): PumpChoice {
  const { id, name } = record(input, at)
  const choice = { id: text(id, `${at}.id`), name: text(name, `${at}.name`) }
  if (!choice.id) fail(`${at}.id`, '空にできない')
  return choice
}

/** 前の版では、後ろのファンを「あり」か「なし」で保存していた。 */
function withRearFans(c: Record<string, unknown>): Record<string, unknown> {
  if (c.rearFans !== undefined || typeof c.rearFan !== 'boolean') return c
  return { ...c, rearFans: c.rearFan ? 1 : 0 }
}

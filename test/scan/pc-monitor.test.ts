import type { CpuInfo } from 'node:os'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cpuUsage } from '../../src/main/pc/cpu'
import { PcMonitor, type Sources } from '../../src/main/pc/monitor'
import { decodeItems, gpuUsage } from '../../src/main/pc/pdh'
import type { SensorReading } from '../../src/main/pc/sensors'
import { DEFAULT_CASE, parseCaseConfig, type PcMetrics } from '../../src/shared/pc'

const core = (user: number, idle: number): CpuInfo => ({
  model: '',
  speed: 0,
  times: { user, nice: 0, sys: 0, idle, irq: 0 }
})

describe('CPUの使用率', () => {
  it('前回との差から、全体とコアごとの割合を出す', () => {
    const usage = cpuUsage([core(100, 100), core(0, 0)], [core(150, 150), core(0, 100)])
    expect(usage).toEqual({ total: 25, cores: [50, 0] })
  })

  it('比べられないときはnull', () => {
    expect(cpuUsage([], [])).toBeNull()
    expect(cpuUsage([core(1, 1)], [core(2, 2), core(2, 2)])).toBeNull()
    expect(cpuUsage([core(1, 1)], [core(1, 1)])).toBeNull()
  })
})

describe('GPUの使用率', () => {
  const engine = (pid: number, eng: number, value: number) => ({
    name: `pid_${pid}_luid_0x00000000_0x0000ABCD_phys_0_eng_${eng}_engtype_3D`,
    value
  })

  it('プロセスの分を装置ごとに足し、いちばん忙しい装置を採る', () => {
    expect(gpuUsage([engine(1, 0, 20), engine(2, 0, 25), engine(1, 3, 30)])).toBe(45)
    expect(gpuUsage([engine(1, 0, 80), engine(2, 0, 80)])).toBe(100)
  })

  it('自分の分を除く。ほかに使っているものがなければ、0になる', () => {
    const engines = [engine(12, 0, 70), engine(2, 0, 20), engine(123, 0, 5)]
    expect(gpuUsage(engines, new Set([12]))).toBe(25)
    expect(gpuUsage([engine(12, 0, 70)], new Set([12]))).toBe(0)
  })

  it('装置が見つからなければnull', () => {
    expect(gpuUsage([])).toBeNull()
    expect(gpuUsage([{ name: '_Total', value: 5 }])).toBeNull()
  })

  it('Windowsから受け取った表を読み、おかしな行は飛ばす', () => {
    const address = 0x10000n
    const items = Buffer.alloc(24 * 3 + 6)
    items.writeBigUInt64LE(address + 72n, 0)
    items.writeDoubleLE(12.5, 16)
    items.writeBigUInt64LE(address + 72n, 24)
    items.writeUInt32LE(0xc0000bba, 32) // 値が無効
    items.writeBigUInt64LE(0x99999999n, 48) // 範囲の外を指す名前
    items.write('ab', 72, 'utf16le')
    expect(decodeItems(items, address, 3)).toEqual([{ name: 'ab', value: 12.5 }])
  })
})

describe('稼働状況の読み取り', () => {
  beforeEach(() => void vi.useFakeTimers())
  afterEach(() => void vi.useRealTimers())

  const sources = (overrides: Partial<Sources> = {}): Sources => {
    let tick = 0
    return {
      cpus: () => [core(30 * tick, 70 * tick++)],
      memory: () => ({ used: 10, total: 16 }),
      counters: { read: () => ({ diskIdle: 95, gpuEngines: [] }) },
      nvidia: { read: () => ({ usage: 40, temperature: 55, fan: 0, power: 80 }) },
      ...overrides
    }
  }

  it('1秒ごとに知らせ、止めれば知らせない', () => {
    const received: PcMetrics[] = []
    const monitor = new PcMonitor((m) => received.push(m), undefined, () => sources())
    monitor.start()
    monitor.start() // 二重に始めても、1つしか動かない
    vi.advanceTimersByTime(3000)
    expect(received).toHaveLength(3)
    expect(received[0]).toEqual({
      cpu: 30,
      cores: [30],
      memory: { used: 10, total: 16 },
      disk: 5,
      gpu: 40,
      cpuTemperature: null,
      gpuTemperature: 55,
      gpuFan: 0,
      gpuPower: 80,
      fans: null
    })
    monitor.stop()
    vi.advanceTimersByTime(3000)
    expect(received).toHaveLength(3)
  })

  it('温度とファンは、読めるときだけ加える', () => {
    const received: PcMetrics[] = []
    const port = { id: '/fan/1', name: '端子2', rpm: 750 }
    let reading: SensorReading | null = null
    new PcMonitor((m) => received.push(m), () => reading, () => sources()).start()
    vi.advanceTimersByTime(1000)
    reading = { cpuTemperature: 48.5, fans: [port] }
    vi.advanceTimersByTime(1000)
    reading = { cpuTemperature: null, fans: [] }
    vi.advanceTimersByTime(1000)
    expect(received.map((m) => [m.cpuTemperature, m.fans])).toEqual([
      [null, null],
      [48.5, [port]],
      [null, []]
    ])
  })

  it('使えない機能があっても、取れた値だけを知らせる', () => {
    const received: PcMetrics[] = []
    const none = sources({ counters: null, nvidia: null })
    new PcMonitor((m) => received.push(m), undefined, () => none).start()
    vi.advanceTimersByTime(1000)
    expect(received[0]).toMatchObject({ cpu: 30, disk: null, gpu: null, gpuTemperature: null })
  })
})

describe('ケースの構成の検査', () => {
  it('正しい構成はそのまま通す', () => {
    expect(parseCaseConfig(DEFAULT_CASE)).toEqual(DEFAULT_CASE)
    const air = { ...DEFAULT_CASE, cooler: 'air', topFans: 0, frontFans: 0 }
    expect(parseCaseConfig(air)).toEqual(air)
    const pump = { id: '/fan/1', name: '端子2' }
    const front = { ...DEFAULT_CASE, cooler: 'aio-front', topFans: 0, rearFans: 2, pump }
    expect(parseCaseConfig(front)).toEqual(front)
  })

  it('前の版で保存した構成を引き継ぐ', () => {
    const old = { cooler: 'aio', gpuMount: 'horizontal', frontFans: 2, topFans: 1, memorySticks: 2 }
    expect(parseCaseConfig({ ...old, rearFan: true })).toEqual({ ...old, pump: null, rearFans: 1 })
    expect(parseCaseConfig({ ...old, rearFan: false })).toEqual({ ...old, pump: null, rearFans: 0 })
  })

  it.each([
    ['多すぎるファン', { frontFans: 4 }],
    ['小数のファン', { frontFans: 1.5 }],
    ['上のファンがない、上の水冷', { topFans: 0 }],
    ['前のファンがない、前の水冷', { cooler: 'aio-front', frontFans: 0 }],
    ['多すぎる後ろのファン', { rearFans: 3 }],
    ['メモリ0枚', { memorySticks: 0 }],
    ['知らない冷却', { cooler: 'ice' }],
    ['文字の数', { rearFans: '1' }],
    ['番号のないポンプ', { pump: { id: '', name: '端子2' } }],
    ['名前のないポンプ', { pump: { id: '/fan/1' } }],
    ['長すぎる名前のポンプ', { pump: { id: '/fan/1', name: 'x'.repeat(201) } }],
    ['文字の真偽', { rearFans: undefined, rearFan: 'yes' }]
  ])('%sは断る', (_name, change) => {
    expect(() => parseCaseConfig({ ...DEFAULT_CASE, ...change })).toThrow('データが不正')
  })
})

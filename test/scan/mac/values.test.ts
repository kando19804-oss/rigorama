import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { GpuShare, pidIn, type GpuClient } from '../../../src/main/mac/gpu-share'
import { chipTemperature } from '../../../src/main/mac/heat'
import { usedPages } from '../../../src/main/mac/memory'
import { decodeSignIn } from '../../../src/main/mac/sign-in'
import { diskBusy } from '../../../src/main/mac/sources'
import { insetsOf, isInside } from '../../../src/main/mac/wall'
import { PcMonitor } from '../../../src/main/pc/monitor'

vi.mock('electron', () => ({ powerMonitor: { on: vi.fn() }, screen: {} }))

describe('チップの温度', () => {
  const at = (name: string, temperature: number) => ({ name, temperature })

  it('チップの中の、いちばん熱い所を採る', () => {
    expect(chipTemperature([at('PMU tdie1', 41.5), at('PMU tdie2', 48.25), at('gas gauge battery', 60)])).toBe(48.25)
  })

  it('ありえない値は捨てる', () => {
    expect(chipTemperature([at('PMU tdie1', 0), at('PMU tdie2', -20), at('PMU tdie3', 129), at('PMU tdie4', 35)])).toBe(35)
  })

  it('チップの温度が1つもなければnull', () => {
    expect(chipTemperature([])).toBeNull()
    expect(chipTemperature([at('NAND CH0 temp', 30), at('PMU tdie1', 0)])).toBeNull()
  })
})

it('使用中のメモリは、アプリの分から捨ててよい分を除き、固定と圧縮を足す', () => {
  const data = Buffer.alloc(512)
  data.writeUInt32LE(100, 12) // 固定
  data.writeUInt32LE(30, 88) // 捨ててよい
  data.writeUInt32LE(50, 128) // 圧縮
  data.writeUInt32LE(400, 140) // アプリ
  expect(usedPages(data)).toBe(520)
})

describe('ディスクの忙しさ', () => {
  const times = (...values: [number, number][]) => new Map(values)

  it('読み書きにかかった時間の割合を、ディスクの平均にする', () => {
    expect(diskBusy(times([1, 0], [2, 0]), times([1, 500e6], [2, 100e6]), 1000)).toBeCloseTo(30)
  })

  it('同時に行う処理で100を超えたら、1台ごとに100にする', () => {
    expect(diskBusy(times([1, 0], [2, 0]), times([1, 3000e6], [2, 0]), 1000)).toBe(50)
  })

  it('つないだばかりのディスクは、次から数える。比べられなければnull', () => {
    expect(diskBusy(times([1, 0]), times([1, 200e6], [2, 9e12]), 1000)).toBeCloseTo(20)
    expect(diskBusy(times(), times([2, 9e12]), 1000)).toBeNull()
    expect(diskBusy(times([1, 0]), times([1, 1]), 0)).toBeNull()
  })
})

describe('ほかのアプリが使っているGPU', () => {
  beforeEach(() => void vi.useFakeTimers())
  afterEach(() => void vi.useRealTimers())
  const setUp = (...readings: GpuClient[][]) => new GpuShare(() => readings.shift()!)
  const client = (id: number, pid: number, milliseconds: number): GpuClient => ({ id, pid, used: milliseconds * 1e6 })

  it('自分の分を除いて足し、途中で開かれた口も数える', () => {
    const share = setUp([client(1, 10, 500), client(2, 99, 0)], [client(1, 10, 700), client(2, 99, 900), client(3, 11, 100)])
    vi.advanceTimersByTime(1000)
    expect(share.read(new Set([99]))).toBeCloseTo(30)
  })

  it('同時に使われて100を超えたら、100にする。閉じられた口は数えない', () => {
    const share = setUp([client(1, 10, 9000), client(2, 11, 0), client(3, 12, 0)], [client(2, 11, 800), client(3, 12, 800)])
    vi.advanceTimersByTime(1000)
    expect(share.read(new Set())).toBe(100)
  })

  it('何も見つからなければnull', () => {
    const share = setUp([], [])
    vi.advanceTimersByTime(1000)
    expect(share.read(new Set())).toBeNull()
  })

  it('持ち主の番号だけを取り出す', () => {
    expect([pidIn('pid 422, WindowServer'), pidIn('WindowServer'), pidIn(null)]).toEqual([422, null, null])
  })
})

describe('ログインした時刻', () => {
  const record = (user: string, screen: string, kind: number, seconds: number): Buffer => {
    const data = Buffer.alloc(640)
    data.write(user, 0)
    data.write(screen, 260)
    data.writeInt16LE(kind, 296)
    data.writeBigInt64LE(BigInt(seconds), 304)
    return data
  }

  it('このMacの画面からの、今の人の記録だけを使う', () => {
    expect(decodeSignIn(record('sample', 'console', 7, 1_700_000_000), 'sample')).toBe(1_700_000_000_000)
    expect(decodeSignIn(record('other', 'console', 7, 1_700_000_000), 'sample')).toBeNull()
    expect(decodeSignIn(record('sample', 'ttys001', 7, 1_700_000_000), 'sample')).toBeNull()
    expect(decodeSignIn(record('sample', 'console', 8, 1_700_000_000), 'sample')).toBeNull()
  })
})

describe('壁紙の場所', () => {
  it('メニューバーとDockに隠れる幅を、実際のピクセルで伝える', () => {
    const bounds = { x: 0, y: 0, width: 1470, height: 956 }
    const workArea = { x: 0, y: 33, width: 1470, height: 843 }
    expect(insetsOf({ bounds, workArea, scaleFactor: 2 })).toEqual({ top: 66, left: 0, right: 0, bottom: 160 })
  })

  it('窓の端は、右と下を含まない', () => {
    const windows = [{ x: 10, y: 10, width: 20, height: 20 }]
    expect(isInside(windows, 10, 10)).toBe(true)
    expect(isInside(windows, 30, 15)).toBe(false)
  })
})

describe('画面へ渡す値', () => {
  beforeEach(() => void vi.useFakeTimers())
  afterEach(() => void vi.useRealTimers())

  it('温度はcpuTemperatureに入れ、GPUの温度とファンはnullにする', () => {
    const monitor = new PcMonitor(
      () => {},
      () => ({ cpuTemperature: 52, fans: null }),
      () => ({
        cpus: () => [],
        memory: () => ({ used: 8, total: 16 }),
        counters: { read: () => ({ diskIdle: 88, gpuEngines: null }) },
        gpu: { read: () => ({ usage: 40, temperature: null, fan: null, power: null }) }
      })
    )
    expect(monitor.read()).toEqual({
      ...{ cpu: null, cores: null, memory: { used: 8, total: 16 }, disk: 12, gpu: 40, cpuTemperature: 52 },
      ...{ gpuTemperature: null, gpuFan: null, gpuPower: null, fans: null }
    })
  })
})

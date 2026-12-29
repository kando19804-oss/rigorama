import { describe, expect, it } from 'vitest'
import { LivePc, readouts } from '../src/renderer/src/pc/model'
import { pumpOptions, PumpWatch } from '../src/renderer/src/pc/pump'
import type { FanPort, PcMetrics } from '../src/shared/pc'

const port = (n: number, rpm: number, name = `端子${n}`): FanPort => ({ id: `/fan/${n}`, name, rpm })
const PORTS = [port(1, 960), port(2, 2523), port(3, 0), port(4, 740)]
const PUMP = { id: '/fan/2', name: '端子2' }

const metrics = (fans: FanPort[] | null): PcMetrics => ({
  cpu: 17,
  cores: null,
  memory: null,
  disk: null,
  gpu: null,
  cpuTemperature: 24,
  gpuTemperature: null,
  gpuFan: null,
  gpuPower: null,
  fans
})
/** 1秒ごとに同じ値をcount回届けた後の、CPUとファンの欄。 */
function show(pc: LivePc, fans: FanPort[] | null, count = 1) {
  for (let i = 0; i < count; i++) {
    pc.receive(metrics(fans))
    pc.step(1)
  }
  const items = readouts(pc)
  return { cpu: items[0]!, fan: items.find((r) => r.label.endsWith('ファン')) }
}

describe('ポンプとファンの分け方', () => {
  it('選ぶ前は、どれもファンとして数える。止まっている端子は数えない', () => {
    const { cpu, fan } = show(new LivePc(), PORTS)
    expect(cpu.extra).toBeUndefined()
    expect(fan).toMatchObject({ label: 'ファン', value: '2520', note: '3個のうち最速' })
  })

  it('選ぶと、CPUの温度の横に移り、ファンには数えない', () => {
    const pc = new LivePc()
    pc.choosePump(PUMP.id)
    const { cpu, fan } = show(pc, PORTS)
    expect(cpu).toMatchObject({ note: '24℃', extra: { text: 'ポンプ 2520rpm', alert: false } })
    expect(fan).toMatchObject({ label: 'ケースのファン', value: '960', note: '2個のうち最速' })
  })

  it('次の値を待たずに、選んだとおりに変わる', () => {
    const pc = new LivePc()
    show(pc, PORTS)
    pc.choosePump(PUMP.id)
    expect(readouts(pc)[0]!.extra?.text).toBe('ポンプ 2520rpm')
    pc.choosePump(null)
    expect(readouts(pc)[0]!.extra).toBeUndefined()
    expect(readouts(pc).at(-1)!.value).toBe('2520')
  })

  it('ポンプのほかに1個だけなら「1個」、何もなければファンの欄を出さない', () => {
    const pc = new LivePc()
    pc.choosePump(PUMP.id)
    expect(show(pc, [port(1, 960), port(2, 2523)]).fan!.note).toBe('1個')
    expect(show(pc, [port(1, 0), port(2, 2523)]).fan).toBeUndefined()
  })

  it('0rpmが続いたときだけ「停止」にし、1回分の読み間違いでは変えない', () => {
    const pc = new LivePc()
    pc.choosePump(PUMP.id)
    show(pc, PORTS)
    const stopped = [port(1, 960), port(2, 0)]
    expect(show(pc, stopped, 3).cpu.extra!.text).toBe('ポンプ 2520rpm') // 補助プログラムは、1回読んだ値を3回送る
    expect(show(pc, PORTS).cpu.extra!.alert).toBe(false)
    expect(show(pc, stopped, 5).cpu.extra!.alert).toBe(false)
    expect(show(pc, stopped).cpu.extra).toEqual({ text: 'ポンプ 停止', alert: true })
    expect(show(pc, PORTS).cpu.extra!.text).toBe('ポンプ 2520rpm')
  })

  it('測り始める前から止まっていても、「停止」と出す', () => {
    const pc = new LivePc()
    pc.choosePump(PUMP.id)
    expect(show(pc, [port(2, 0)]).cpu.extra).toBeUndefined()
    expect(show(pc, [port(2, 0)], 5).cpu.extra!.alert).toBe(true)
  })

  it('端子が読めなくなったか、測るのをやめたら、ポンプを出さない', () => {
    const pc = new LivePc()
    pc.choosePump(PUMP.id)
    show(pc, PORTS)
    expect(show(pc, [port(1, 960)], 6).cpu.extra).toBeUndefined()
    show(pc, PORTS)
    expect(show(pc, null).cpu.extra).toBeUndefined()
  })
})

describe('止まったかの見分け', () => {
  /** 値をcount回ずつ順に渡し、最後に出ている回転数を返す。 */
  const after = (...steps: [rpm: number | null, count: number][]): number | null => {
    const watch = new PumpWatch()
    let shown: number | null = null
    for (const [rpm, count] of steps) for (let i = 0; i < count; i++) shown = watch.next(rpm)
    return shown
  }

  it('読めない値の後に0rpmが1回分来ただけでは、止まったと見なさない', () => {
    expect(after([2500, 3], [null, 3], [0, 2])).toBe(2500)
    expect(after([2500, 3], [null, 3], [0, 3])).toBeNull()
    expect(after([2500, 3], [null, 6], [0, 5])).toBeNull()
    expect(after([2500, 3], [null, 6], [0, 6])).toBe(0)
  })

  it('0rpmと読めない値が交互に続いても、回っているように見せ続けない', () => {
    const mixed: [number | null, number][] = Array.from({ length: 10 }, (_, i) => [i % 2 ? null : 0, 3])
    expect(after([2500, 3], ...mixed)).toBeNull()
    expect(after([2500, 3], [0, 6], ...mixed)).toBe(0) // もう「停止」と出ていれば、そのまま
    expect(after([2500, 3], [0, 6], [null, 6])).toBeNull()
  })

  it('止まっている間に1回分読めなくても、停止のままにする', () => {
    expect(after([2500, 3], [0, 6], [null, 3])).toBe(0)
  })

  it('やり直したら、前の値を持ち越さない', () => {
    const watch = new PumpWatch()
    expect(watch.next(2500)).toBe(2500)
    watch.reset()
    expect(watch.next(0)).toBeNull()
  })
})

describe('ポンプの選択肢', () => {
  const texts = (...args: Parameters<typeof pumpOptions>) => pumpOptions(...args).map((o) => o.text)

  it('回っている端子を、速い順に並べる', () => {
    expect(texts(PORTS, null)).toEqual(['選ばない', '2520rpm(端子2)', '960rpm(端子1)', '740rpm(端子4)'])
    expect(texts([port(1, 1200, 'CPU Fan')], null)).toEqual(['選ばない', '1200rpm(CPU Fan)'])
  })

  it('選んでいる端子は、止まっていても、読めなくても、消えない', () => {
    expect(texts([port(1, 960), port(2, 0)], PUMP)).toEqual(['選ばない', '960rpm(端子1)', '停止(端子2)'])
    expect(texts([port(1, 960)], PUMP)).toEqual(['選ばない', '960rpm(端子1)', '端子2(今は読めません)'])
    for (const ports of [[port(2, 0)], [], null]) {
      expect(pumpOptions(ports, PUMP).some((o) => o.value === PUMP.id)).toBe(true)
    }
  })

  it('測っていなければ、選べない理由を出す', () => {
    expect(pumpOptions(null, null)).toEqual([{ value: '', text: '温度を測ると選べます' }])
    expect(texts(null, PUMP)).toEqual(['端子2'])
  })
})

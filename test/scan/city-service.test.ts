import { describe, expect, it, vi } from 'vitest'
import { CityService, type LaunchWalk } from '../../src/main/city-service'
import type { WalkReport } from '../../src/main/city/worker'
import type { DiskStatus } from '../../src/shared/disk'

const disk = (number: number, drive: string, asleep = false): DiskStatus & { number: number } => ({
  number,
  model: null,
  kind: 'HDD',
  usb: false,
  asleep,
  health: 'good',
  problem: null,
  temperature: null,
  hot: false,
  life: null,
  volumes: [{ drive, free: 300, total: 1000 }]
})
const report = (state: WalkReport['state'], size = 0): WalkReport => ({
  state,
  size,
  files: 0,
  blocks: [],
  buildings: []
})

function setUp() {
  const walks: { root: string; used: number; send: (r: WalkReport) => void; exit: () => void; end: () => void }[] = []
  const launch: LaunchWalk = ({ root, used }, send, exit) => {
    const end = vi.fn()
    walks.push({ root, used, send, exit, end })
    return end
  }
  const local = ['C:', 'D:']
  const service = new CityService(launch, () => local)
  const ids = service.mark([disk(0, 'C:'), disk(1, 'D:', true)]).map((d) => d.volumes[0]!.id)
  return { service, walks, local, c: ids[0]!, d: ids[1]! }
}

describe('街の走査の依頼', () => {
  it('渡した印のドライブだけを調べる。知らない印は断る', () => {
    const { service, walks, c } = setUp()
    for (const id of ['C:', 'C:\\Users', '', null, undefined, 1, { id: c }, [c], '__proto__']) {
      expect(() => service.start(id, true, () => {})).toThrow('選んだドライブがない')
    }
    expect(() => service.start(c, 'yes', () => {})).toThrow('wake')
    expect(walks).toHaveLength(0)
    expect(service.start(c, false, () => {})).toEqual({ status: 'started', run: 1, used: 700, total: 1000 })
    expect(walks.map((w) => [w.root, w.used])).toEqual([['C:\\', 700]])
  })

  it('外したドライブや、容量の違うディスクに替わったドライブは、前の印では調べない', () => {
    const { service, c } = setUp()
    const changed = disk(0, 'C:')
    changed.volumes = [{ drive: 'C:', free: 1, total: 2000 }]
    const [marked] = service.mark([changed])
    expect(() => service.start(c, false, () => {})).toThrow()
    expect(service.start(marked!.volumes[0]!.id, false, () => {}).status).toBe('started')
    service.mark([])
    expect(() => service.start(marked!.volumes[0]!.id, false, () => {})).toThrow()
  })

  it('同じ名前がネットワークドライブに替わっていたら、調べない', () => {
    const { service, walks, local, c } = setUp()
    local.shift()
    expect(() => service.start(c, false, () => {})).toThrow('つながっていない')
    expect(walks).toHaveLength(0)
  })

  it('休止中のディスクは、起こしてよいと答えたときだけ調べる', () => {
    const { service, walks, d } = setUp()
    expect(service.start(d, false, () => {})).toEqual({ status: 'asleep' })
    expect(walks).toHaveLength(0)
    expect(service.start(d, true, () => {}).status).toBe('started')
  })

  it('途中経過を番号付きで知らせ、終わったらプロセスを終わらせる', () => {
    const { service, walks, c } = setUp()
    const updates = vi.fn()
    service.start(c, false, updates)
    const [walk] = walks
    walk!.send(report('scanning', 10))
    expect(walk!.end).not.toHaveBeenCalled()
    walk!.send(report('done', 20))
    expect(walk!.end).toHaveBeenCalledTimes(1)
    walk!.exit() // 終わらせたことによるもの
    expect(updates.mock.calls.map(([u]) => [u.run, u.state, u.size])).toEqual([[1, 'scanning', 10], [1, 'done', 20]])
  })

  it('やめた後は、遅れて届いた途中経過を知らせない', () => {
    const { service, walks, c } = setUp()
    const updates = vi.fn()
    service.start(c, false, updates)
    service.stop()
    service.stop()
    expect(walks[0]!.end).toHaveBeenCalledTimes(1)
    walks[0]!.send(report('done'))
    walks[0]!.exit()
    expect(updates).not.toHaveBeenCalled()
  })

  it('次を始めると前を止め、前の分を混ぜない', () => {
    const { service, walks, c } = setUp()
    const [first, second] = [vi.fn(), vi.fn()]
    service.start(c, false, first)
    service.start(c, false, second)
    expect(walks[0]!.end).toHaveBeenCalled()
    walks[0]!.send(report('done'))
    walks[0]!.exit()
    expect(walks[1]!.end).not.toHaveBeenCalled()
    walks[1]!.send(report('scanning'))
    expect(first).not.toHaveBeenCalled()
    expect(second.mock.calls.map(([u]) => u.run)).toEqual([2])
  })

  it('走査のプロセスが思いがけず終わったら、ここまでの結果を添えて知らせる', () => {
    const { service, walks, c } = setUp()
    const updates = vi.fn()
    service.start(c, false, updates)
    walks[0]!.send(report('scanning', 10))
    walks[0]!.exit()
    expect(updates.mock.lastCall![0]).toMatchObject({ run: 1, state: 'failed', size: 10 })
  })
})

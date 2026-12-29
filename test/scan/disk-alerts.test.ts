import { describe, expect, it } from 'vitest'
import { DiskAlerts, healthSummary, type Alert } from '../../src/main/disk-alerts'
import type { WatchedDisk } from '../../src/main/pc/disks'

const disk = (overrides: Partial<WatchedDisk> = {}): WatchedDisk => ({
  number: 0,
  drives: ['D:', 'E:'],
  model: 'HDD-A',
  kind: 'HDD',
  usb: false,
  asleep: false,
  health: 'good',
  problem: null,
  temperature: null,
  hot: false,
  life: null,
  volumes: [],
  ...overrides
})
const damaged = { health: 'caution', problem: 'bad-sectors' } as const
const failing = { health: 'bad', problem: 'predicted-failure' } as const

function setUp() {
  const shown: Alert[] = []
  const alerts = new DiskAlerts((alert) => shown.push(alert))
  return { shown, check: (...disks: WatchedDisk[]) => alerts.check(disks) }
}

describe('ディスクの通知', () => {
  it('ドライブ名、種類、理由、勧めることを書き、型番は書かない', () => {
    const { shown, check } = setUp()
    check(disk(damaged), disk({ number: 1, drives: ['C:'], kind: null, model: 'SSD-B', ...failing }))
    expect(shown).toEqual([
      {
        title: 'ディスクに注意が必要です',
        body: 'D: E:(HDD) 傷んだ場所が見つかりました。大事なデータを、ほかの場所にも保存してください。'
      },
      {
        title: 'ディスクに異常があります',
        body: 'C: ディスクが故障を予告しています。すぐに、大事なデータをほかの場所に保存してください。'
      }
    ])
  })

  it('ドライブ名のないディスクは、型番で書く', () => {
    const { shown, check } = setUp()
    check(disk({ drives: [], ...damaged }), disk({ number: 1, drives: [], model: null, ...damaged }))
    expect(shown.map((a) => a.body.split(' ')[0])).toEqual(['HDD-A(HDD)', 'ディスク(HDD)'])
  })

  it('同じ状態は2度知らせず、悪くなったときと、理由が変わったときは知らせる', () => {
    const { shown, check } = setUp()
    check(disk(damaged))
    check(disk({ ...damaged, temperature: 40 }))
    check(disk({ health: 'unknown' }))
    check() // 抜いた
    check(disk(damaged))
    expect(shown).toHaveLength(1)
    check(disk({ health: 'caution', problem: 'media-errors' }))
    check(disk(failing))
    expect(shown).toHaveLength(3)
    check(disk(damaged))
    expect(shown).toHaveLength(3)
  })

  it('同じ型番のディスクが2台あれば、別々に知らせる', () => {
    const { shown, check } = setUp()
    check(disk(damaged), disk({ number: 1, drives: ['F:'] }))
    check(disk(damaged), disk({ number: 1, drives: ['F:'], ...damaged }))
    expect(shown.map((a) => a.body.slice(0, 2))).toEqual(['D:', 'F:'])
  })

  it('抜き差しで番号が変わっても、同じディスクは2度知らせない', () => {
    const { shown, check } = setUp()
    check(disk({ number: 2, ...damaged }))
    check(disk({ number: 3, ...damaged }))
    expect(shown).toHaveLength(1)
    check(disk({ number: 4, drives: [], ...damaged }), disk({ number: 5, drives: [], ...damaged }))
    expect(shown).toHaveLength(3) // ドライブ名がなければ、番号で見分ける
  })

  it('通知を出せなかったら、次に確かめたときに、もう一度試す', () => {
    const attempts: (() => void)[] = []
    const alerts = new DiskAlerts((_alert, onFailed) => attempts.push(onFailed))
    alerts.check([disk(damaged)])
    attempts[0]!()
    alerts.check([disk(damaged)])
    expect(attempts).toHaveLength(2)
    alerts.check([disk(damaged)])
    expect(attempts).toHaveLength(2)
  })

  it('壊れてドライブ名が読めなくなっても、同じディスクは2度知らせない', () => {
    const { shown, check } = setUp()
    check(disk(damaged))
    check(disk({ drives: ['E:'], ...damaged }))
    check(disk({ drives: [], ...damaged }))
    expect(shown).toHaveLength(1)
  })

  it('高温、読めない、予告の有無しか分からないだけでは知らせない', () => {
    const { shown, check } = setUp()
    check(disk({ hot: true }), disk({ health: 'unknown' }), disk({ health: 'no-warning' }))
    expect(shown).toEqual([])
  })
})

describe('アイコンに添える健康状態', () => {
  it('いちばん悪いものを出す', () => {
    expect(healthSummary([disk(), disk(damaged)])).toBe('注意')
    expect(healthSummary([disk(failing), disk(damaged)])).toBe('異常')
    expect(healthSummary([disk(), disk({ health: 'unknown' })])).toBe('正常')
  })

  it('まだ読んでいないディスクしかなければ「休止中」、1台もなければ「取得できません」', () => {
    expect(healthSummary([disk({ asleep: true, health: null })])).toBe('休止中')
    expect(healthSummary([])).toBe('取得できません')
  })
})

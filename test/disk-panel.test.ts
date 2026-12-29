import { describe, expect, it } from 'vitest'
import { formatBytes } from '../src/renderer/src/bytes'
import { diskNotes, isAlmostFull } from '../src/renderer/src/pc/disk-panel'
import { worstHealth, type DiskStatus } from '../src/shared/disk'

const GB = 1024 ** 3
const status = (overrides: Partial<DiskStatus> = {}): DiskStatus => ({
  model: '架空のディスク',
  kind: 'SSD',
  usb: false,
  asleep: false,
  health: 'good',
  problem: null,
  temperature: 40,
  hot: false,
  life: 90,
  volumes: [],
  ...overrides
})

describe('容量の書き方', () => {
  // 期待する値は、Windowsの関数(StrFormatByteSizeEx、切り捨て)で出したもの
  it.each([
    [0, '0 バイト'],
    [1536, '1.50 KB'],
    [102300, '99.9 KB'],
    [1000 * 1024, '0.97 MB'],
    [9.999 * GB, '9.99 GB'],
    [99.99 * GB, '99.9 GB'],
    [999.99 * GB, '999 GB'],
    [1000 * GB, '0.97 TB'],
    [1024 * GB, '1.00 TB'],
    [2.999 * 1024 * GB, '2.99 TB'],
    [1500 * 1024 * GB, '1.46 PB']
  ])('%dは%s', (bytes, text) => {
    expect(formatBytes(Math.floor(bytes))).toBe(text)
  })
})

describe('ディスクの欄', () => {
  it('種類、温度、残りの寿命を並べ、取れないものは「取得できません」と書く', () => {
    expect(diskNotes(status())).toEqual(['SSD', '40℃', '残りの寿命 90%'])
    expect(diskNotes(status({ kind: 'HDD', life: null, hot: true, temperature: 61 }))).toEqual([
      'HDD',
      '61℃(高温)'
    ])
    expect(diskNotes(status({ usb: true, temperature: null, life: null }))).toEqual([
      'SSD',
      'USB',
      '温度は取得できません',
      '残りの寿命は取得できません'
    ])
  })

  it('休止している間は、温度の代わりに「休止中」と書く', () => {
    const asleep = status({ kind: 'HDD', asleep: true, temperature: null, life: null, health: null })
    expect(diskNotes(asleep)).toEqual(['HDD', '休止中'])
  })

  it('畳んだときは、いちばん悪い状態を選ぶ', () => {
    const all = (...healths: DiskStatus['health'][]) =>
      worstHealth(healths.map((health) => status({ health })))
    expect(all('good', 'bad', 'caution')).toBe('bad')
    expect(all('unknown', 'good')).toBe('good')
    expect(all(null)).toBeNull()
    expect(all()).toBeNull()
  })

  it('空きが10%を切ったら、棒の色を変える', () => {
    expect(isAlmostFull({ drive: 'C:', free: 9, total: 100 })).toBe(true)
    expect(isAlmostFull({ drive: 'C:', free: 10, total: 100 })).toBe(false)
  })
})

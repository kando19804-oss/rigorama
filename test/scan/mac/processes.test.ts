import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { bundleOf, creatureOf, MAC_RULES, nameOf } from '../../../src/main/mac/apps'
import { groupRows, parseLength, parseRows, ProcessTable, type Row } from '../../../src/main/mac/process-table'
import { companyIn, describeApp } from '../../../src/main/mac/programs'
import { ProcessTracker } from '../../../src/main/pc/processes'

const BROWSER = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const HELPER = '/Applications/Google Chrome.app/Contents/Frameworks/X.framework/Helpers/Google Chrome Helper.app/Contents/MacOS/Google Chrome Helper'

describe('プロセスの一覧の読み解き', () => {
  it('長さを秒にする', () => {
    expect([parseLength('0:03.25'), parseLength('125:01.50'), parseLength('02:03'), parseLength('1-02:03:04')]).toEqual([
      ...[3.25, 7501.5, 123, 93784]
    ])
  })

  it('空白の入った名前も読み、おかしな行は飛ばす', () => {
    const output = '    1  32016   0:50.11 02:35:57 launchd\n  512 204800 125:01.50 1-02:03:04 Google Chrome He\n\nerror\n'
    expect(parseRows(output)).toEqual([
      { pid: 1, memory: 32016 * 1024, used: 50.11, age: 9357, name: 'launchd' },
      { pid: 512, memory: 204800 * 1024, used: 7501.5, age: 93784, name: 'Google Chrome He' }
    ])
  })
})

describe('アプリの見分け方', () => {
  it('いちばん外側のアプリまでを、場所にする', () => {
    expect(bundleOf(HELPER)).toBe('/Applications/Google Chrome.app')
    expect(nameOf(bundleOf(HELPER))).toBe('Google Chrome')
    expect(bundleOf('/usr/libexec/logd')).toBe('/usr/libexec/logd')
    expect(bundleOf('/Users/sample/my.app')).toBe('/Users/sample/my.app') // 中のものではない
  })

  it.each([
    ['Google Chrome', '/Applications/Google Chrome.app', 'small'],
    ['Safari', '/System/Volumes/Preboot/Cryptexes/App/System/Applications/Safari.app', 'small'],
    ['logd', '/usr/libexec/logd', 'shrimp'],
    ['Finder', '/System/Library/CoreServices/Finder.app', 'shrimp'],
    ['Notes', '/System/Applications/Notes.app', 'fish'],
    ['tool', '/usr/local/bin/tool', 'fish'],
    ['node', '/opt/homebrew/bin/node', 'fish'],
    ['Star Harbor', '/Users/sample/Library/Application Support/Steam/steamapps/common/Star Harbor/Star Harbor.app', 'big']
  ])('%s(%s)は%s', (name, path, kind) => expect(creatureOf(name, path)).toBe(kind))

  it('場所が分からなければ、決めない', () => expect(creatureOf('mystery', null)).toBeNull())

  it('「Idle」などの、Windowsでは数えない名前のアプリも数える', () => {
    const tracker = new ProcessTracker(() => '/Applications/IDLE.app', MAC_RULES)
    expect(tracker.update({ memory: [{ name: 'IDLE:10', value: 1 }], cpu: [] })).toMatchObject([{ name: 'IDLE', kind: 'fish' }])
  })
})

const row = (pid: number, more: Partial<Row> = {}): Row => ({ pid, memory: 10, used: 0, age: 100, name: 'x', ...more })

describe('アプリごとのまとめ', () => {
  const paths: Record<number, string> = { 10: HELPER, 11: BROWSER, 12: HELPER, 20: '/usr/libexec/logd', 21: '/usr/libexec/logd' }
  const pathOf = (pid: number): string | null => paths[pid] ?? null

  it('アプリの中のものは1つに、ほかは1つずつにする', () => {
    const groups = groupRows([row(10, { age: 90 }), row(11, { age: 100 }), row(12, { age: 5 }), row(20), row(21), row(30)], pathOf, new Map())
    expect(groups.map((g) => [g.name, g.chief.pid, g.members.length])).toEqual([
      ['Google Chrome', 11, 3],
      ['logd', 20, 1],
      ['logd', 21, 1],
      ['x', 30, 1]
    ])
  })

  it('代表は、動いている間は替えない', () => {
    const chiefs = new Map([['/Applications/Google Chrome.app', 12]])
    expect(groupRows([row(10), row(11), row(12, { age: 5 })], pathOf, chiefs)[0]!.chief.pid).toBe(12)
    expect(groupRows([row(12, { age: 5 }), row(11)], pathOf, chiefs)[0]!.chief.pid).toBe(12)
    expect(groupRows([row(10, { age: 9 }), row(11)], pathOf, chiefs)[0]!.chief.pid).toBe(11) // 終わったら、いちばん長いもの
  })
})

describe('1秒ごとの読み取り', () => {
  beforeEach(() => void vi.useFakeTimers())
  afterEach(() => void vi.useRealTimers())
  const line = (pid: number, kilobytes: number, used: string, age: string, name = 'app'): string => `${pid} ${kilobytes} ${used} ${age} ${name}`
  const setUp = (...outputs: string[][]) => {
    const next = (): string => (outputs.length > 1 ? outputs.shift()! : outputs[0]!).join('\n')
    const pathOf = vi.fn((pid: number): string | null => (pid === 9 ? '/usr/libexec/logd' : pid === 11 ? BROWSER : HELPER))
    const psNow = vi.fn(next)
    const table = new ProcessTable({ now: () => Date.now(), ps: async () => next(), psNow, pathOf })
    return { table, psNow, pathOf }
  }
  const pass = (): Promise<unknown> => vi.advanceTimersByTimeAsync(1000)

  it('1回目はCPUを空にし、2回目からは、前との差を足し合わせる', async () => {
    const { table } = setUp(
      [line(11, 100, '1:00.00', '10:00'), line(12, 50, '0:10.00', '09:00')],
      [line(11, 120, '1:00.17', '10:01'), line(12, 60, '0:10.68', '09:01')]
    )
    expect(table.read()).toEqual({ memory: [{ name: 'Google Chrome:11', value: 150 * 1024 }], cpu: [] })
    await pass()
    const { memory, cpu } = table.read()
    expect(memory).toEqual([{ name: 'Google Chrome:11', value: 180 * 1024 }])
    expect(cpu[0]!.value).toBeCloseTo(100) // 850ミリ秒で、合わせて0.85秒
    table.close()
  })

  it('番号が使い回されたら、前の値とは比べず、場所も調べ直す', async () => {
    const { table, pathOf } = setUp([line(9, 1, '5:00.00', '50:00', 'old')], [line(9, 1, '0:00.10', '00:00', 'new')])
    table.read()
    await pass()
    expect(table.read().cpu[0]!.value).toBeLessThan(20)
    expect(pathOf).toHaveBeenCalledTimes(2)
    table.close()
  })

  it('しばらく休んだ後は、古い値を出さずに、その場で読み直す', async () => {
    const { table, psNow } = setUp([line(9, 1, '0:00.00', '50:00')])
    table.read()
    await vi.advanceTimersByTimeAsync(60_000)
    table.read()
    expect(psNow).toHaveBeenCalledTimes(2)
    table.close()
  })

  it('閉じたら読むのをやめる', async () => {
    const { table, pathOf } = setUp([line(9, 1, '0:00.00', '50:00')], [line(9, 1, '0:00.00', '50:01'), line(11, 1, '0:00.00', '00:00')])
    table.read()
    table.close()
    await vi.advanceTimersByTimeAsync(10_000)
    expect(pathOf).toHaveBeenCalledTimes(1)
  })

  it('読めなくても、次にまた試す', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const ps = vi.fn(() => Promise.reject(new Error('読めない')))
    const table = new ProcessTable({ now: () => Date.now(), ps, psNow: () => line(9, 1, '0:00.00', '50:00'), pathOf: () => null })
    table.read()
    await pass()
    table.read()
    await pass()
    expect(ps).toHaveBeenCalledTimes(2)
    expect(warn).toHaveBeenCalled()
    table.close()
    warn.mockRestore()
  })

  it('動いている長さは、代表のもの。読んだ後に過ぎた分も足す', async () => {
    const { table } = setUp([line(11, 1, '0:00.00', '10:00'), line(12, 1, '0:00.00', '09:00')])
    table.read()
    await vi.advanceTimersByTimeAsync(500)
    expect(table.ages()).toEqual([{ name: 'Google Chrome:11', value: 600.5 }])
    table.close()
  })
})

describe('アプリの紹介', () => {
  it.each([
    ['Copyright © 2011–2026 Sample Inc.', 'Sample Inc.'],
    ['1.2.3, Copyright © 2003-2026 Sample Inc.', 'Sample Inc.'],
    ['Copyright (C) 2026 Sample. All rights reserved', 'Sample'],
    ['© 2019, 2021-present Sample Studio. All rights reserved.', 'Sample Studio'],
    ['Copyright 2024 by サンプル株式会社', 'サンプル株式会社']
  ])('「%s」の会社名は「%s」', (text, company) => expect(companyIn(text)).toBe(company))

  it('短くまとまらなければ、出さない', () => {
    expect(companyIn('Copyright © 2020')).toBeNull()
    expect(companyIn(`© ${'長い説明 '.repeat(30)}`)).toBeNull()
  })

  it('分類を説明にし、著作権の表示がなければ、会社名を出さない', () => {
    expect(describeApp({ LSApplicationCategoryType: 'public.app-category.productivity' })).toEqual({ description: '仕事効率化', company: null })
    expect(describeApp({ LSApplicationCategoryType: 'public.app-category.puzzle-games' }).description).toBe('ゲーム')
    expect(describeApp({ LSApplicationCategoryType: 'unknown', CFBundleGetInfoString: '1.2.3' })).toEqual({ description: null, company: null })
    expect(describeApp(null)).toEqual({ description: null, company: null })
  })
})

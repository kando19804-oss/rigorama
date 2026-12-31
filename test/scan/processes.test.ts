import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ProcessReading } from '../../src/main/pc/pdh'
import {
  agreed,
  creatureOf,
  isProgram,
  parseInstance,
  ProcessMonitor,
  ProcessTracker,
  WINDOWS_RULES,
  type ProcessSources
} from '../../src/main/pc/processes'
import { decodeLanguages, decodeServices, programOf, type Programs } from '../../src/main/pc/programs'
import { toTime } from '../../src/main/pc/sign-in'
import type { ProcessUpdate } from '../../src/shared/processes'

const WINDOWS = 'C:\\Windows'
const MEMORY = { used: 10, total: 16 }
const kind = (name: string, path: string | null) => creatureOf(name, path, WINDOWS)

/** [名前と番号, メモリ, CPU]。CPUを省くと、まだ測れないもの。 */
const reading = (...rows: [string, number, number?][]): ProcessReading => ({
  memory: rows.map(([name, value]) => ({ name, value })),
  cpu: rows.flatMap(([name, , value]) => (value === undefined ? [] : [{ name, value }]))
})

describe('プロセスの名前', () => {
  it('最後の「:」の後ろを番号とする', () => {
    expect(parseInstance('chrome:1234')).toEqual({ name: 'chrome', pid: 1234 })
    expect(parseInstance('a: b:c:56')).toEqual({ name: 'a: b:c', pid: 56 })
    expect(parseInstance('架空の アプリ:7')).toEqual({ name: '架空の アプリ', pid: 7 })
  })

  it('合計と、アプリではないものは除く', () => {
    for (const name of ['_Total', 'Idle:0', 'Memory Compression:2000', 'Registry:200', 'Secure System:180', ':5', '']) {
      expect(parseInstance(name)).toBeNull()
    }
  })
})

describe('生き物の種類', () => {
  it('場所と名前から決める', () => {
    expect(kind('chrome', null)).toBe('small')
    expect(kind('MSEDGE', 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe')).toBe('small')
    expect(kind('svchost', 'C:\\WINDOWS\\System32\\svchost.exe')).toBe('shrimp')
    expect(kind('explorer', 'c:\\windows\\explorer.exe')).toBe('shrimp')
    expect(kind('editor', 'C:\\Program Files\\Editor\\editor.exe')).toBe('fish')
    expect(kind('star', 'D:\\SteamLibrary\\steamapps\\common\\Star\\star.exe')).toBe('big')
    expect(kind('star', 'C:\\Program Files\\Epic Games\\Star\\Binaries\\star.exe')).toBe('big')
  })

  it('場所が分からなければ、決めない', () => {
    expect(kind('star', null)).toBeNull()
  })

  it('似た名前のフォルダーと、名前が同じだけのファイルに引っかからない', () => {
    expect(kind('tool', 'C:\\WindowsTools\\tool.exe')).toBe('fish')
    expect(kind('steamapps', 'C:\\Tools\\steamapps')).toBe('fish')
  })

  it.each([
    ['steam', 'C:\\Program Files (x86)\\Steam\\steam.exe'],
    ['EpicGamesLauncher', 'C:\\Program Files (x86)\\Epic Games\\Launcher\\Portal\\EpicGamesLauncher.exe'],
    ['RiotClientServices', 'C:\\Riot Games\\Riot Client\\RiotClientServices.exe'],
    ['Agent', 'C:\\ProgramData\\Battle.net\\Agent\\Agent.8000\\Agent.exe'],
    ['UnityCrashHandler64', 'D:\\SteamLibrary\\steamapps\\common\\Star\\UnityCrashHandler64.exe'],
    ['EasyAntiCheat_EOS', 'D:\\SteamLibrary\\steamapps\\common\\Star\\EasyAntiCheat_EOS.exe'],
    ['wallpaper64', 'D:\\SteamLibrary\\steamapps\\common\\wallpaper_engine\\wallpaper64.exe']
  ])('ゲームと同じフォルダーにあっても、%s はゲームとしない', (name, path) => {
    expect(kind(name, path)).toBe('fish')
  })

  it('実行ファイルの名前が違えば、別のプログラムと見なす', () => {
    const is = (file: string, name: string, pid = 12345) => isProgram(`C:\\A\\${file}`, { name, pid })
    expect(is('Editor.EXE', 'editor')).toBe(true)
    expect(is('tool(x64).exe', 'tool[x64]')).toBe(true)
    expect(is('tank.exe.exe', 'tank.exe')).toBe(true)
    expect(is('saver.scr', 'saver.scr')).toBe(true)
    expect(is('other.exe', 'editor')).toBe(false)
    expect(is('editor2.exe', 'editor')).toBe(false)
  })

  it('長い名前は途中で切れて届くので、始まりが同じなら合うと見なす', () => {
    const is = (length: number, shown: number) =>
      isProgram(`C:\\A\\${'a'.repeat(length)}.exe`, { name: 'a'.repeat(shown), pid: 12345 })
    expect([is(58, 58), is(59, 58), is(90, 58)]).toEqual([true, true, true])
    expect(is(58, 57)).toBe(false)
  })
})

describe('同じプロセスかどうか', () => {
  const paths: Record<number, string> = {
    10: 'C:\\Apps\\editor.exe',
    11: 'C:\\Apps\\editor.exe',
    20: 'C:\\Games\\GOG Games\\star.exe'
  }
  const track = () => {
    const pathOf = vi.fn((pid: number) => paths[pid] ?? null)
    return { pathOf, tracker: new ProcessTracker(pathOf) }
  }

  it('場所を調べるのは、見つけたときの1回だけ', () => {
    const { pathOf, tracker } = track()
    const [first] = tracker.update(reading(['editor:10', 100]))
    const [second] = tracker.update(reading(['editor:10', 200, 250]))
    expect(first).toEqual({ id: 1, name: 'editor', kind: 'fish', memory: 100, cpu: null, hung: false, age: null })
    expect(second).toEqual({ id: 1, name: 'editor', kind: 'fish', memory: 200, cpu: 250, hung: false, age: null })
    expect(pathOf).toHaveBeenCalledTimes(1)
  })

  it('番号が使い回されたら、別のものにする', () => {
    const { tracker } = track()
    tracker.update(reading(['editor:10', 1]))
    const [other] = tracker.update(reading(['star:10', 1]))
    expect(other).toMatchObject({ id: 2, name: 'star', kind: 'shrimp' }) // 場所の名前が合わないので、読めないのと同じ
    tracker.update(reading())
    expect(tracker.update(reading(['editor:10', 1]))[0]!.id).toBe(3)
    expect(tracker.find(1)).toBeNull()
  })

  it('同じアプリの一部だけ場所を読めなくても、魚とエビに分けない', () => {
    const { tracker } = track()
    const kinds = (...rows: [string, number][]) => tracker.update(reading(...rows)).map((p) => p.kind)
    expect(kinds(['Editor:99', 1], ['editor:10', 1], ['secret:98', 1])).toEqual(['fish', 'fish', 'shrimp'])
    expect(kinds(['Editor:99', 1], ['secret:98', 1], ['editor:97', 1])).toEqual(['fish', 'shrimp', 'fish'])
  })

  it('場所を読めないものが先に動いていても、後から読めたほうに合わせる', () => {
    const { tracker } = track()
    const first = tracker.update(reading(['editor:99', 1], ['secret:98', 1]))
    expect(first.map((p) => p.kind)).toEqual(['shrimp', 'shrimp'])
    const next = tracker.update(reading(['editor:99', 1], ['secret:98', 1], ['editor:10', 1]))
    expect(next.map((p) => p.kind)).toEqual(['fish', 'shrimp', 'fish'])
    expect(next[0]!.id).toBe(first[0]!.id)
  })

  it('同じ名前のものの種類が食い違っても、見つけた順番によらずに決める', () => {
    const paths: Record<number, string> = { 1: `${process.env.SystemRoot ?? 'C:\\Windows'}\\tool.exe`, 2: 'C:\\Apps\\tool.exe' }
    const kindsOf = (...pids: number[]) => {
      const list = pids.map((pid): [string, number] => [`tool:${pid}`, 1])
      return new ProcessTracker((pid) => paths[pid] ?? null).update(reading(...list)).map((p) => p.kind)
    }
    expect(kindsOf(9, 1, 2)[0]).toBe('fish')
    expect(kindsOf(9, 2, 1)[0]).toBe('fish')
  })

  it('固まっているものに印を付ける', () => {
    const { tracker } = track()
    const rows = reading(['editor:10', 1], ['secret:98', 1])
    expect(tracker.update(rows, new Set([98, 5])).map((p) => p.hung)).toEqual([false, true])
    expect(tracker.update(rows).map((p) => p.hung)).toEqual([false, false])
  })

  it('0個でも500個でも、おかしな名前でも崩れない', () => {
    const { tracker } = track()
    expect(tracker.update(reading())).toEqual([])
    const many = Array.from({ length: 500 }, (_, i): [string, number] => [`app ${i % 90}:${1000 + i}`, i])
    expect(new Set(tracker.update(reading(...many)).map((p) => p.id)).size).toBe(500)
    const [odd, blank] = tracker.update(reading(['a\u202Eexe.txt:5', -1], ['\u200B:6', 1]))
    expect(odd).toMatchObject({ name: 'a exe.txt', memory: 0 })
    expect(blank!.name).toBe('名前のないプロセス')
  })
})

describe('サインインした時刻', () => {
  it('Windowsの時刻を直す。0なら、分からない', () => {
    expect(toTime(116_444_736_010_000_000n)).toBe(1000) // 1970年が始まって1秒
    expect(toTime(0n)).toBeNull()
  })
})

describe('プログラムの正体', () => {
  it('サービスを始める命令から、引数を捨てて場所だけを取り出す', () => {
    expect(programOf('"C:\\Program Files\\A b\\a.exe" -key secret')).toBe('C:\\Program Files\\A b\\a.exe')
    expect(programOf('C:\\Windows\\system32\\svchost.exe -k netsvcs')).toBe('C:\\Windows\\system32\\svchost.exe')
    expect(programOf('C:\\Program Files\\A b\\a.exe')).toBe('C:\\Program Files\\A b\\a.exe')
    expect(programOf('')).toBeNull()
  })

  it('サービスの表を読み、範囲の外を指す行は飛ばす', () => {
    const start = 0x20000n
    const items = Buffer.alloc(56 * 3 + 16)
    const at = 56 * 3
    items.write('a\0', at, 'utf16le')
    items.write('B\0', at + 4, 'utf16le')
    for (const [row, name, pid] of [[0, start + BigInt(at), 7], [1, 0x99999999n, 8], [2, start + BigInt(at), 7]] as const) {
      items.writeBigUInt64LE(name, row * 56)
      items.writeBigUInt64LE(start + BigInt(at + 4), row * 56 + 8)
      items.writeUInt32LE(pid, row * 56 + 44)
    }
    const service = { name: 'a', label: 'B' }
    expect(decodeServices(items, start, 3)).toEqual(new Map([[7, [service, service]]]))
    expect(decodeServices(items, start, 99).size).toBe(1) // 数が大きすぎても、表の外は読まない
  })

  it('使う言葉の表を読む', () => {
    expect(decodeLanguages(Buffer.from([0x11, 0x04, 0xb0, 0x04, 0x09]))).toEqual(['041104b0'])
  })

  it('読めたものがすべて同じときだけ、説明文を出す', () => {
    const a = { description: '説明', company: null }
    expect(agreed([a, null, { ...a }])).toEqual(a)
    expect(agreed([a, { ...a, company: '会社' }])).toEqual({ description: null, company: null })
    expect(agreed([null])).toEqual({ description: null, company: null })
  })
})

describe('水槽を開いている間の読み取り', () => {
  beforeEach(() => void vi.useFakeTimers())
  afterEach(() => void vi.useRealTimers())

  const programs = (overrides: Partial<Programs> = {}): Programs => ({
    pathOf: (pid) => (pid < 50 ? `C:\\Apps\\app${pid}.exe` : null),
    services: () => new Map(),
    servicePath: () => null,
    versionOf: async (path) => ({ description: `${path}の説明`, company: '架空の会社' }),
    ...overrides
  })
  const setUp = (own: Partial<Programs> = {}, rows = reading(['app1:1', 5, 300], ['app60:60', 5])) => {
    const read = vi.fn((): ProcessReading | null => rows)
    const close = vi.fn()
    const ages = vi.fn((): { name: string; value: number }[] | null => [{ name: 'app1:1', value: 100 }])
    const signIn = vi.fn((): number | null => Date.now() - 3600_000)
    const gpu = { read: vi.fn((_skip: ReadonlySet<number>): number | null => 30), close: vi.fn() }
    const sources: ProcessSources = {
      rules: WINDOWS_RULES,
      counters: () => ({ read, close }),
      programs: () => programs(own),
      hung: () => () => new Set(),
      memory: () => MEMORY,
      ages,
      signIn,
      gpu: () => gpu,
      ownPids: () => new Set([7]),
      localDrives: () => ['C:']
    }
    const received: ProcessUpdate[] = []
    return { read, close, ages, signIn, gpu, received, sources, monitor: new ProcessMonitor((u) => received.push(u), sources) }
  }

  it('開くとすぐに1回目を返し、その後は1秒ごとに知らせる', () => {
    const { monitor, received } = setUp()
    const first = monitor.start()
    expect(first.run).toBe(1)
    expect(first.processes).toHaveLength(2)
    expect(first.processes![0]!.cpu).toBe(300) // 1コアを超えても、切り捨てない
    vi.advanceTimersByTime(3000)
    expect(received).toHaveLength(3)
  })

  it('止めた後と、休んでいる間は知らせない', () => {
    const { monitor, received, close } = setUp()
    monitor.resume() // 開いていなければ、何も始まらない
    vi.advanceTimersByTime(3000)
    expect(received).toHaveLength(0)
    monitor.start()
    monitor.pause()
    vi.advanceTimersByTime(3000)
    expect(received).toHaveLength(0)
    monitor.resume()
    vi.advanceTimersByTime(2000)
    expect(received).toHaveLength(2)
    monitor.stop()
    monitor.resume()
    vi.advanceTimersByTime(3000)
    expect(received).toHaveLength(2)
    expect(close).toHaveBeenCalledTimes(1)
  })

  it('開き直すと、番号が変わる', () => {
    const { monitor, received } = setUp()
    monitor.start()
    expect(monitor.start().run).toBe(2)
    vi.advanceTimersByTime(1000)
    expect(received.map((u) => u.run)).toEqual([2]) // 二重には動かない
  })

  it('窓と壁紙で、同じ読み取りを分け合う', () => {
    const { monitor, read } = setUp()
    const first = monitor.join() // まだなら、始める
    expect([first.run, monitor.isOpen]).toEqual([1, true])
    vi.advanceTimersByTime(1000)
    const reads = read.mock.calls.length
    const shared = monitor.join()
    expect([shared.run, shared.processes?.map((p) => p.id)]).toEqual([1, first.processes?.map((p) => p.id)])
    expect(read).toHaveBeenCalledTimes(reads) // 新しくは読まない
    vi.advanceTimersByTime(3000)
    expect(read).toHaveBeenCalledTimes(reads + 3)
  })

  it('休んでいた間の古い値は、分け合わない', () => {
    const { monitor } = setUp()
    monitor.join()
    monitor.pause()
    expect(monitor.latest).toBeNull()
    monitor.resume()
    vi.advanceTimersByTime(1000)
    expect(monitor.latest?.run).toBe(1)
    monitor.stop()
    expect([monitor.latest, monitor.isOpen]).toEqual([null, false])
  })

  it('動いている長さは、森を見始めたときと、新しいものが現れたときだけ読む', () => {
    const { monitor, received, read, ages, signIn } = setUp()
    const agesOf = (update: ProcessUpdate) => update.processes!.map((p) => p.age)
    expect(agesOf(monitor.join())).toEqual([null, null])
    vi.advanceTimersByTime(3000)
    expect([ages, signIn].map((f) => f.mock.calls.length)).toEqual([0, 0]) // 水槽だけなら、読まない
    monitor.watchAges(true)
    const first = monitor.join()
    expect(agesOf(first)).toEqual([100, null]) // 読めないものがあっても、ほかは出す
    expect(first.signedIn).toBe(3600)
    vi.advanceTimersByTime(5000)
    expect(agesOf(received.at(-1)!)).toEqual([105, null])
    expect(received.at(-1)!.signedIn).toBe(3605)
    expect([ages, signIn].map((f) => f.mock.calls.length)).toEqual([1, 1])

    read.mockReturnValue(reading(['app1:1', 5], ['app60:60', 5], ['app2:2', 5]))
    ages.mockReturnValue([{ name: 'app1:1', value: 999 }, { name: 'app2:2', value: 0.5 }])
    vi.advanceTimersByTime(4000)
    expect(agesOf(received.at(-1)!)).toEqual([109, null, 3.5]) // 前に読んだ分は変えない
    expect(ages).toHaveBeenCalledTimes(2)
    monitor.watchAges(true)
    expect(signIn).toHaveBeenCalledTimes(1)

    monitor.watchAges(false)
    expect([agesOf(monitor.join()), monitor.join().signedIn]).toEqual([[null, null, null], null]) // すぐに消える
    vi.advanceTimersByTime(1000)
    expect([agesOf(received.at(-1)!), received.at(-1)!.signedIn]).toEqual([[null, null, null], null])
    monitor.watchAges(true)
    expect(agesOf(monitor.join())).toEqual([999, null, 0.5])
  })

  it('GPUの使用率は、星空を見ている間だけ、自分の分を除いて読む', () => {
    const { monitor, received, gpu } = setUp()
    monitor.join()
    vi.advanceTimersByTime(2000)
    expect([received.at(-1)!.gpu, gpu.read.mock.calls.length]).toEqual([null, 0])
    monitor.watchGpu(true)
    vi.advanceTimersByTime(1000)
    expect(received.at(-1)!.gpu).toBeNull() // 前回との差で決まるので、初めの1回は分からない
    vi.advanceTimersByTime(1000)
    expect(received.at(-1)!.gpu).toBe(30)
    expect(gpu.read).toHaveBeenLastCalledWith(new Set([7]))
    monitor.watchGpu(false)
    expect([monitor.join().gpu, gpu.close.mock.calls.length]).toEqual([null, 1]) // すぐに消える
    vi.advanceTimersByTime(2000)
    expect([received.at(-1)!.gpu, gpu.read.mock.calls.length]).toEqual([null, 1])
  })

  it('GPUの使用率を読めなくても、ほかの値は出し、毎秒はくり返さない', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { monitor, received, gpu } = setUp()
    gpu.read.mockImplementation(() => {
      throw new Error('試験')
    })
    monitor.watchGpu(true)
    monitor.join()
    vi.advanceTimersByTime(5000)
    expect(received.map((u) => [u.gpu, u.processes?.length])).toEqual(Array(5).fill([null, 2]))
    expect([gpu.read.mock.calls.length, gpu.close.mock.calls.length]).toEqual([1, 1])
    warn.mockRestore()
  })

  it('途中でPCの時計が直されても、長さの進み方は変わらない', () => {
    const { monitor, received } = setUp()
    monitor.watchAges(true)
    monitor.join()
    for (const hours of [9, -20]) {
      vi.setSystemTime(Date.now() + hours * 3600_000)
      vi.advanceTimersByTime(1000)
    }
    expect([received.at(-1)!.processes![0]!.age, received.at(-1)!.signedIn]).toEqual([102, 3602])
  })

  it('動いている長さなどを読めなくても、ほかの値は出し、毎秒はくり返さない', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { monitor, received, ages, signIn } = setUp()
    for (const source of [ages, signIn]) {
      source.mockImplementation(() => {
        throw new Error('試験')
      })
    }
    monitor.watchAges(true)
    expect(monitor.join()).toMatchObject({ signedIn: null, processes: [{ age: null }, { age: null }] })
    vi.advanceTimersByTime(3000)
    expect(received.map((u) => u.processes?.length)).toEqual([2, 2, 2])
    expect(ages).toHaveBeenCalledTimes(1)
    warn.mockRestore()
  })

  it('読めなければ、nullを知らせる', () => {
    const { monitor, read, received, sources } = setUp()
    monitor.start()
    read.mockReturnValueOnce(null).mockImplementationOnce(() => {
      throw new Error('試験')
    })
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.advanceTimersByTime(3000)
    expect(received.map((u) => u.processes?.length ?? null)).toEqual([null, null, 2])
    expect(received.map((u) => u.memory)).toEqual([MEMORY, MEMORY, MEMORY]) // PC全体のメモリは、いつも出せる
    const broken = new ProcessMonitor(() => {}, {
      ...sources,
      counters: () => {
        throw new Error('試験')
      }
    })
    expect(broken.start().processes).toBeNull()
  })

  it('読み始められなければ、30秒ごとにもう一度試す。やめたら試さない', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { sources, received } = setUp()
    const counters = vi.fn(sources.counters).mockImplementationOnce(() => {
      throw new Error('試験')
    })
    const monitor = new ProcessMonitor((u) => received.push(u), { ...sources, counters })
    expect(monitor.start().processes).toBeNull()
    vi.advanceTimersByTime(29_000)
    expect(received).toHaveLength(0)
    vi.advanceTimersByTime(3000)
    expect(received.map((u) => u.processes?.length)).toEqual([2, 2, 2])
    expect(received.map((u) => u.run)).toEqual([1, 1, 1]) // 待っている画面が、そのまま受け取れる
    monitor.stop()
    counters.mockImplementationOnce(() => {
      throw new Error('試験')
    })
    monitor.start()
    monitor.stop()
    vi.advanceTimersByTime(60_000)
    expect(received).toHaveLength(3)
  })

  it('固まっているものを調べられなくても、ほかの値は出す', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { sources, received } = setUp()
    const find = vi.fn(() => {
      throw new Error('試験')
    })
    const monitor = new ProcessMonitor((u) => received.push(u), { ...sources, hung: () => find })
    expect(monitor.start().processes!.map((p) => p.hung)).toEqual([false, false])
    warn.mockClear()
    vi.advanceTimersByTime(3000)
    expect(received).toHaveLength(3)
    expect(warn).not.toHaveBeenCalled() // 毎秒くり返し失敗しない
    expect(find).toHaveBeenCalledTimes(1)
    monitor.start()
    expect(find).toHaveBeenCalledTimes(2) // 開き直せば、もう一度試す
  })

  it('選んだものの説明文と会社名を返す', async () => {
    const { monitor } = setUp()
    const [app, blind] = monitor.start().processes!
    await expect(monitor.describe([app!.id])).resolves.toEqual({
      description: 'C:\\Apps\\app1.exeの説明',
      company: '架空の会社',
      services: [],
      moreServices: 0
    })
    await expect(monitor.describe([blind!.id])).resolves.toMatchObject({ description: null, company: null })
  })

  it('場所を読めなければ、サービスの一覧に書かれた場所を使う', async () => {
    const services = () => new Map([[60, [{ name: 'svc', label: '架空のサービス' }]]])
    const own = setUp({ services, servicePath: () => 'C:\\Hidden\\app60.exe' })
    await expect(own.monitor.describe([own.monitor.start().processes![1]!.id])).resolves.toEqual({
      description: 'C:\\Hidden\\app60.exeの説明',
      company: '架空の会社',
      services: ['架空のサービス'],
      moreServices: 0
    })
    const other = setUp({ services, servicePath: () => 'C:\\Hidden\\other.exe' }) // 別のプログラム
    await expect(other.monitor.describe([other.monitor.start().processes![1]!.id])).resolves.toMatchObject({
      description: null,
      services: ['架空のサービス']
    })
  })

  it('サービスが多ければ、はじめの5つと残りの数を返す', async () => {
    const many = Array.from({ length: 8 }, (_, i) => ({ name: `s${i}`, label: i ? `サービス${i}` : '' }))
    const { monitor } = setUp({ services: () => new Map([[60, many]]) })
    const detail = await monitor.describe([monitor.start().processes![1]!.id])
    expect(detail.services).toEqual(['s0', 'サービス1', 'サービス2', 'サービス3', 'サービス4'])
    expect(detail.moreServices).toBe(3)
  })

  it.each(['\\\\server\\share\\app1.exe', 'Z:\\app1.exe', '\\\\?\\C:\\app1.exe'])('%s は読まない', async (path) => {
    const versionOf = vi.fn(async () => ({ description: 'x', company: 'x' }))
    const { monitor } = setUp({ pathOf: () => path, versionOf })
    await expect(monitor.describe([monitor.start().processes![0]!.id])).resolves.toMatchObject({ description: null })
    expect(versionOf).not.toHaveBeenCalled()
  })

  it('知らない印と、おかしな依頼を断る', async () => {
    const { monitor } = setUp()
    const [app] = monitor.start().processes!
    for (const ids of [[999], [], 'x', null, ['1'], [{}], Array.from({ length: 10_001 }, () => app!.id)]) {
      await expect(monitor.describe(ids)).rejects.toThrow()
    }
    await expect(monitor.describe([999, app!.id])).resolves.toMatchObject({ company: '架空の会社' })
    monitor.stop()
    await expect(monitor.describe([app!.id])).rejects.toThrow()
  })

  it('同じファイルの返事を待っている間は、重ねて尋ねない', async () => {
    let answer = (_info: { description: string; company: string }): void => {}
    const versionOf = vi.fn(() => new Promise<{ description: string; company: string }>((r) => (answer = r)))
    const { monitor } = setUp({ versionOf })
    const { id } = monitor.start().processes![0]!
    const both = Promise.all([monitor.describe([id, id]), monitor.describe([id])])
    expect(versionOf).toHaveBeenCalledTimes(1)
    answer({ description: '説明', company: '会社' })
    expect((await both).map((d) => d.description)).toEqual(['説明', '説明'])
    void monitor.describe([id])
    expect(versionOf).toHaveBeenCalledTimes(2) // 終わった後は、もう一度読む
  })

  it('バージョン情報を読めなくても、失敗にしない', async () => {
    const { monitor } = setUp({ versionOf: () => Promise.reject(new Error('試験')) })
    await expect(monitor.describe([monitor.start().processes![0]!.id])).resolves.toMatchObject({ description: null })
  })

  it('表示を偽装できる文字は取り除く', async () => {
    const { monitor } = setUp({ versionOf: async () => ({ description: 'a\u202Eb\0', company: ' \u200B ' }) })
    await expect(monitor.describe([monitor.start().processes![0]!.id])).resolves.toMatchObject({ description: 'a b', company: null })
  })
})

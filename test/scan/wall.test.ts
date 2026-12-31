import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readingFor, type Viewers } from '../../src/main/reading'
import { Attempts } from '../../src/main/wall/attempts'
import { checkPoints, isCovered, type Area } from '../../src/main/wall/cover'
import { WallKeeper } from '../../src/main/wall/keeper'
import { DEFAULT_WALL, parseWallSettings, type WallSettings } from '../../src/shared/wallpaper'

const SCREEN: Area = { x: 0, y: 0, width: 1920, height: 1080 }
/** 窓をいくつか重ねた画面で、デスクトップが見えている点か。 */
const bareAround =
  (...windows: [left: number, top: number, right: number, bottom: number][]) =>
  (x: number, y: number): boolean =>
    !windows.some(([left, top, right, bottom]) => x >= left && x < right && y >= top && y < bottom)
const TASKBAR = [0, 1032, 1920, 1080] as const

describe('隠れているか', () => {
  it('点は、画面の中に等しい間隔で並ぶ', () => {
    const points = checkPoints({ x: -1920, y: 200, width: 1920, height: 1080 })
    expect(points).toHaveLength(128)
    expect(points[0]).toEqual([-1860, 267])
    expect(points.at(-1)).toEqual([-60, 1212])
    for (const [x, y] of points) {
      expect(x >= -1920 && x < 0 && y >= 200 && y < 1280).toBe(true)
    }
  })

  it('何も開いていないか、一部だけが隠れていれば、見えている', () => {
    expect(isCovered(SCREEN, bareAround([...TASKBAR]))).toBe(false)
    expect(isCovered(SCREEN, bareAround([...TASKBAR], [0, 0, 1920, 900]))).toBe(false)
    expect(isCovered(SCREEN, bareAround([...TASKBAR], [0, 0, 1700, 1032]))).toBe(false)
  })

  it('最大化、左右と4つに並べた窓、全画面のどれでも、隠れている', () => {
    expect(isCovered(SCREEN, bareAround([...TASKBAR], [0, 0, 1920, 1032]))).toBe(true)
    expect(isCovered(SCREEN, bareAround([...TASKBAR], [0, 0, 959, 1032], [961, 0, 1920, 1032]))).toBe(true)
    const quarters = [0, 961].flatMap((x) => [0, 517].map((y): [number, number, number, number] => [x, y, x + 959, y + 515]))
    expect(isCovered(SCREEN, bareAround([...TASKBAR], ...quarters))).toBe(true)
    expect(isCovered(SCREEN, bareAround([0, 0, 1920, 1080]))).toBe(true)
  })

  it('見えている点が1つ見つかれば、残りは調べない', () => {
    const isBare = vi.fn(() => true)
    isCovered(SCREEN, isBare)
    expect(isBare).toHaveBeenCalledTimes(1)
  })
})

describe('入れ直し', () => {
  it('1分の間に3回だめなら、やめる', () => {
    const attempts = new Attempts()
    expect(attempts.fail(0)).toBe(3000)
    expect(attempts.fail(3000)).toBe(20_000)
    expect(attempts.fail(23_000)).toBeNull()
  })

  it('間が空けば、数え直す', () => {
    const attempts = new Attempts()
    attempts.fail(0)
    attempts.fail(30_000)
    expect(attempts.fail(60_000)).toBe(20_000) // 初めの1回は、もう1分前
    attempts.forget()
    expect(attempts.fail(61_000)).toBe(3000)
  })
})

describe('読むもの', () => {
  it('窓と壁紙のどちらかが見ているものだけを読む', () => {
    const closed = { window: 'closed', place: null } as const
    expect(readingFor({ ...closed, wall: null })).toEqual({ metrics: false, processes: 'off', ages: false, gpu: false, sensors: false })
    expect(readingFor({ ...closed, wall: 'pc' })).toEqual({ metrics: true, processes: 'off', ages: false, gpu: false, sensors: true })
    expect(readingFor({ ...closed, wall: 'tank' })).toEqual({ metrics: false, processes: 'on', ages: false, gpu: false, sensors: false })
    expect(readingFor({ window: 'shown', place: null, wall: 'pc' }).processes).toBe('off')
    expect(readingFor({ window: 'shown', place: 'tank', wall: null })).toEqual({ metrics: true, processes: 'on', ages: false, gpu: false, sensors: true })
  })

  it('最小化の間は、壁紙に映していない限り休む', () => {
    const minimized = { window: 'hidden', place: 'tank' } as const
    expect(readingFor({ ...minimized, wall: null })).toEqual({ metrics: false, processes: 'paused', ages: false, gpu: false, sensors: true })
    expect(readingFor({ ...minimized, wall: 'tank' }).processes).toBe('on')
    expect(readingFor({ ...minimized, wall: 'pc' })).toEqual({ metrics: true, processes: 'paused', ages: false, gpu: false, sensors: true })
  })

  it('GPUの使用率は、窓か壁紙で星空を見ている間だけ読む。長さも読む', () => {
    const read = (window: Viewers['window'], place: Viewers['place'], wall: Viewers['wall']) => {
      const { ages, gpu } = readingFor({ window, place, wall })
      return [ages, gpu]
    }
    expect(read('shown', 'sky', null)).toEqual([true, true])
    expect(read('closed', null, 'sky')).toEqual([true, true])
    expect(read('shown', 'forest', 'tank')).toEqual([true, false])
    expect(read('hidden', 'sky', 'tank')).toEqual([false, false])
  })

  it('動いている長さは、窓か壁紙で森を見ている間だけ読む', () => {
    const ages = (window: Viewers['window'], place: Viewers['place'], wall: Viewers['wall']) => {
      const { processes, ages } = readingFor({ window, place, wall })
      return [processes, ages]
    }
    expect(ages('shown', 'forest', null)).toEqual(['on', true])
    expect(ages('shown', 'forest', 'tank')).toEqual(['on', true])
    expect(ages('shown', 'tank', 'forest')).toEqual(['on', true])
    expect(ages('closed', null, 'forest')).toEqual(['on', true])
    expect(ages('hidden', 'forest', 'tank')).toEqual(['on', false])
    expect(ages('hidden', 'forest', null)).toEqual(['paused', false])
  })
})

describe('壁紙の設定', () => {
  it('決まった形だけを受け取る', () => {
    const saved: WallSettings = { kind: 'tank', masked: true, order: 'cpu', told: true }
    expect(parseWallSettings(saved)).toEqual(saved)
    for (const kind of ['forest', 'sky']) expect(parseWallSettings({ ...saved, kind }).kind).toBe(kind)
    expect(parseWallSettings({ ...saved, kind: null, extra: 1 })).toEqual({ ...saved, kind: null })
    for (const bad of [{ kind: 'city' }, { kind: undefined }, { masked: 1 }, { order: 'size' }, { told: null }]) {
      expect(() => parseWallSettings({ ...saved, ...bad })).toThrow('データが不正')
    }
    expect(() => parseWallSettings(null)).toThrow('データが不正')
  })
})

describe('壁紙の出し入れ', () => {
  beforeEach(() => void vi.useFakeTimers())
  afterEach(() => void vi.useRealTimers())

  function setUp(supported = true) {
    let shown = 0
    const opened = vi.fn(() => void shown++)
    const closed = vi.fn(() => void shown--)
    const saved: WallSettings[] = []
    const onChange = vi.fn()
    const keeper = new WallKeeper(supported, { open: opened, close: closed }, (s) => saved.push(s), onChange)
    const choose = (kind: WallSettings['kind']): void => keeper.change({ ...keeper.settings, kind })
    return { keeper, choose, opened, closed, saved, onChange, shown: () => shown }
  }

  it('選ぶと出し、やめると消し、どちらも保存する', () => {
    const { keeper, choose, saved, shown } = setUp()
    keeper.begin(DEFAULT_WALL, 0)
    expect(shown()).toBe(0)
    choose('pc')
    expect([shown(), keeper.active, saved.at(-1)?.kind]).toEqual([1, 'pc', 'pc'])
    choose(null)
    expect([shown(), keeper.active, saved.at(-1)?.kind]).toEqual([0, null, null])
  })

  it('もう片方を選ぶと、同時に出すのは1つだけのまま入れ替わる', () => {
    const { keeper, choose, opened, closed, shown } = setUp()
    keeper.begin(DEFAULT_WALL, 0)
    choose('pc')
    choose('tank')
    expect([shown(), opened.mock.calls.length, closed.mock.calls.length, keeper.active]).toEqual([1, 2, 1, 'tank'])
  })

  it('名前を隠すか、並べ方だけを変えたときは、出し直さない', () => {
    const { keeper, choose, opened, saved, onChange } = setUp()
    keeper.begin(DEFAULT_WALL, 0)
    choose('tank')
    onChange.mockClear()
    keeper.change({ ...keeper.settings, masked: true, order: 'cpu' })
    expect(opened).toHaveBeenCalledTimes(1)
    expect(onChange).toHaveBeenCalledTimes(1)
    expect(saved.at(-1)).toEqual({ kind: 'tank', masked: true, order: 'cpu', told: false })
  })

  it('前に選んだものを、待ってから出す。待つ間は値も読まない', () => {
    const { keeper, shown, saved } = setUp()
    keeper.begin({ ...DEFAULT_WALL, kind: 'tank' }, 10_000)
    vi.advanceTimersByTime(9999)
    expect([shown(), keeper.active, keeper.state.kind]).toEqual([0, null, 'tank'])
    vi.advanceTimersByTime(1)
    expect([shown(), keeper.active]).toEqual([1, 'tank'])
    expect(saved).toHaveLength(0)
  })

  it('待っている間にほかを選ぶと、すぐに出す。やめると、出てこない', () => {
    const { keeper, choose, shown } = setUp()
    keeper.begin({ ...DEFAULT_WALL, kind: 'tank' }, 10_000)
    choose('pc')
    expect([shown(), keeper.active]).toEqual([1, 'pc'])
    const other = setUp()
    other.keeper.begin({ ...DEFAULT_WALL, kind: 'tank' }, 10_000)
    other.choose(null)
    vi.advanceTimersByTime(20_000)
    expect(other.shown()).toBe(0)
  })

  it('電池の間は消し、電源をつなぐとまた出す。選んだものは変えない', () => {
    const { keeper, choose, saved, shown } = setUp()
    keeper.begin(DEFAULT_WALL, 0)
    choose('pc')
    keeper.setBattery(true)
    expect([shown(), keeper.active]).toEqual([0, null])
    expect(keeper.state).toMatchObject({ kind: 'pc', onBattery: true })
    keeper.setBattery(false)
    expect([shown(), keeper.active, saved.length]).toEqual([1, 'pc', 1])
  })

  it('途中で消えたら、値を読んだまま、少し待って出し直す', () => {
    const { keeper, choose, shown } = setUp()
    keeper.begin(DEFAULT_WALL, 0)
    choose('pc')
    keeper.lost()
    expect([shown(), keeper.active, keeper.state.failed]).toEqual([0, 'pc', false])
    vi.advanceTimersByTime(3000)
    expect(shown()).toBe(1)
  })

  it('1分の間に3回だめなら、やめて伝える。伝え終えるか、選び直すと消える', () => {
    const { keeper, choose, saved, shown } = setUp()
    keeper.begin(DEFAULT_WALL, 0)
    const failAll = (): void => {
      keeper.lost()
      vi.advanceTimersByTime(3000)
      keeper.lost()
      vi.advanceTimersByTime(20_000)
      keeper.lost()
    }
    choose('pc')
    failAll()
    vi.advanceTimersByTime(60_000)
    expect([shown(), keeper.active, keeper.state.kind, keeper.state.failed]).toEqual([0, null, null, true])
    expect(saved.at(-1)?.kind).toBe('pc') // 伝える前に終わったら、次に始めたときにもう一度試す
    keeper.seen()
    expect([keeper.state.failed, saved.at(-1)?.kind]).toEqual([false, null])
    choose('pc')
    failAll()
    expect(keeper.state.failed).toBe(true)
    choose('tank')
    expect([shown(), keeper.state.failed]).toEqual([1, false])
  })

  it('消した後に、だめだったと届いても、数えない', () => {
    const { keeper, choose, shown } = setUp()
    keeper.begin(DEFAULT_WALL, 0)
    choose('pc')
    choose(null)
    keeper.lost()
    vi.advanceTimersByTime(60_000)
    expect([shown(), keeper.state.failed]).toEqual([0, false])
  })

  it('使えないWindowsでは、何もしない', () => {
    const { keeper, choose, shown } = setUp(false)
    keeper.begin({ ...DEFAULT_WALL, kind: 'pc' }, 0)
    choose('tank')
    expect([shown(), keeper.active, keeper.state.kind, keeper.state.supported]).toEqual([0, null, null, false])
  })

  it('アプリを終えるときは、消すだけで、選んだものは変えない', () => {
    const { keeper, choose, saved, shown } = setUp()
    keeper.begin(DEFAULT_WALL, 0)
    choose('pc')
    keeper.lost()
    keeper.end()
    vi.advanceTimersByTime(60_000)
    expect([shown(), saved.length, saved.at(-1)?.kind]).toEqual([0, 1, 'pc'])
  })
})

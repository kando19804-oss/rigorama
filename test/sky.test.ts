import { describe, expect, it } from 'vitest'
import { AuroraWatch, REST, ROAR } from '../src/renderer/src/sky/aurora'
import { spotFor, type Taken } from '../src/renderer/src/sky/layout'
import { HEAVY, SkyModel, type Figure } from '../src/renderer/src/sky/model'
import { SkyReplay } from '../src/renderer/src/sky/replay'
import { frameOf, MAX_DOTS, shapeOf } from '../src/renderer/src/sky/shape'
import { SkySpace } from '../src/renderer/src/sky/space'
import {
  MAX_CLEAR,
  PAUSE,
  planTrail,
  PLAY,
  REWIND,
  separate,
  showingAt,
  TURN,
  type TrailSource
} from '../src/renderer/src/sky/trail'
import type { App } from '../src/renderer/src/tank/creature'
import { seeded } from '../src/renderer/src/tank/dice'
import { MAX_SHOWN } from '../src/renderer/src/tank/roster'
import { SampleProcesses } from '../src/renderer/src/tank/sample'
import { clockText, spanText, startText } from '../src/renderer/src/tank/since'
import type { Creature, ProcessStatus } from '../src/shared/processes'

const MB = 2 ** 20
const HOUR = 3600
const process = (id: number, name: string, extra: Partial<ProcessStatus> = {}): ProcessStatus => ({
  ...{ id, name, kind: 'fish', memory: 50 * MB, cpu: 0, hung: false, age: HOUR },
  ...extra
})
const many = (count: number, make: (i: number) => ProcessStatus): ProcessStatus[] => Array.from({ length: count }, (_, i) => make(i))
const PC = { cores: 20, signedIn: 6 * HOUR, gpu: 3 }

function spaceOf(width = 1280, height = 800): SkySpace {
  const space = new SkySpace()
  space.resize(width, height)
  return space
}
function openSky(processes: ProcessStatus[] = [], space = spaceOf()): SkyModel {
  const model = new SkyModel(space, seeded(7))
  model.receive(processes, true, true, PC)
  return model
}
function run(model: SkyModel, processes: ProcessStatus[], seconds: number, pc = PC): void {
  for (let s = 0; s < seconds; s++) {
    model.receive(processes, false, false, pc)
    for (let i = 0; i < 30; i++) model.step(1 / 30)
  }
}
const figureOf = (model: SkyModel, name: string, kind: Creature = 'fish'): Figure => model.figures.get(`${kind} ${name}`)!
const sample = (): ProcessStatus[] => new SampleProcesses(seeded(3)).next().processes!

describe('星座の形', () => {
  it('同じ名前なら、いつも同じ形。プロセスが増えても、前からある星は動かない', () => {
    expect(shapeOf('codepad', 'fish')).toEqual(shapeOf('codepad', 'fish'))
    expect(shapeOf('codepad', 'fish')).not.toEqual(shapeOf('mailroom', 'fish'))
    const list = (count: number) => many(count, (i) => process(i, 'a'))
    const model = openSky(list(3))
    const before = [0, 1, 2].map((i) => model.dotAt(figureOf(model, 'a'), i))
    run(model, list(9), 4)
    before.forEach(([x, y], i) => {
      const [nx, ny] = model.dotAt(figureOf(model, 'a'), i)
      expect(Math.hypot(nx - x, ny - y)).toBeLessThan(0.001)
    })
    expect(figureOf(model, 'a').lit.filter((light) => light > 0.95)).toHaveLength(9)
  })

  it('星は20個まで。どの名前でも、広がりすぎず、くっつきすぎない', () => {
    for (let i = 0; i < 300; i++) {
      const dots = shapeOf(`app${i}`, 'fish')
      expect(dots).toHaveLength(MAX_DOTS)
      expect(frameOf(dots, MAX_DOTS).reach).toBeLessThan(260)
      expect(frameOf(dots, 5).reach).toBeLessThan(100)
      for (const [n, dot] of dots.entries()) {
        for (const other of dots.slice(n + 1)) expect(Math.hypot(dot.x - other.x, dot.y - other.y)).toBeGreaterThan(5)
      }
      expect(dots.slice(1).every(({ of }, n) => of >= 0 && of <= n)).toBe(true) // 線は、前からある星につなぐ
    }
    expect(shapeOf('webfox', 'small').every(({ of }) => of === -1)).toBe(true) // 星団は、つながない
  })
})

describe('星座の場所', () => {
  it('起動し直しても同じ所に出て、見出し、一覧、山に隠れない', () => {
    for (const [width, height] of [[1280, 800], [1920, 1040], [900, 600], [480, 560], [5120, 1440]] as const) {
      const space = spaceOf(width, height)
      const [first, second] = [openSky(sample(), space), openSky(sample(), space)]
      const spots = (model: SkyModel) => [...model.figures].map(([key, { u, v }]) => [key, u, v])
      expect(spots(first)).toEqual(spots(second))
      for (const figure of first.figures.values()) {
        const [x, y] = first.dotAt(figure, 0)
        expect([figure.key, x > 0, x < width - (width < 900 ? 0 : 318), y > 60, y < space.horizon]).toEqual([figure.key, true, true, true, true])
      }
    }
  })

  it('大きな星座どうしは、ほとんど重ならない', () => {
    const model = openSky(sample())
    const big = [...model.figures.values()].filter(({ frame }) => frame.reach > 25)
    expect(big.length).toBeGreaterThan(4)
    for (const [n, a] of big.entries()) {
      for (const b of big.slice(n + 1)) {
        const [[ax, ay], [bx, by]] = [model.space.toScreen(a.u, a.v), model.space.toScreen(b.u, b.v)]
        expect(Math.hypot(ax - bx, ay - by)).toBeGreaterThan((a.frame.reach + b.frame.reach) * 0.85)
      }
    }
  })

  it('いちど出たら、値が変わっても、ほかが増えても動かない', () => {
    const model = openSky([process(1, 'a')])
    const { u, v } = figureOf(model, 'a')
    run(model, [process(1, 'a', { memory: 4000 * MB }), ...many(30, (i) => process(i + 2, `app${i}`))], 3)
    expect([figureOf(model, 'a').u, figureOf(model, 'a').v]).toEqual([u, v])
  })

  it('窓の大きさを変えている間は伸び縮みだけにし、止まってから並べ直す', () => {
    const list = sample()
    const model = openSky(list)
    const homes = () => [...model.figures.values()].map(({ home }) => home)
    const before = homes()
    for (let i = 0; i < 20; i++) {
      model.space.resize(1280 + i * 30, 800)
      model.step(1 / 30)
    }
    expect(homes()).toEqual(before)
    for (let i = 0; i < 90; i++) model.step(1 / 30)
    expect(homes()).not.toEqual(before)
    expect(homes()).toEqual([...openSky(list, model.space).figures.values()].map(({ home }) => home))
    for (const { u, v, home } of model.figures.values()) expect(Math.hypot(u - home.u, v - home.v)).toBeLessThan(0.01)
  })

  it('灯った後にプロセスが増えても、一覧、山、メニューに重ならない', () => {
    for (let n = 0; n < 40; n++) {
      const list = (count: number) => many(count, (i) => process(i, `app${n}`))
      const model = openSky(list(2))
      const figure = figureOf(model, `app${n}`)
      const { left, right, top, bottom } = model.space.clear
      for (const count of [6, 20]) {
        run(model, list(count), 4)
        // 名前は、今の星の並びの、すぐ下に添える
        const [, middle] = model.space.toScreen(figure.u, figure.v)
        const low = Math.max(...many(count, () => process(0, '')).map((_, i) => model.dotAt(figure, i)[1]))
        expect(middle + figure.frame.reach * model.space.scale).toBeGreaterThan(low - 1)
        for (let i = 0; i < count; i++) {
          const [x, y] = model.dotAt(figure, i)
          expect([x > left - 1, x < right + 1, y > top - 1, y < bottom + 1]).toEqual([true, true, true, true])
        }
      }
    }
  })

  it('ゲームは、空けてある所に出て、いくつあっても重ならない', () => {
    const space = spaceOf()
    const taken: Taken[] = []
    for (let i = 0; i < 7; i++) {
      const one = { name: `game${i}`, kind: 'big' as const, reach: 9, head: { x: 0, y: 0 }, heavy: true }
      taken.push({ ...one, ...spotFor(one, taken, space) })
    }
    for (const [n, a] of taken.entries()) for (const b of taken.slice(n + 1)) expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(20)
  })
})

describe('星の出入り', () => {
  it('アプリ1種類につき1つ。裏方は、天の川の星にする', () => {
    const model = openSky([process(1, 'a'), process(2, 'A'), process(3, 'b'), process(4, 'svchost', { kind: 'shrimp' })])
    expect([...model.figures.keys()]).toEqual(['fish a', 'fish b'])
    expect([...model.specks.keys()]).toEqual(['shrimp svchost'])
    expect(figureOf(model, 'a').app.count).toBe(2)
  })

  it('後から始まったものは、続けて2回見えてから灯り、終わると流れ星になる', () => {
    const model = openSky([process(1, 'a')])
    const next = [process(1, 'a'), process(2, 'b', { age: 1 })]
    model.receive(next, false, false, PC)
    expect(model.figures.size).toBe(1)
    model.receive(next, false, false, PC)
    expect(figureOf(model, 'b').flash).toBe(1)
    run(model, next, 3)
    expect([figureOf(model, 'b').fade, figureOf(model, 'b').flash < 0.05]).toEqual([1, true])
    model.meteors = []
    model.receive([process(1, 'a')], false, false, PC)
    expect(model.meteors.map(({ color }) => color)).toEqual([next.map((p) => p.name).includes('b') ? model.leaving[0]!.app.look.color : null])
    run(model, [process(1, 'a')], 2)
    expect(model.leaving).toEqual([])
  })

  it('静かに受け取ったときは、出入りを見せない', () => {
    const model = openSky([process(1, 'a'), process(2, 'b')])
    model.receive([process(1, 'a'), process(3, 'c')], true, true, PC)
    expect([model.leaving.length, model.meteors.length, figureOf(model, 'c').fade, figureOf(model, 'c').flash]).toEqual([0, 0, 1, 0])
  })

  it('0個でも500個でも崩れず、100個までにする', () => {
    for (const count of [0, 1, 500]) {
      const list = many(count, (i) => process(i, `app${i % 170}`, { kind: i % 3 ? 'fish' : 'shrimp', cpu: i % 5 ? 3 : null, age: null }))
      const model = openSky(list)
      run(model, list, 3)
      expect(model.figures.size).toBeLessThanOrEqual(MAX_SHOWN)
      expect([...model.figures.values()].every((f) => Number.isFinite(f.u + f.v + f.bulk + f.activity))).toBe(true)
      expect([...model.specks.values()].every((s) => Number.isFinite(s.along + s.across + s.activity))).toBe(true)
    }
  })

  it('要注意の姿になり、収まると戻る', () => {
    const well = [process(1, 'a')]
    const model = openSky(well)
    run(model, [process(1, 'a', { hung: true })], 6)
    expect([figureOf(model, 'a').chill, figureOf(model, 'a').alarm].every((v) => v > 0.95)).toBe(true)
    run(model, well, 6)
    expect([figureOf(model, 'a').chill, figureOf(model, 'a').alarm].every((v) => v < 0.05)).toBe(true)
  })
})

describe('オーロラ', () => {
  const feed = (watch: AuroraWatch, gpu: number | null, seconds: number): boolean => {
    for (let i = 0; i < seconds; i++) watch.update(gpu)
    return watch.isOut
  }

  it('早くても10秒待ち、1分間の平均で決める', () => {
    const watch = new AuroraWatch()
    expect(feed(watch, 90, 9)).toBe(false)
    expect(feed(watch, 90, 1)).toBe(true)
    expect(feed(watch, 0, 20)).toBe(true) // 少し休んだだけでは、消えない
    expect(feed(watch, 0, 20)).toBe(false)
  })

  it('25%と40%の間を行き来しても、出入りをくり返さない', () => {
    for (const start of [0, 100]) {
      const watch = new AuroraWatch()
      const first = feed(watch, start, 60)
      feed(watch, (REST + ROAR) / 2, 60)
      for (let i = 0; i < 20; i++) expect([feed(watch, REST + 1, 30), feed(watch, ROAR - 1, 30)]).toEqual([first, first])
    }
  })

  it('読めなければ出さない。値の間が空いたら、平均を取り直す', () => {
    const watch = new AuroraWatch()
    expect(feed(watch, null, 100)).toBe(false)
    feed(watch, 0, 60)
    watch.forget()
    expect(feed(watch, 90, 10)).toBe(true)
    expect(feed(watch, null, 5)).toBe(true) // 少し読めないだけなら、そのまま
    expect(feed(watch, null, 5)).toBe(false) // 読めなくなったら、出したままにしない
    expect(feed(watch, 90, 10)).toBe(true)
  })

  it('見本では、ゲームを始めると、10秒ほどで出る', () => {
    const processes = new SampleProcesses(seeded(3))
    const model = new SkyModel(spaceOf(), seeded(7))
    const next = (quietly: boolean): void => {
      const { processes: list, cores, signedIn, gpu } = processes.next()
      model.receive(list!, quietly, quietly, { cores, signedIn, gpu })
    }
    next(true)
    for (let i = 0; i < 60; i++) next(false)
    processes.setScene('game')
    for (let i = 0; i < 9; i++) next(false)
    expect(model.aurora.isOut).toBe(false)
    for (let i = 0; i < 2; i++) next(false)
    expect(model.aurora.isOut).toBe(true)
  })

  it('ゆっくり現れる。静かに受け取ったときは、すぐに今の姿にする', () => {
    const list = [process(1, 'a')]
    const model = openSky(list)
    run(model, list, 12, { ...PC, gpu: 95 })
    expect(model.aurora.isOut).toBe(true)
    expect(model.glow).toBeGreaterThan(0.2)
    expect(model.glow).toBeLessThan(0.95)
    model.receive(list, true, false, { ...PC, gpu: 95 })
    expect(model.glow).toBe(1)
  })
})

describe('今日の軌跡', () => {
  const app = (name: string, megabytes: number): App => ({ key: `fish ${name}`, name, memory: megabytes * MB }) as App
  const source = (name: string, hours: number | null, megabytes = 50): TrailSource => {
    const one = app(name, megabytes)
    return { key: one.key, app: one, age: hours === null ? null : hours * HOUR }
  }
  const now = new Date(2026, 0, 2, 21, 30)
  const plan = (sources: TrailSource[], signedIn: number | null) => planTrail(sources, signedIn === null ? null : signedIn * HOUR, HEAVY, now)

  it('6時間で90度、24時間でちょうど1周。それより長くても、1周を超えない', () => {
    const [six] = plan([source('a', 6)], 6).lines
    expect(six!.hours * TURN).toBeCloseTo(Math.PI / 2)
    const long = plan([source('a', 70), source('b', 30), source('c', 3)], 76)
    expect([long.span, long.signedIn]).toEqual([24, 76])
    // 途中で切った線の始まりは、始めた時刻ではない
    expect(long.lines.map(({ hours, late, cut }) => [hours, late, cut])).toEqual([[24, false, true], [24, false, true], [3, true, false]])
    expect(24 * TURN).toBeCloseTo(Math.PI * 2)
  })

  it('後から始めたものだけに、時刻を添える。Windowsと一緒に始まったものは、数分遅れていても添えない', () => {
    const { lines } = plan([source('a', 6), source('b', 5.95), source('c', 5.8), source('d', 9)], 6)
    expect(lines.map(({ late }) => late)).toEqual([false, false, true, false])
    expect([lines[3]!.hours, lines[3]!.cut]).toEqual([6, true]) // サインインより前から動いていても、空が回った分まで
  })

  it('くっきり描くのは、メモリの多い12個と、後から始めた大きなもの。合わせて20個まで', () => {
    const olds = Array.from({ length: 30 }, (_, i) => source(`old${i}`, 6, 1000 - i))
    const { lines } = plan([...olds, source('new', 1, 120), source('tiny', 1, 90)], 6)
    const clear = lines.filter((line) => line.clear).map((line) => line.app.name)
    expect(clear).toEqual([...olds.slice(0, 12).map((s) => s.app.name), 'new'])
    const news = Array.from({ length: 60 }, (_, i) => source(`new${i}`, 1, 500 - i))
    expect(plan(news, 6).lines.filter((line) => line.clear)).toHaveLength(MAX_CLEAR)
  })

  it('長さを読めないものには線を引かず、サインインを読めなければ、いちばん長いものに合わせる', () => {
    expect(plan([source('a', null), source('b', 2)], 6).lines.map((line) => line.app.name)).toEqual(['b'])
    expect([plan([source('a', 5), source('b', 2)], null), plan([], null)].map(({ span, signedIn }) => [span, signedIn])).toEqual([[5, null], [0, null]])
  })

  it('巻き戻し、早送りして、今の時刻でぴったり止まる', () => {
    expect(showingAt(0, 7)).toEqual({ stage: 'rewind', ago: 0 })
    expect(showingAt(REWIND + PAUSE / 2, 7)).toEqual({ stage: 'play', ago: 7 })
    expect(showingAt(REWIND + PAUSE + PLAY, 7)).toEqual({ stage: 'photo', ago: 0 })
    expect(showingAt(Infinity, 7)).toEqual({ stage: 'photo', ago: 0 })
    let before = 7
    for (let t = REWIND + PAUSE; t < REWIND + PAUSE + PLAY; t += 0.02) {
      const { ago } = showingAt(t, 7)
      expect(ago).toBeLessThanOrEqual(before)
      expect(before - ago).toBeLessThan(0.05) // 急に飛ばない
      before = ago
    }
    expect(before).toBeLessThan(0.01)
  })

  it('時刻と長さの書き方', () => {
    expect([clockText(now, 0), clockText(now, 7.5), clockText(now, 21)]).toEqual(['21:30', '14:00', '0:30'])
    expect([0.1, 7, 7.2, 23.99, 24, 76].map(spanText)).toEqual(['6分', '7時間', '7時間12分', '23時間59分', '1日', '3日と4時間'])
    expect([startText(now, 7.5), startText(now, 22), startText(now, 76)]).toEqual(['14:00', '1月1日 23:30', '12月30日 17:30'])
  })

  it('輪が近すぎれば、並びの順を変えずに、少しずつ離す', () => {
    expect(separate([100, 200, 50], 9)).toEqual([100, 200, 50])
    const apart = separate([100, 101, 102, 300, 100], 9)
    const sorted = [...apart].sort((a, b) => a - b)
    for (const [n, ring] of sorted.entries()) if (n) expect(ring - sorted[n - 1]!).toBeGreaterThanOrEqual(9 - 1e-9)
    expect(apart[1]!).toBeLessThan(apart[2]!)
    expect(Math.max(...apart.slice(0, 3).map((ring, i) => Math.abs(ring - [100, 101, 102][i]!)))).toBeLessThan(16)
    expect(Math.min(...separate(Array(30).fill(20), 9))).toBeGreaterThan(0)
    expect(separate([], 9)).toEqual([])
  })
})

describe('軌跡を見せる流れ', () => {
  const list = [process(1, 'a', { memory: 900 * MB, age: 6 * HOUR }), process(2, 'b', { memory: 300 * MB, age: 2 * HOUR }), process(3, 'c', { age: null })]
  const steps = (replay: SkyReplay, seconds: number): void => {
    for (let i = 0; i < seconds * 30; i++) replay.step(1 / 30, false)
  }

  it('写真になるまで進み、戻すと、星空に戻る', () => {
    const [model, replay] = [openSky(list), new SkyReplay()]
    expect([replay.isOn, replay.caption]).toEqual([false, null])
    replay.start(model, false)
    steps(replay, 1)
    expect([replay.stage, replay.shown, replay.ago > 0]).toEqual(['rewind', 0, true])
    steps(replay, 14)
    expect([replay.stage, replay.ago, replay.shown > 0.99, replay.named > 0.9]).toEqual(['photo', 0, true, true])
    expect(replay.caption!.note).toBe('今日の軌跡　6時間')
    expect([replay.shows('fish a'), replay.shows('fish c')]).toEqual([true, false])
    replay.stop()
    expect([replay.isOn, replay.caption]).toEqual([false, null])
    steps(replay, 5)
    expect([replay.shown, replay.ago, replay.rings]).toEqual([0, 0, []])
  })

  it('動きを減らす設定では、すぐに写真になり、すぐに戻る', () => {
    const [model, replay] = [openSky(list), new SkyReplay()]
    replay.start(model, true)
    expect([replay.stage, replay.shown, replay.named, replay.ago]).toEqual(['photo', 1, 1, 0])
    replay.stop()
    replay.step(0, true)
    expect([replay.shown, replay.rings.length]).toEqual([0, 0])
  })

  it('写真は押したときのまま。後から始まったものは出ず、終わったものは残る。どちらも、窓の大きさに合わせる', () => {
    const [model, replay] = [openSky(list), new SkyReplay()]
    replay.start(model, true)
    const before = replay.rings.map(({ radius }) => radius)
    run(model, [list[0]!, process(9, 'new', { memory: 900 * MB })], 4)
    replay.step(0.1, true)
    expect(replay.rings.map(({ line }) => line.app.name)).toEqual(['a', 'b'])
    run(model, many(20, (i) => ({ ...list[0]!, id: i + 1 })), 3) // 星が増えて、星座が動いても
    replay.step(0.1, true)
    expect(replay.rings.map(({ radius }) => radius)).toEqual(before)
    model.space.resize(1920, 1040)
    model.step(1 / 30)
    replay.step(0.1, true)
    replay.rings.forEach(({ radius }, i) => expect(radius).not.toBe(before[i]))
    model.space.resize(1280, 800)
    model.step(1 / 30)
    replay.step(0.1, true)
    expect(replay.rings[1]!.radius).toBeCloseTo(before[1]!, 0)
  })

  it('いつやめても、始め直しても、空は急に飛ばない', () => {
    const [model, replay] = [openSky(list), new SkyReplay()]
    const glide = (seconds: number): void => {
      for (let i = 0; i < seconds * 60; i++) {
        const before = replay.ago
        replay.step(1 / 60, false)
        expect(Math.abs(replay.ago - before)).toBeLessThan(0.6)
      }
    }
    for (const wait of [1, 1.5, 4]) {
      replay.start(model, false)
      glide(wait)
      expect(replay.ago).toBeGreaterThan(1)
      replay.stop()
      glide(0.1)
      expect(replay.ago).toBeGreaterThan(0.5)
      replay.start(model, false) // 戻る途中で押したら、続きから巻き戻す
      glide(0.2)
      replay.stop()
      glide(3)
      expect([replay.ago, replay.shown, replay.rings]).toEqual([0, 0, []])
    }
  })

  it('サインインの時刻を読めなければ、サインインからの長さを書かない', () => {
    const model = openSky(list)
    model.signedIn = null
    const replay = new SkyReplay()
    replay.start(model, false)
    steps(replay, 1)
    expect(replay.caption!.note).toBe('')
    steps(replay, 14)
    expect(replay.caption!.note).toBe('今日の軌跡　6時間')
  })

  it('24時間を超えていたら、直近の24時間だけを見せる', () => {
    const model = openSky(list)
    model.signedIn = 76 * HOUR
    const replay = new SkyReplay()
    replay.start(model, true)
    expect(replay.caption!.note).toBe('直近の24時間　サインインから3日と4時間')
  })

  it('見せている途中でやめても、すぐにもう一度始められる', () => {
    const [model, replay] = [openSky(sample()), new SkyReplay()]
    for (const wait of [0.5, 3, 9, 20]) {
      replay.start(model, false)
      steps(replay, wait)
      replay.stop()
      steps(replay, 0.2)
      expect(replay.isOn).toBe(false)
    }
    replay.start(model, false)
    expect([replay.isOn, replay.stage, replay.ago]).toEqual([true, 'rewind', 0])
    const radii = replay.rings.filter(({ line }) => line.clear).map(({ radius }) => radius).sort((a, b) => a - b)
    expect(radii.length).toBeGreaterThan(10)
    for (const [n, radius] of radii.entries()) if (n) expect(radius - radii[n - 1]!).toBeGreaterThan(8.9)
  })
})

import { describe, expect, it } from 'vitest'
import {
  activityOf,
  lengthOf,
  lookOf,
  type Dweller,
  type Fish
} from '../src/renderer/src/tank/creature'
import { groupProcesses, MAX_FISH } from '../src/renderer/src/tank/groups'
import { cpuShare, sortApps } from '../src/renderer/src/tank/list'
import { TankModel } from '../src/renderer/src/tank/model'
import { TankNames } from '../src/renderer/src/tank/names'
import { QuietTimer } from '../src/renderer/src/tank/quiet'
import { sampleDetail, SampleProcesses } from '../src/renderer/src/tank/sample'
import { DEPTH, SURFACE, TankSpace } from '../src/renderer/src/tank/space'
import type { Creature, ProcessStatus } from '../src/shared/processes'

const MB = 2 ** 20
const process = (id: number, name: string, extra: Partial<ProcessStatus> = {}): ProcessStatus => ({
  id,
  name,
  kind: 'fish',
  memory: 50 * MB,
  cpu: 0,
  ...extra
})
const many = (count: number, make: (i: number) => ProcessStatus): ProcessStatus[] =>
  Array.from({ length: count }, (_, i) => make(i))

/** 何度流しても同じになる乱数。 */
function dice(seed = 7): () => number {
  let state = seed
  return () => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 2 ** 32
}
function openTank(processes: ProcessStatus[] = [], width = 1280, height = 800): TankModel {
  const space = new TankSpace()
  space.resize(width, height)
  const model = new TankModel(space, dice())
  model.receive(processes, true)
  return model
}
/** 1秒ごとに値を渡しながら進める。 */
function run(model: TankModel, processes: ProcessStatus[], seconds: number, rate = 30): void {
  for (let s = 0; s < seconds; s++) {
    model.receive(processes, false)
    for (let i = 0; i < rate; i++) model.step(1 / rate)
  }
}
const dwellers = (model: TankModel): Dweller[] => [...model.fish.values(), ...model.shrimps.values()]

describe('姿と大きさ', () => {
  it('色と形は名前で決まり、赤とオレンジは使わない', () => {
    expect(lookOf('Editor', 'fish')).toEqual(lookOf('editor', 'fish'))
    for (let i = 0; i < 400; i++) {
      const [r, g, b] = lookOf(`app ${i}`, 'fish').color
      expect(Math.min(r, g, b)).toBeGreaterThanOrEqual(0)
      expect(Math.max(r, g, b)).toBeLessThanOrEqual(255)
      const hue = (Math.atan2(Math.sqrt(3) * (g - b), 2 * r - g - b) * 180) / Math.PI
      expect(hue < -18 || hue > 45, `app ${i}: ${Math.round(hue)}`).toBe(true)
    }
  })

  it.each(['small', 'big', 'fish', 'shrimp'] as Creature[])('%s は、小さくても見え、大きくても限りがある', (kind) => {
    const lengths = [0, 1, 3 * MB, 100 * MB, 1000 * MB, 1e12].map((m) => lengthOf(kind, m))
    expect(lengths).toEqual([...lengths].sort((a, b) => a - b))
    expect(lengths[0]).toBeGreaterThan(0.4)
    expect(lengths.at(-1)).toBeLessThan(6.2)
  })

  it('1コアを使い切れば、はっきり速い。それ以上でも、限りがある', () => {
    expect(activityOf(null)).toBe(0)
    expect(activityOf(0)).toBe(0)
    expect(activityOf(100)).toBeGreaterThan(0.8)
    expect(activityOf(2000)).toBeLessThanOrEqual(1)
  })
})

describe('1匹に、どのプロセスを割り当てるか', () => {
  const memory = (p: ProcessStatus): number => p.memory
  const swimming = (groups: Map<string, ProcessStatus[]>): ProcessStatus[][] =>
    [...groups.values()].filter((g) => g[0]!.kind !== 'shrimp')

  it('ふつうは1つを1匹に、エビはアプリごとに1匹にする', () => {
    const groups = groupProcesses(
      [process(1, 'a'), process(2, 'A'), ...many(5, (i) => process(10 + i, 'svc', { kind: 'shrimp' }))],
      memory
    )
    expect([...groups.values()].map((g) => g.length)).toEqual([1, 1, 5])
  })

  it('多すぎたら、メモリの少ないものから、同じアプリの1匹にまとめる', () => {
    const list = many(150, (i) => process(i, `app ${i % 30}`, { memory: (i + 1) * MB }))
    const groups = swimming(groupProcesses(list, memory))
    expect(groups).toHaveLength(MAX_FISH)
    expect(groups.flat()).toHaveLength(150)
    for (const group of groups) expect(new Set(group.map((p) => p.name)).size).toBe(1)
    const alone = groups.filter((g) => g.length === 1).flat()
    const together = groups.filter((g) => g.length > 1).flat()
    expect(Math.min(...alone.map(memory))).toBeGreaterThan(Math.max(...together.map(memory)))
  })

  it('1つしかないアプリばかりなら、まとめずにそのまま出す', () => {
    expect(groupProcesses(many(130, (i) => process(i, `app ${i}`)), memory).size).toBe(130)
  })
})

describe('水槽の出入り', () => {
  const start = many(3, (i) => process(i + 1, `app ${i}`))

  it('開いたときに動いているものは、初めから泳いでいる', () => {
    const { fish } = openTank(start)
    expect(fish.size).toBe(3)
    for (const f of fish.values()) expect([f.diving, f.fade, f.y < SURFACE]).toEqual([0, 1, true])
  })

  it('後から始まったものは、続けて2回見えてから飛び込む', () => {
    const model = openTank(start)
    const more = [...start, process(9, 'new')]
    model.receive(more, false)
    expect(model.fish.has('#9')).toBe(false)
    model.receive(more, false)
    const diver = model.fish.get('#9')!
    expect(diver.diving).toBeGreaterThan(0)
    expect(diver.y).toBeGreaterThan(SURFACE)
    for (let i = 0; i < 60; i++) model.step(1 / 60)
    expect(diver.y).toBeLessThan(SURFACE)
    expect(model.water.ripples).toHaveLength(1)
    expect(model.water.bubbles.length).toBeGreaterThan(5)
  })

  it('1回しか見えなかったものは、飛び込まない', () => {
    const model = openTank(start)
    model.receive([...start, process(9, 'new')], false)
    model.receive(start, false)
    model.receive([...start, process(10, 'new')], false)
    expect(model.fish.size).toBe(3)
    expect(model.leaving).toHaveLength(0)
  })

  it('エビは飛び込まず、底に現れる', () => {
    const model = openTank(start)
    model.receive([...start, process(9, 'svc', { kind: 'shrimp' })], false)
    expect([...model.shrimps.values()].map((s) => [s.y, s.fade])).toEqual([[0, 0]])
  })

  it('一度に多く始まったら、少しずつずらす', () => {
    const model = openTank(start)
    const more = [...start, ...many(20, (i) => process(20 + i, `new ${i}`))]
    model.receive(more, false)
    model.receive(more, false)
    const waits = [...model.fish.values()].map((f) => f.waiting).filter((w) => w > 0)
    expect(new Set(waits).size).toBe(19)
    run(model, more, 6)
    expect([...model.fish.values()].every((f) => f.waiting <= 0 && f.y < SURFACE)).toBe(true)
  })

  it('終わったものは、泡になって消える', () => {
    const model = openTank(start)
    model.receive(start.slice(1), false)
    expect(model.fish.has('#1')).toBe(false)
    expect(model.leaving).toHaveLength(1)
    expect(model.water.bubbles.length).toBeGreaterThan(8)
    run(model, start.slice(1), 2)
    expect(model.leaving).toHaveLength(0)
  })

  it('番号が使い回されたら、前の魚は消え、新しい魚が飛び込む', () => {
    const model = openTank([process(1, 'old')])
    const next = [process(2, 'new')] // メイン側が、別の印を付ける
    model.receive(next, false)
    expect(model.fish.size).toBe(0)
    model.receive(next, false)
    expect(model.fish.get('#2')!.diving).toBeGreaterThan(0)
  })

  it('静かに受け取ったときは、飛び込みも泡も見せない', () => {
    const model = openTank(start)
    model.receive([process(8, 'other'), process(9, 'new')], true)
    expect([...model.fish.values()].map((f) => f.diving)).toEqual([0, 0])
    expect(model.leaving).toHaveLength(0)
    expect(model.water.bubbles).toHaveLength(0)
  })

  it('まとめ方が変わっただけなら、飛び込みも泡も見せない', () => {
    const busy = many(100, (i) => process(i + 1, `app ${i % 40}`, { memory: (i + 1) * MB }))
    const model = openTank(busy)
    const more = [...busy, ...many(10, (i) => process(200 + i, 'big', { memory: 900 * MB }))]
    model.receive(more, false)
    model.receive(more, false)
    expect(model.fish.size).toBe(MAX_FISH)
    expect([...model.fish.values()].filter((f) => f.diving > 0)).toHaveLength(10)
    expect(model.water.bubbles).toHaveLength(0)
    model.receive(busy, false) // 減ると、まとめていたものが分かれる
    const apart = [...model.fish.values()].filter((f) => f.app.name !== 'big')
    expect(apart).toHaveLength(100)
    expect(apart.every((f) => f.diving === 0)).toBe(true)
  })

  it('選んでいた1匹は、まとめ方が変わっても追いかける', () => {
    const busy = many(100, (i) => process(i + 1, `app ${i % 40}`, { memory: (i + 1) * MB }))
    const model = openTank(busy)
    const chosen = model.fish.get('#1')!
    model.receive([...busy, ...many(10, (i) => process(200 + i, `more ${i}`))], true)
    expect(model.fish.has('#1')).toBe(false)
    expect(model.find(chosen)!.members.map((p) => p.id)).toContain(1)
    model.receive([], true)
    expect(model.find(chosen)).toBeNull()
  })
})

describe('値と動き', () => {
  it('アプリごとに合計し、測れない値があっても泳ぐ', () => {
    const list = [process(1, 'a', { cpu: 30 }), process(2, 'a', { cpu: null }), process(3, 'b', { cpu: null })]
    const model = openTank(list)
    const [a, b] = [...model.apps.values()]
    expect([a!.count, a!.cpu, a!.memory]).toEqual([2, 30, 100 * MB])
    expect(b!.cpu).toBeNull()
    run(model, list, 3)
    for (const f of model.fish.values()) expect(Number.isFinite(f.x + f.y + f.z)).toBe(true)
    const total = (key: string): number => model.dwellersOf(key).reduce((s, d) => s + d.memory, 0)
    for (const app of model.apps.values()) expect(total(app.key)).toBe(app.memory)
  })

  it('CPUを使う魚は、はっきり速く泳ぐ', () => {
    const list = [process(1, 'busy', { cpu: 100 }), process(2, 'idle')]
    const model = openTank(list)
    const way = new Map<string, number>()
    for (let s = 0; s < 20; s++) {
      model.receive(list, false)
      for (let i = 0; i < 30; i++) {
        const before = [...model.fish.values()].map((f): [Fish, number, number, number] => [f, f.x, f.y, f.z])
        model.step(1 / 30)
        for (const [f, x, y, z] of before) {
          way.set(f.app.name, (way.get(f.app.name) ?? 0) + Math.hypot(f.x - x, f.y - y, f.z - z))
        }
      }
    }
    expect(way.get('busy')! / way.get('idle')!).toBeGreaterThan(6)
  })

  it('1コアの半分を3秒より長く使い続けた、いちばん重いアプリを選ぶ', () => {
    const at = (cpu: number, other = 0): ProcessStatus[] => [
      ...many(3, (i) => process(i + 1, 'a', { cpu: cpu / 3 })),
      process(9, 'b', { cpu: other })
    ]
    const model = openTank(at(0))
    for (let i = 0; i < 3; i++) model.receive(at(90, 60), false)
    expect(model.busiest).toBeNull()
    model.receive(at(90, 60), false)
    expect(model.busiest!.name).toBe('a')
    model.receive(at(90, 200), false)
    expect(model.busiest!.name).toBe('b')
    model.receive(at(10, 20), false)
    expect(model.busiest).toBeNull()
  })

  it('働き続けるエビは底から泳ぎ出し、収まれば戻る', () => {
    const at = (cpu: number) => [process(1, 'svc', { kind: 'shrimp', cpu })]
    const model = openTank(at(0))
    run(model, at(0), 4)
    const [shrimp] = [...model.shrimps.values()]
    expect(shrimp!.y).toBe(0)
    run(model, at(90), 12)
    expect(shrimp!.y).toBeGreaterThan(1.5)
    run(model, at(0), 12)
    expect(shrimp!.y).toBeLessThan(0.1)
  })

  it.each([
    [0, 1280, 800],
    [1, 1280, 800],
    [500, 1280, 800],
    [120, 480, 560],
    [120, 3440, 1440]
  ])('%i個(%i×%i)を長く動かしても、外へ出ず、数のまま', (count, width, height) => {
    const roll = dice(3)
    const kinds: Creature[] = ['fish', 'fish', 'small', 'big', 'shrimp']
    const list = many(count, (i) =>
      process(i + 1, `app ${i % 97}`, { kind: kinds[(i % 97) % 5]!, memory: roll() ** 4 * 8000 * MB })
    )
    const model = openTank(list, width, height)
    for (let s = 0; s < 150; s++) {
      const now = list.filter((p) => (p.id + s) % 13 || s < 5).map((p) => ({ ...p, cpu: roll() < 0.2 ? roll() * 400 : 0 }))
      run(model, now, 1, 20)
      for (const d of dwellers(model)) {
        expect([d.x, d.y, d.z, d.yaw, d.pitch, d.length, d.phase, d.speed].every(Number.isFinite)).toBe(true)
        if (d.type === 'fish' && (d.diving > 0 || d.waiting > 0)) continue
        expect(Math.abs(d.x)).toBeLessThanOrEqual(model.space.reach(d.z) + 1e-9)
        expect(d.z).toBeGreaterThanOrEqual(0)
        expect(d.z).toBeLessThanOrEqual(DEPTH)
        expect(d.y).toBeGreaterThanOrEqual(-1e-9)
        expect(d.y).toBeLessThan(SURFACE)
      }
      expect(model.water.bubbles.length).toBeLessThanOrEqual(420)
    }
  })

  it('群れは、離れすぎず、だいたい同じ向きに泳ぐ', () => {
    const list = many(20, (i) => process(i + 1, 'browser', { kind: 'small', cpu: i ? 0 : 40 }))
    const model = openTank(list)
    let aligned = 0
    let apart = 0
    for (let s = 0; s < 60; s++) {
      run(model, list, 1)
      const all = [...model.fish.values()]
      aligned += Math.hypot(...[Math.cos, Math.sin].map((f) => all.reduce((sum, a) => sum + f(a.yaw), 0) / all.length))
      const middle = all.reduce((sum, a) => sum + a.x, 0) / all.length
      apart += Math.max(...all.map((a) => Math.abs(a.x - middle)))
    }
    expect(aligned / 60).toBeGreaterThan(0.7)
    expect(apart / 60).toBeLessThan(6)
  })

  it('動きを減らす設定では、重ならずに並び、水も動かない', () => {
    const list = many(100, (i) => process(i + 1, `app ${i}`, { memory: i * 40 * MB }))
    const model = openTank(list)
    model.receive(list.slice(2), false)
    model.arrange()
    expect(model.leaving.length + model.water.bubbles.length).toBe(0)
    const at = [...model.fish.values()].map((f) => `${f.x.toFixed(3)} ${f.y.toFixed(3)}`)
    expect(new Set(at).size).toBe(98)
    for (const f of model.fish.values()) {
      expect(f.y).toBeGreaterThan(1)
      expect(f.y).toBeLessThan(SURFACE)
    }
  })

  it('動きを減らす設定で窓を狭くしても、エビは画面の中に散らばる', () => {
    const model = openTank(many(100, (i) => process(i + 1, `service ${i}`, { kind: 'shrimp' })), 1600, 900)
    model.space.resize(700, 900)
    model.arrange()
    const xs = [...model.shrimps.values()].map((s) => model.space.screenX(s.x, s.z))
    expect(Math.min(...xs)).toBeGreaterThanOrEqual(0)
    expect(Math.max(...xs)).toBeLessThanOrEqual(700)
    expect(xs.filter((x) => x < 100 || x > 600).length).toBeLessThan(50) // 端に固まらない
  })
})

describe('名前を隠す', () => {
  const app = (name: string) => [...openTank([process(1, name)]).apps.values()][0]!

  it('Windowsの裏方とRigoramaだけを残し、ほかは番号にする', () => {
    const names = new TankNames()
    expect(names.app(app('架空のアプリ'))).toBe('架空のアプリ')
    names.masked = true
    expect(names.app(app('svchost'))).toBe('svchost')
    expect(names.app(app('Rigorama'))).toBe('Rigorama')
    expect(names.app(app('架空のアプリ'))).toBe('アプリ 1')
    expect(names.app(app('ほかのアプリ'))).toBe('アプリ 2')
    expect(names.app(app('架空のアプリ'))).toBe('アプリ 1')
    names.forget()
    expect(names.app(app('ほかのアプリ'))).toBe('アプリ 1')
  })
})

describe('右の一覧', () => {
  const list = [
    process(1, 'a', { memory: 10, cpu: 5 }),
    process(2, 'b', { memory: 30, cpu: null }),
    process(3, 'c', { memory: 20, cpu: 90 })
  ]
  const apps = [...openTank(list).apps.values()]
  const names = (sorted: { name: string }[]) => sorted.map((a) => a.name).join('')

  it('メモリの順と、CPUの順に並べる', () => {
    expect(names(sortApps(apps, 'memory', null))).toBe('bca')
    expect(names(sortApps(apps, 'cpu', null))).toBe('cab')
  })

  it('読んでいる間は前の並びのままにし、新しいものは後ろに足す', () => {
    const before = ['fish a', 'fish gone', 'fish b']
    expect(names(sortApps(apps, 'cpu', before))).toBe('abc')
  })

  it('CPUは、PC全体に対する割合で書く', () => {
    expect(['0%', '0.1%未満', '5.0%', '33.8%']).toEqual([0, 1, 100, 676].map((cpu) => cpuShare(cpu, 20)))
  })
})

describe('文字と操作部を消す', () => {
  const run = (timer: QuietTimer, seconds: number, reading = false): number => {
    let times = 0
    for (let i = 0; i < seconds * 10; i++) if (timer.step(0.1, reading)) times++
    return times
  }

  it('8秒触らないと消え、触ると戻る', () => {
    const timer = new QuietTimer()
    expect(run(timer, 7.9)).toBe(0)
    expect(run(timer, 5)).toBe(1) // 消し始めるのは1回だけ
    expect(timer.quiet).toBe(true)
    expect(timer.wake()).toBe(true)
    expect(timer.wake()).toBe(false)
    expect(run(timer, 7.9)).toBe(0)
  })

  it('一覧を読んでいる間は30秒待つ', () => {
    const timer = new QuietTimer()
    run(timer, 29, true)
    expect(timer.quiet).toBe(false)
    run(timer, 2, true)
    expect(timer.quiet).toBe(true)
  })
})

describe('見本', () => {
  const steps = (sample: SampleProcesses, count: number): ProcessStatus[] => {
    let last: ProcessStatus[] = []
    for (let i = 0; i < count; i++) last = sample.next()
    return last
  }

  it('同じ名前の、別のアプリがない', () => {
    const kinds = new Map<string, Set<Creature>>()
    for (const p of new SampleProcesses(dice()).next()) kinds.set(p.name, (kinds.get(p.name) ?? new Set()).add(p.kind))
    expect([...kinds.values()].every((k) => k.size === 1)).toBe(true)
    expect(kinds.size).toBeGreaterThan(170)
  })

  it('場面を替えると、前の場面のものは終わる', () => {
    const sample = new SampleProcesses(dice())
    const usual = sample.next().length
    sample.setScene('game')
    expect(steps(sample, 5).filter((p) => p.kind === 'big')).toHaveLength(1)
    sample.setScene('tabs')
    const many = steps(sample, 8)
    expect(many.some((p) => p.kind === 'big')).toBe(false)
    expect(many).toHaveLength(usual + 42)
    sample.setScene('runaway')
    const after = steps(sample, 2)
    expect(after).toHaveLength(usual)
    expect(after.filter((p) => (p.cpu ?? 0) > 90).map((p) => p.name)).toEqual(['photo-sync'])
  })

  it('説明文があるものと、ないものがある', () => {
    expect(sampleDetail('webfox', 1).description).toBeTruthy()
    expect(sampleDetail('svchost', 94)).toMatchObject({ moreServices: 89 })
    expect(sampleDetail('知らない名前', 1)).toEqual({ description: null, company: null, services: [], moreServices: 0 })
  })
})

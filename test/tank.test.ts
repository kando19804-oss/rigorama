import { describe, expect, it } from 'vitest'
import {
  activityOf,
  lengthOf,
  lookOf,
  type Dweller,
  type Fish
} from '../src/renderer/src/tank/creature'
import { groupProcesses, MAX_FISH } from '../src/renderer/src/tank/groups'
import { sortApps } from '../src/renderer/src/tank/list'
import { TankModel } from '../src/renderer/src/tank/model'
import { TankNames } from '../src/renderer/src/tank/names'
import { QuietTimer } from '../src/renderer/src/tank/quiet'
import { cpuShare } from '../src/renderer/src/tank/rows'
import { memoryTexts } from '../src/renderer/src/tank/gauge'
import { sampleDetail, SampleProcesses } from '../src/renderer/src/tank/sample'
import { DEPTH, SURFACE, TankSpace } from '../src/renderer/src/tank/space'
import { placeTag, type Box } from '../src/renderer/src/tank/tags'
import { adviceFor, LONG_BUSY, MemoryWatch } from '../src/renderer/src/tank/worry'
import type { Creature, ProcessStatus } from '../src/shared/processes'

const MB = 2 ** 20
const process = (id: number, name: string, extra: Partial<ProcessStatus> = {}): ProcessStatus => ({
  id,
  name,
  kind: 'fish',
  memory: 50 * MB,
  cpu: 0,
  hung: false,
  age: null,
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

  it.each([true, false])('窓を狭くしても、エビは画面の中に散らばる(動きを減らす設定: %s)', (still) => {
    const model = openTank(many(100, (i) => process(i + 1, `service ${i}`, { kind: 'shrimp' })), 1600, 900)
    model.space.resize(700, 900)
    if (still) model.arrange()
    else model.step(1 / 30)
    const xs = [...model.shrimps.values()].map((s) => model.space.screenX(s.x, s.z))
    expect(Math.min(...xs)).toBeGreaterThanOrEqual(0)
    expect(Math.max(...xs)).toBeLessThanOrEqual(700)
    expect(xs.filter((x) => x < 100 || x > 600).length).toBeLessThan(50) // 端に固まらない
  })
})

describe('メモリの見張り', () => {
  /** 1秒ごとのメモリ(MB)を渡し、知らせた時刻(秒)と、最後に増えた量(MB)を返す。 */
  const watch = (seconds: number, memory: (second: number) => number) => {
    const log = new MemoryWatch()
    const told: number[] = []
    let grown = 0
    for (let s = 0; s < seconds; s++) {
      const growing = log.update([process(1, 'a', { memory: memory(s) * MB })])
      if (growing.has(1)) told.push(s)
      grown = (growing.get(1) ?? 0) / MB
    }
    return { from: told[0] ?? null, times: told.length, grown }
  }

  it('3分以上増え続け、300MB以上増えたら知らせる', () => {
    const { from, grown } = watch(300, (s) => 200 + s * 2)
    expect(from).toBeGreaterThanOrEqual(180)
    expect(from).toBeLessThan(245)
    expect(grown).toBeCloseTo(299 * 2, 0)
  })

  it('ゆっくりでも、増え続ければ知らせる。増え方がわずかなら、知らせない', () => {
    expect(watch(900, (s) => 100 + s * 0.7).from).toBeGreaterThan(400)
    expect(watch(3600, (s) => 100 + s * 0.3).from).toBeNull()
  })

  it('初めに一気に増えて落ち着いたものや、増え減りをくり返すものは、知らせない', () => {
    expect(watch(900, (s) => (s < 20 ? 50 + s * 60 : 1250 + Math.min(20, s / 40))).from).toBeNull()
    expect(watch(1800, (s) => 200 + (s % 150) * 6).from).toBeNull()
  })

  it('途中で少し減りながらでも、増え続けていれば知らせる', () => {
    expect(watch(400, (s) => 200 + s * 3 - (s % 10) * 8).from).not.toBeNull()
  })

  it.each([300, 315, 330, 345, 359])('増えるのが止まれば、2分以内にやめる(%s秒で止まる)', (stop) => {
    const log = new MemoryWatch()
    const told = Array.from({ length: 700 }, (_, s) =>
      log.update([process(1, 'a', { memory: (200 + Math.min(s, stop) * 5) * MB })]).has(1)
    )
    expect(told[stop]).toBe(true)
    expect(told.lastIndexOf(true) - stop).toBeLessThanOrEqual(120)
  })

  it.each<[string, (s: number) => number]>([
    ['途中に高い山が1つある', (s) => 200 + s * 2 + (s >= 270 && s < 273 ? 1500 : 0)],
    ['長く続く山がある', (s) => 200 + s * 2 + (s >= 400 && s < 440 ? 1500 : 0)],
    ['45秒ごとに増え減りする', (s) => 200 + s * 1.5 + ((s % 45) / 45) * (50 + ((Math.floor(s / 45) * 137) % 350))],
    ['ときどき高い山がある', (s) => 200 + s * 2 + (s % 200 < 2 ? 600 : 0)],
    ['ためては片付けるのをくり返す', (s) => 200 + s * 1.5 + ((s % 20) / 20) * (50 + ((Math.floor(s / 20) * 137) % 350))]
  ])('増え続けている間は、点いたり消えたりしない(%s)', (_, memory) => {
    const { from, times } = watch(1800, memory)
    expect(from).not.toBeNull()
    expect(times).toBe(1800 - from!)
  })

  it('大きく使った後に減ってから、また増え続けても知らせる', () => {
    expect(watch(700, (s) => (s < 100 ? 3000 : 200 + (s - 100) * 3)).from).not.toBeNull()
  })

  it('一気に減ったら、すぐにやめる', () => {
    const { times } = watch(400, (s) => (s < 300 ? 200 + s * 4 : 150))
    expect(times).toBeGreaterThan(0)
    expect(times).toBeLessThanOrEqual(300 - 180)
  })

  it('ほかのプロセスの値と混ざらず、終わったものは忘れる', () => {
    const log = new MemoryWatch()
    const at = (s: number) => [process(1, 'a', { memory: (100 + s * 3) * MB }), process(2, 'a', { memory: 500 * MB })]
    for (let s = 0; s < 260; s++) log.update(at(s))
    expect([...log.update(at(260)).keys()]).toEqual([1])
    log.update([])
    expect(log.update(at(261)).size).toBe(0)
  })
})

describe('要注意', () => {
  const worries = (model: TankModel) => model.worries.map((w) => `${w.kind} ${w.app.name}`)
  const receive = (model: TankModel, list: ProcessStatus[], times: number): void => {
    for (let i = 0; i < times; i++) model.receive(list, false)
  }
  const BUSY = { cpu: 90 }

  it('CPUを3分使い続けたら知らせ、収まれば10秒ほどでやめる', () => {
    const list = [process(1, 'a', BUSY), process(2, 'b', { cpu: 20 })]
    const model = openTank(list)
    receive(model, list, LONG_BUSY - 2)
    expect(worries(model)).toEqual([])
    receive(model, list, 1)
    expect(worries(model)).toEqual(['cpu a'])
    expect(model.worries[0]!.reason).toBe('CPUを使い続けています　3分')
    expect(model.fish.get('#1')!.worry).toBe(model.worries[0])
    expect(model.fish.get('#2')!.worry).toBeNull()
    receive(model, [process(1, 'a', { cpu: 5 })], 10)
    expect(worries(model)).toEqual([])
    expect(model.fish.get('#1')!.worry).toBeNull()
  })

  it('一瞬だけ下がっても数え直さない。ときどき跳ね上がるだけなら、知らせない', () => {
    const model = openTank([])
    for (let s = 0; s < 400; s++) {
      const cpu = s % 5 ? 90 : 10
      model.receive([process(1, 'a', { cpu }), process(2, 'b', { cpu: s % 4 ? 0 : 100 }), process(3, 'c')], false)
    }
    expect(worries(model)).toEqual(['cpu a'])
  })

  it('自分のCPUは知らせない。水槽を眺めているだけで出てしまう', () => {
    const list = [process(1, 'Rigorama', BUSY)]
    const model = openTank(list)
    receive(model, list, LONG_BUSY + 20)
    expect(worries(model)).toEqual([])
    receive(model, [{ ...list[0]!, hung: true }], 1)
    expect(worries(model)).toEqual(['hung Rigorama'])
  })

  it('描いていなかっただけなら、数え直さない', () => {
    const list = [process(1, 'a', BUSY)]
    const model = openTank(list)
    receive(model, list, LONG_BUSY - 5)
    for (let i = 0; i < 10; i++) model.receive(list, true, false) // ほかの窓に隠れている間
    expect(worries(model)).toEqual(['cpu a'])
  })

  it('多くのコアを一瞬だけ使うものは、知らせない', () => {
    const model = openTank([])
    for (let s = 0; s < 400; s++) model.receive([process(1, 'a', { cpu: s % 10 ? 0 : 800 })], false)
    expect(worries(model)).toEqual([])
  })

  it('後から種類が2つに分かれても、倍の速さで数えない', () => {
    const model = openTank([process(1, 'a', { ...BUSY, kind: 'shrimp' })])
    receive(model, [process(1, 'a', { ...BUSY, kind: 'shrimp' })], 30)
    receive(model, [process(1, 'a', BUSY), process(2, 'a', { ...BUSY, kind: 'big' })], 120)
    expect(worries(model)).toEqual([])
  })

  it('出しきれない4つ目も、選べば理由が分かる', () => {
    const list = [1, 2, 3, 4].map((id) => process(id, `app ${id}`, { hung: true }))
    const model = openTank(list)
    expect(model.worried).toHaveLength(3)
    const fourth = model.fish.get('#4')!
    expect(fourth.worry).toBeNull()
    expect(model.worryOf(fourth)?.reason).toBe('応答していません')
    expect(model.carriers.get(fourth.app.key)).toBe(fourth)
  })

  it('応答していないのは、そのプロセスの魚だけ。CPUは、同じアプリのどの魚にも当てはまる', () => {
    const list = [process(1, 'a', { hung: true }), process(2, 'a'), process(3, 'b', BUSY), process(4, 'b')]
    const model = openTank(list)
    receive(model, list, LONG_BUSY)
    const kindOf = (id: number) => model.worryOf(model.fish.get(`#${id}`)!)?.kind ?? null
    expect([1, 2, 3, 4].map(kindOf)).toEqual(['hung', null, 'cpu', 'cpu'])
  })

  it('後から種類が変わっても、数え直さない', () => {
    const model = openTank([process(1, 'a', { ...BUSY, kind: 'shrimp' })])
    receive(model, [process(1, 'a', { ...BUSY, kind: 'shrimp' })], LONG_BUSY - 10)
    receive(model, [process(1, 'a', BUSY)], 12)
    expect(worries(model)).toEqual(['cpu a'])
  })

  it('同じくらい忙しいものが4つあっても、出すものを入れ替えない', () => {
    const at = (s: number) => ['a', 'b', 'c', 'd'].map((name, i) => process(i + 1, name, { cpu: 90 + ((s * 7 + i * 5) % 20) }))
    const model = openTank(at(0))
    for (let s = 0; s < LONG_BUSY; s++) model.receive(at(s), false)
    const before = worries(model)
    expect(before).toHaveLength(3)
    expect(model.allWorries).toHaveLength(4)
    for (let s = 0; s < 60; s++) {
      model.receive(at(s), false)
      expect(worries(model)).toEqual(before)
    }
  })

  it('見ていなかった時間は、使い続けたことにしない', () => {
    const list = [process(1, 'a', BUSY)]
    const model = openTank(list)
    receive(model, list, LONG_BUSY - 2)
    model.receive(list, true)
    receive(model, list, 10)
    expect(worries(model)).toEqual([])
  })

  it('ゲームは、CPUを使い続けても知らせない。固まったら知らせる', () => {
    const list = [process(1, 'g', { ...BUSY, kind: 'big' })]
    const model = openTank(list)
    receive(model, list, LONG_BUSY + 5)
    expect(worries(model)).toEqual([])
    receive(model, [{ ...list[0]!, hung: true }], 1)
    expect(worries(model)).toEqual(['hung g'])
  })

  it('急ぐ順に3つまで。1つのアプリには1つだけ', () => {
    const list = [
      ...['a', 'b', 'c', 'd'].map((name, i) => process(i + 1, name, { cpu: 60 + i * 10 })),
      process(9, 'd', { hung: true })
    ]
    const model = openTank(list.slice(1))
    receive(model, list.slice(1), 30)
    receive(model, list, LONG_BUSY) // aだけ、後から始まった
    expect(worries(model)).toEqual(['hung d', 'cpu b', 'cpu c'])
    expect(model.worried.map((d) => d.members[0]!.id)).toEqual([9, 2, 3])
  })

  it('同じアプリの中では、同じ1匹に付け続ける', () => {
    const at = (a: number, b: number) => [process(1, 'a', { cpu: a }), process(2, 'a', { cpu: b })]
    const model = openTank(at(80, 60))
    receive(model, at(80, 60), LONG_BUSY)
    const [first] = model.worried
    receive(model, at(60, 80), 1)
    expect(model.worried).toEqual([first])
    receive(model, at(1, 99), 1)
    expect(model.worried[0]).not.toBe(first)
  })

  it('固まった魚はその場で止まり、戻ればまた泳ぐ', () => {
    const frozen = [process(1, 'a', { hung: true })]
    const model = openTank([process(1, 'a')])
    run(model, frozen, 8)
    const fish = model.fish.get('#1')!
    const before = [fish.x, fish.y, fish.z, fish.phase, fish.yaw]
    run(model, frozen, 20)
    for (const [i, now] of [fish.x, fish.y, fish.z, fish.phase, fish.yaw].entries()) expect(now).toBeCloseTo(before[i]!, 1)
    expect(fish.chill).toBeGreaterThan(0.99)
    run(model, [process(1, 'a')], 8)
    expect(fish.chill).toBeLessThan(0.01)
    expect(fish.phase - before[3]!).toBeGreaterThan(5)
  })

  it('働いている途中で固まったエビと、忙しい群れの魚も、その場で止まる', () => {
    const at = (hung: boolean) => [
      process(1, 's', { ...BUSY, kind: 'shrimp', hung }),
      ...[2, 3, 4].map((id) => process(id, 'a', { ...BUSY, hung: hung && id === 2 }))
    ]
    const model = openTank(at(false))
    run(model, at(false), 10)
    run(model, at(true), 8)
    const [shrimp, fish] = [model.shrimps.values().next().value!, model.fish.get('#2')!]
    expect(shrimp.rise).toBeGreaterThan(0.5)
    const state = () => [shrimp, fish].flatMap(({ x, y, z, yaw }) => [x, y, z, yaw])
    const before = state()
    run(model, at(true), 20)
    for (const [i, now] of state().entries()) expect(Math.abs(now - before[i]!)).toBeLessThan(0.15)
  })

  it('底で固まったエビは、振り返らない', () => {
    const list = many(20, (i) => process(i + 1, `s${i}`, { kind: 'shrimp', hung: true }))
    const model = openTank(list)
    for (const s of model.shrimps.values()) s.worry = model.allWorries[0]!
    for (const s of model.shrimps.values()) s.chill = 1
    const sides = [...model.shrimps.values()].map((s) => s.side)
    for (let i = 0; i < 30 * 60; i++) model.step(1 / 30)
    expect([...model.shrimps.values()].map((s) => s.side)).toEqual(sides)
  })

  it('メモリが増え続けた魚はふくらむ', () => {
    const at = (s: number) => [process(1, 'a', { memory: (100 + s * 5) * MB })]
    const model = openTank(at(0))
    for (let s = 1; s < 300; s++) {
      model.receive(at(s), false)
      for (let i = 0; i < 10; i++) model.step(0.1)
    }
    expect(model.worries[0]!.kind).toBe('memory')
    expect(model.fish.get('#1')!.puff).toBeGreaterThan(0.8)
  })

  it('動きを減らす設定でも、すぐに姿を変える', () => {
    const model = openTank([process(1, 'a', { hung: true }), process(2, 's', { kind: 'shrimp', hung: true })])
    model.arrange()
    for (const d of dwellers(model)) expect([d.alarm, d.chill]).toEqual([1, 1])
  })

  it('裏方には、開き直すことを勧めない', () => {
    const list = [process(1, 'a', { kind: 'shrimp', hung: true, ...BUSY }), process(2, 'b', { kind: 'shrimp', ...BUSY })]
    const model = openTank(list)
    receive(model, list, LONG_BUSY)
    expect(worries(model)).toEqual(['hung a', 'cpu b'])
    for (const worry of model.worries) expect(adviceFor(worry)).not.toMatch(/開き直/)
  })

  it('後から種類が変わっても、選んでいた1匹を追いかける', () => {
    const model = openTank([process(1, 'a', { kind: 'shrimp' })])
    const chosen = model.shrimps.values().next().value!
    model.receive([process(1, 'a')], false)
    model.receive([process(1, 'a')], false)
    expect(model.find(chosen)?.members[0]!.id).toBe(1)
  })
})

describe('名札の場所', () => {
  const room = { left: 0, right: 1000, top: 90, bottom: 700 }
  const size = { width: 200, height: 50 }
  const place = (x: number, y: number, others: Box[] = [], below = false) => placeTag({ x, y }, 30, size, room, others, below)
  const overlaps = (a: Box, b: Box): boolean =>
    Math.abs(a.x - b.x) < (a.width + b.width) / 2 && a.y < b.y + b.height && b.y < a.y + a.height

  it('上に置き、入らなければ下に置く。左右にはみ出さない', () => {
    expect(place(500, 400).y).toBeLessThan(400)
    expect(place(500, 150).y).toBeGreaterThan(150)
    expect(place(5, 400).x - 100).toBeGreaterThanOrEqual(0)
    expect(place(995, 400).x + 100).toBeLessThanOrEqual(1000)
  })

  it('近くに集まっても、重ならない', () => {
    for (const y of [120, 300, 650]) {
      const boxes: Box[] = []
      for (let i = 0; i < 4; i++) boxes.push(place(500 + i * 20, y + i * 5, boxes))
      for (const [i, a] of boxes.entries()) for (const b of boxes.slice(i + 1)) expect(overlaps(a, b)).toBe(false)
    }
  })

  it('下に置いていたものは、上が空いても下のまま', () => {
    expect(place(500, 400, [], true).y).toBeGreaterThan(400)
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
  const real = (app: { name: string }): string => app.name
  const names = (sorted: { name: string }[]) => sorted.map(real).join('')

  it('メモリの順と、CPUの順に並べる', () => {
    expect(names(sortApps(apps, 'memory', real))).toBe('bca')
    expect(names(sortApps(apps, 'cpu', real))).toBe('cab')
  })

  it('名前の順は、大文字と小文字を分けず、数字は大きさで比べる', () => {
    const mixed = ['Zoo', 'app10', 'かに', 'App2', 'beta', 'いか', 'app1']
    const tank = openTank(mixed.map((name, i) => process(i + 1, name)))
    expect(sortApps([...tank.apps.values()], 'name', real).map(real)).toEqual([
      ...['app1', 'App2', 'app10', 'beta', 'Zoo'],
      ...['いか', 'かに']
    ])
  })

  it('名前を隠している間は、画面に出ている呼び名の順に並べる', () => {
    const tank = openTank(Array.from({ length: 12 }, (_, i) => process(i + 1, `架空${99 - i}`)))
    const mask = new TankNames()
    mask.masked = true
    const all = [...tank.apps.values()]
    const shown = sortApps(all, 'name', (app) => mask.app(app)).map((app) => mask.app(app))
    expect(shown).toEqual(all.map((_, i) => `アプリ ${i + 1}`))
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

describe('PC全体のメモリ', () => {
  it('PCの画面と同じ書き方にする', () => {
    const gb = 1024 ** 3
    // Windowsが使えるのは、付けた量より少し少ない
    expect(memoryTexts({ used: 17.94 * gb, total: 63.9 * gb })).toEqual(['17.9 GB', '/ 64 GB'])
    expect(memoryTexts({ used: 3.96 * gb, total: 7.8 * gb })).toEqual(['4.0 GB', '/ 8 GB'])
  })
})

describe('見本', () => {
  const steps = (sample: SampleProcesses, count: number): ProcessStatus[] => {
    let last: ProcessStatus[] = []
    for (let i = 0; i < count; i++) last = sample.next().processes!
    return last
  }

  it('同じ名前の、別のアプリがない', () => {
    const kinds = new Map<string, Set<Creature>>()
    for (const p of new SampleProcesses(dice()).next().processes!) kinds.set(p.name, (kinds.get(p.name) ?? new Set()).add(p.kind))
    expect([...kinds.values()].every((k) => k.size === 1)).toBe(true)
    expect(kinds.size).toBeGreaterThan(170)
  })

  it('場面を替えると、前の場面のものは終わる', () => {
    const sample = new SampleProcesses(dice())
    const usual = sample.next().processes!.length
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

  it('PC全体のメモリは、待機中はPCの画面の見本と同じで、ゲームを始めると増える', () => {
    const sample = new SampleProcesses(dice())
    expect(memoryTexts(sample.next().memory)).toEqual(['17.9 GB', '/ 64 GB'])
    const used = sample.next().memory.used
    sample.setScene('game')
    for (let i = 0; i < 30; i++) sample.next()
    const { memory } = sample.next()
    expect(memory.used).toBeGreaterThan(used + 5 * 1024 ** 3)
    expect(memory.used).toBeLessThan(memory.total)
  })

  it('森では、後から始めたゲームが30秒ほどで育つ', () => {
    const sample = new SampleProcesses(dice(), true)
    const first = sample.next()
    expect(first.signedIn).toBeGreaterThan(3600)
    expect(first.processes!.filter((p) => p.age! < 600).map((p) => p.name)).toEqual(['notecard', 'notecard', 'clipstack'])
    sample.setScene('game')
    const game = steps(sample, 30).find((p) => p.kind === 'big')!
    expect(game.age).toBeGreaterThan(600)
  })

  it('説明文があるものと、ないものがある', () => {
    expect(sampleDetail('webfox', 1).description).toBeTruthy()
    expect(sampleDetail('svchost', 94)).toMatchObject({ moreServices: 89 })
    expect(sampleDetail('知らない名前', 1)).toEqual({ description: null, company: null, services: [], moreServices: 0 })
  })
})

import { describe, expect, it } from 'vitest'
import { BUSY, CALM, CalmWatch } from '../src/renderer/src/forest/calm'
import { figureOf } from '../src/renderer/src/forest/figure'
import { newDeer, stepDeer } from '../src/renderer/src/forest/gait'
import { ForestModel } from '../src/renderer/src/forest/model'
import { growthOf, heightOf, inGlade } from '../src/renderer/src/forest/plants'
import { shapeOf } from '../src/renderer/src/forest/shape'
import { ForestSpace } from '../src/renderer/src/forest/space'
import { Stag } from '../src/renderer/src/forest/stag'
import { forestDepth, moonAt } from '../src/renderer/src/forest/surroundings'
import { seeded } from '../src/renderer/src/tank/dice'
import { MAX_SHOWN } from '../src/renderer/src/tank/roster'
import { SampleProcesses } from '../src/renderer/src/tank/sample'
import { LONG_BUSY } from '../src/renderer/src/tank/worry'
import type { Creature, ProcessStatus } from '../src/shared/processes'

const MB = 2 ** 20
const HOUR = 3600
const process = (id: number, name: string, extra: Partial<ProcessStatus> = {}): ProcessStatus => ({
  ...{ id, name, kind: 'fish', memory: 50 * MB, cpu: 0, hung: false, age: HOUR },
  ...extra
})
const many = (count: number, make: (i: number) => ProcessStatus): ProcessStatus[] =>
  Array.from({ length: count }, (_, i) => make(i))
const PC = { cores: 20, signedIn: 4 * HOUR, gpu: null }

function openForest(processes: ProcessStatus[] = [], width = 1280, height = 800): ForestModel {
  const space = new ForestSpace()
  space.resize(width, height)
  const model = new ForestModel(space, seeded(7))
  model.receive(processes, true, true, PC)
  return model
}
/** 1秒ごとに値を渡しながら進める。 */
function run(model: ForestModel, processes: ProcessStatus[], seconds: number, rate = 30): void {
  for (let s = 0; s < seconds; s++) {
    model.receive(processes, false, false, PC)
    for (let i = 0; i < rate; i++) model.step(1 / rate)
  }
}
const treeOf = (model: ForestModel, name: string, kind: Creature = 'fish') => model.trees.get(`${kind} ${name}`)!

describe('木の形', () => {
  const kinds: Creature[] = ['fish', 'small', 'big']

  it('同じ名前なら、いつも同じ形になる', () => {
    for (const kind of kinds) expect(shapeOf('editor', kind, 3, 1)).toEqual(shapeOf('editor', kind, 3, 1))
    expect(shapeOf('editor', 'fish', 3, 1).branches).not.toEqual(shapeOf('viewer', 'fish', 3, 1).branches)
  })

  it('プロセスが増えて茂っても、大きく描いても、枝ぶりは変わらない', () => {
    for (const name of ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']) {
      for (const kind of kinds) {
        const [thin, thick, large] = [shapeOf(name, kind, 1, 1), shapeOf(name, kind, 40, 1), shapeOf(name, kind, 1, 2.6)]
        expect(thick.branches).toEqual(thin.branches)
        expect(large.branches).toEqual(thin.branches)
        expect(thick.leaves.length).toBeGreaterThan(thin.leaves.length * 1.3)
        expect(large.leaves.length).toBeGreaterThan(thin.leaves.length * 1.3)
      }
    }
  })

  it('どの名前でも、高さ1に収まり、地面に潜らず、葉が多すぎない', () => {
    for (let i = 0; i < 60; i++) {
      for (const kind of kinds) {
        const { leaves, branches, wide } = shapeOf(`アプリ${i}`, kind, 60, 2.6)
        expect(leaves.length).toBeGreaterThan(50)
        expect(leaves.length).toBeLessThan(12_000)
        expect(Math.min(...leaves.map((l) => l.y))).toBeGreaterThan(-0.05)
        expect(Math.max(...leaves.map((l) => l.y))).toBeLessThan(1.05)
        expect(Math.max(...branches.map((b) => b.curve[5]))).toBeLessThanOrEqual(1)
        expect(wide).toBeLessThan(1.6)
      }
    }
  })
})

describe('高さと育ち方', () => {
  it('メモリが多いほど高く、差は縮める。ゲームはいちばん高い', () => {
    const heights = [1, 10, 100, 1000, 9000].map((mb) => heightOf('fish', mb * MB))
    expect([...heights].sort((a, b) => a - b)).toEqual(heights)
    expect(heights.at(-1)! / heights[1]!).toBeLessThan(6)
    expect(heightOf('big', 1)).toBeGreaterThanOrEqual(heightOf('fish', 64_000 * MB) - 0.1)
    expect(heightOf('shrimp', 9000 * MB)).toBeLessThan(0.5)
  })

  it('3分で3割、10分で育ちきる。始まってすぐ、芽が分かる', () => {
    expect(growthOf(180)).toBeCloseTo(0.3)
    expect([600, 5000, Infinity].map(growthOf)).toEqual([1, 1, 1])
    expect(growthOf(5)).toBeGreaterThan(0.06)
    let last = -1
    for (let age = 0; age <= 700; age++) {
      expect(growthOf(age)).toBeGreaterThanOrEqual(last)
      last = growthOf(age)
    }
  })
})

describe('森の深さと月', () => {
  it('始めの数時間で早めに深くなり、24時間でいちばん深くなる。分からなければ中くらい', () => {
    const depths = [0, 0.1, 1, 4, 12, 24, 100].map((hours) => forestDepth(hours * HOUR))
    expect([...depths].sort((a, b) => a - b)).toEqual(depths)
    expect(depths[0]).toBeGreaterThan(0)
    expect(depths[3]).toBeGreaterThan(0.5)
    expect(depths.slice(5)).toEqual([1, 1])
    expect(forestDepth(null)).toBeCloseTo(0.5)
  })

  it('18時に左から上り、0時にいちばん高く、6時に右へ沈む。昼も同じ道を通る', () => {
    const at = (hours: number, minutes = 0) => moonAt(new Date(2026, 11, 31, hours, minutes))
    expect(at(18).across).toBe(0)
    expect(at(0)).toEqual({ across: 0.5, height: 1, light: 1 })
    expect(at(5, 59).across).toBeCloseTo(1, 2)
    for (const hours of [19, 22, 3, 5]) expect(at((hours + 12) % 24)).toEqual(at(hours))
    expect([at(18).light, at(18, 15).light, at(18, 30).light, at(5, 45).light]).toEqual([0, 0.5, 1, 0.5])
  })
})

describe('木とキノコの出入り', () => {
  it('アプリ1種類につき1本。裏方は、キノコにする', () => {
    const model = openForest([process(1, 'a'), process(2, 'A'), process(3, 'b'), process(4, 'svc', { kind: 'shrimp' })])
    expect([...model.trees.keys()]).toEqual(['fish a', 'fish b'])
    expect([...model.mushrooms.keys()]).toEqual(['shrimp svc'])
    expect(treeOf(model, 'a').members).toHaveLength(2)
    expect(treeOf(model, 'a').memory).toBe(100 * MB)
  })

  it('開いたときに動いているものは、育った姿で立っている', () => {
    const model = openForest([process(1, 'old'), process(2, 'young', { age: 180 }), process(3, 'unknown', { age: null })])
    const full = heightOf('fish', 50 * MB)
    expect(treeOf(model, 'old').height).toBeCloseTo(full)
    expect(treeOf(model, 'young').height / full).toBeCloseTo(0.3)
    expect(treeOf(model, 'unknown').height).toBeCloseTo(full) // 長さを読めなければ、育った木にする
    expect([...model.trees.values()].every((t) => t.fade === 1)).toBe(true)
  })

  it('後から始まったものは、続けて2回見えてから芽を出し、伸びていく', () => {
    const model = openForest([process(1, 'a')])
    const next = (age: number | null) => [process(1, 'a'), process(2, 'b', { age, memory: 500 * MB })]
    model.receive(next(0.5), false, false, PC)
    expect(model.trees.size).toBe(1)
    model.receive(next(1.5), false, false, PC)
    const tree = treeOf(model, 'b')
    expect(tree.height).toBeLessThan(0.2)
    for (let i = 0; i < 150; i++) model.step(1 / 30)
    const sprout = tree.height
    expect(sprout).toBeGreaterThan(0.25)
    for (let i = 0; i < 30 * 700; i++) model.step(1 / 30)
    expect(tree.height).toBeCloseTo(heightOf('fish', 500 * MB), 1)

    // 長さを読めなくても、始まるところを見ていたら、芽から育てる
    const blind = openForest([])
    for (let i = 0; i < 2; i++) blind.receive([process(9, 'c', { age: null })], false, false, PC)
    expect(treeOf(blind, 'c').height).toBeLessThan(0.2)
  })

  it('いちばん古いプロセスが先に終わっても、縮まない', () => {
    const model = openForest([process(1, 'a', { age: HOUR }), process(2, 'a', { age: 5 })])
    const { height } = treeOf(model, 'a')
    run(model, [process(2, 'a', { age: 8, memory: 100 * MB })], 5)
    expect(treeOf(model, 'a').height).toBeCloseTo(height, 1)
  })

  it('最後のプロセスが終わったら、光の粒になって散る。静かに受け取ったときは、見せない', () => {
    const model = openForest([process(1, 'a'), process(2, 'a'), process(3, 'b')])
    model.receive([process(2, 'a'), process(3, 'b')], false, false, PC)
    expect([model.trees.size, model.motes.length]).toEqual([2, 0])
    model.receive([process(3, 'b')], false, false, PC)
    expect(model.trees.size).toBe(1)
    expect(model.leaving).toHaveLength(1)
    expect(model.motes.length).toBeGreaterThan(20)
    run(model, [process(3, 'b')], 6)
    expect([model.leaving.length, model.motes.length]).toEqual([0, 0])
    model.receive([], true, true, PC)
    expect([model.trees.size, model.leaving.length, model.motes.length]).toEqual([0, 0, 0])
  })

  it('一度に多く終わっても、粒が増えすぎない', () => {
    const model = openForest(many(80, (i) => process(i, `app${i}`)))
    model.receive([], false, false, PC)
    expect(model.motes.length).toBeLessThanOrEqual(500)
    expect(model.motes.every((m) => Number.isFinite(m.x + m.y + m.d))).toBe(true)
  })

  it('後から種類が変わっただけなら、散らさない', () => {
    const model = openForest([process(1, 'a', { kind: 'shrimp' })])
    const now = [process(1, 'a')]
    const chosen = model.mushrooms.get('shrimp a')!
    model.receive(now, false, false, PC)
    expect([model.mushrooms.size, model.trees.size, model.motes.length]).toEqual([0, 1, 0])
    expect(model.find(chosen)).toBe(treeOf(model, 'a')) // 選んでいても、欄が閉じない
    expect(treeOf(model, 'a').height).toBeGreaterThan(1)
  })

  it('長さを読めなければ、始まるところを見ていたものだけを、芽から育てる', () => {
    const list = many(120, (i) => process(i, `app${i}`, { age: null, memory: (i + 5) * MB }))
    const model = openForest(list)
    const old = model.summon('fish app0')! // 多すぎて、立てていなかったもの
    expect(old.height).toBeCloseTo(heightOf('fish', 5 * MB))
    const late = openForest([])
    const next = [process(1, 'late', { age: null })]
    for (let s = 0; s < 5; s++) late.receive(next, false, false, PC)
    late.arrange()
    expect(treeOf(late, 'late').height).toBeLessThan(1)
    for (let s = 0; s < 600; s++) late.receive(next, false, false, PC)
    late.arrange() // 動きを減らす設定でも育つ
    expect(treeOf(late, 'late').height).toBeCloseTo(heightOf('fish', 50 * MB))
    const slept = openForest([])
    for (let s = 0; s < 5; s++) slept.receive(next, false, false, PC)
    slept.receive(next, true, true, PC) // 値が届かなかった間の長さは、分からない
    expect(treeOf(slept, 'late').height).toBeCloseTo(heightOf('fish', 50 * MB))
  })
})

describe('木の場所', () => {
  const sample = new SampleProcesses(seeded(3)).next().processes!

  it('草地をふさがず、起動し直しても同じ所に立つ', () => {
    const [first, second] = [openForest(sample), openForest(sample)]
    const spots = (model: ForestModel) => [...model.trees].map(([key, { u, d }]) => [key, u, d])
    expect(spots(first)).toEqual(spots(second))
    expect([...first.trees.values()].filter(inGlade)).toEqual([])
  })

  it('いちど立ったら、値が変わっても、ほかの木が増えても動かない', () => {
    const model = openForest([process(1, 'a')])
    const { u, d } = treeOf(model, 'a')
    run(model, [process(1, 'a', { memory: 4000 * MB }), ...many(30, (i) => process(i + 2, `app${i}`))], 3)
    expect([treeOf(model, 'a').u, treeOf(model, 'a').d]).toEqual([u, d])
  })

  it('ゲームは草地の奥に立ち、いくつあっても重ならない', () => {
    const model = openForest(many(9, (i) => process(i, `game${i}`, { kind: 'big' })))
    const spots = [...model.trees.values()].map(({ u, d }) => `${u} ${d}`)
    expect(new Set(spots).size).toBe(9)
    expect([...model.trees.values()].every(({ d }) => d > 21)).toBe(true)
    const two = openForest(many(2, (i) => process(i, `game${i}`, { kind: 'big' })))
    const [left, right] = [...two.trees.values()].map(({ u }) => u).sort((a, b) => a - b)
    expect(right! - left!).toBeGreaterThan(0.8) // 葉が重ならないように、離れて立つ
  })

  it('100本まで。要注意のものと、選んだものは、メモリが少なくても必ず立てる', () => {
    const all = many(130, (i) => process(i, `app${i}`, { memory: (i + 5) * MB }))
    const model = openForest(all)
    expect(model.trees.size).toBe(MAX_SHOWN)
    expect(model.trees.has('fish app0')).toBe(false)
    expect(model.apps.size).toBe(130) // 一覧には、すべて出す
    const picked = model.summon('fish app1')!
    expect(picked.app.name).toBe('app1')
    model.pinned = 'fish app1'
    all[0] = { ...all[0]!, hung: true }
    run(model, all, 3)
    expect(model.trees.size).toBe(MAX_SHOWN)
    expect([treeOf(model, 'app1'), treeOf(model, 'app0')].every(Boolean)).toBe(true)
    expect(model.worried.map((plant) => plant.app.name)).toEqual(['app0'])
    model.pinned = null
    run(model, all, 1)
    expect(model.trees.has('fish app1')).toBe(false)
    expect(model.motes.filter((m) => m.climb > 0)).toEqual([]) // 数を減らしただけなので、散らさない
    expect(model.summon('知らない鍵')).toBeNull()
  })

  it('選んだものの種類が後から変わっても、メモリが少ないからと消さない', () => {
    const all = many(130, (i) => process(i, `app${i}`, { memory: (i + 5) * MB }))
    const model = openForest([{ ...all[0]!, kind: 'shrimp' }, ...all.slice(1)])
    const chosen = model.mushrooms.get('shrimp app0')!
    model.pinned = chosen.app.key
    model.receive(all, false, false, PC)
    expect(model.find(chosen)).toBe(treeOf(model, 'app0'))
  })

  it('一瞬だけ動くものがあっても、立っている木は消えない', () => {
    const list = many(103, (i) => process(i, `app${i}`, { memory: (i + 5) * MB }))
    const model = openForest(list)
    const standing = [...model.trees.keys()]
    for (let i = 0; i < 20; i++) {
      model.receive(i % 2 ? list : [...list, process(1000 + i, 'once', { memory: 300 * MB, age: 0 })], false, false, PC)
      expect([...model.trees.keys()]).toEqual(standing)
    }
  })

  it('境目で少し増え減りしても、立つ木を入れ替えない', () => {
    const list = (swing: number) => many(101, (i) => process(i, `app${i}`, { memory: (i === 0 ? 100 + swing : i === 1 ? 100 : 500) * MB }))
    const model = openForest(list(-10))
    for (let i = 0; i < 20; i++) model.receive(list(i % 2 ? 20 : -20), false, false, PC)
    expect([model.trees.has('fish app0'), model.trees.has('fish app1')]).toEqual([false, true])
  })

  it('0個でも500個でも崩れず、値が取れないものがあっても立つ', () => {
    for (const count of [0, 1, 500]) {
      const list = many(count, (i) => process(i, `app${i % 170}`, { kind: i % 3 ? 'fish' : 'shrimp', cpu: i % 5 ? 3 : null, age: null }))
      const model = openForest(list)
      run(model, list, 3)
      const all = [...model.trees.values(), ...model.mushrooms.values()]
      expect(all.length).toBeLessThanOrEqual(270)
      expect(all.every((p) => Number.isFinite(p.u + p.d + p.height + p.activity))).toBe(true)
    }
  })
})

describe('要注意の姿', () => {
  it('固まると枯れ、戻ると葉も戻る', () => {
    const [ill, well] = [[process(1, 'a', { hung: true })], [process(1, 'a')]]
    const model = openForest(well)
    run(model, ill, 6)
    expect(treeOf(model, 'a').chill).toBeGreaterThan(0.95)
    expect(treeOf(model, 'a').alarm).toBeGreaterThan(0.95)
    run(model, well, 6)
    expect(treeOf(model, 'a').chill).toBeLessThan(0.05)
  })

  it('枯れ葉は1回だけ落とし、量はコマの速さで変わらない', () => {
    const counts = [10, 30, 144].map((rate) => {
      const model = openForest([process(1, 'a')])
      const ill = [process(1, 'a', { hung: true })]
      model.receive(ill, false, false, PC)
      model.step(1 / rate)
      const { length } = model.motes
      for (let i = 0; i < rate; i++) model.step(1 / rate)
      expect(model.motes.length).toBeLessThanOrEqual(length)
      return length
    })
    expect(counts[0]).toBeGreaterThan(5)
    expect(new Set(counts).size).toBe(1)
  })

  it('開いたときや、見ていない間に固まったものは、もう葉が落ちた後にする', () => {
    const ill = [process(1, 'a', { hung: true })]
    const [opened, hidden] = [openForest(ill), openForest([process(1, 'a')])]
    hidden.receive(ill, true, false, PC)
    for (const model of [opened, hidden]) {
      expect(treeOf(model, 'a').chill).toBe(1)
      model.step(1 / 30)
      expect(model.motes).toEqual([])
    }
  })

  it('メモリが増え続けると、900MBでツタがいちばん上に届く', () => {
    const model = openForest([process(1, 'a')])
    let last = 0
    for (let s = 0; s < 600; s++) {
      model.receive([process(1, 'a', { memory: (50 + s * 2.5) * MB })], false, false, PC)
      model.step(1)
      const { ivy } = treeOf(model, 'a')
      expect(ivy).toBeGreaterThanOrEqual(last - 1e-9)
      last = ivy
    }
    expect(last).toBeGreaterThan(0.98)
  })

  it('動きを減らす設定では、すぐに姿を変え、粒も出さない', () => {
    const model = openForest([process(1, 'a'), process(2, 'b')])
    model.receive([process(1, 'a', { hung: true, memory: 900 * MB })], false, false, PC)
    model.arrange()
    const tree = treeOf(model, 'a')
    expect([tree.chill, tree.alarm, tree.height]).toEqual([1, 1, heightOf('fish', 900 * MB)])
    expect([model.motes, model.leaving]).toEqual([[], []])
  })
})

describe('PCが静かか', () => {
  const feed = (watch: CalmWatch, load: number | null, times: number, worried = false): boolean => {
    for (let i = 0; i < times; i++) watch.update(load, worried)
    return watch.isCalm
  }

  it('早くても10秒待ち、1分間の平均で決める', () => {
    const watch = new CalmWatch()
    expect(feed(watch, 3, 9)).toBe(false)
    expect(feed(watch, 3, 1)).toBe(true)
    feed(watch, 3, 50)
    expect(feed(watch, 90, 5)).toBe(true) // 一瞬だけ忙しくても、帰らない
    expect(feed(watch, 90, 15)).toBe(false)
  })

  it('10%と20%の間を行き来しても、出入りをくり返さない', () => {
    for (const start of [0, 100]) {
      const watch = new CalmWatch()
      const before = feed(watch, start, 60)
      let changes = 0
      for (let i = 0; i < 600; i++) {
        const was = watch.isCalm
        watch.update(i % 120 < 60 ? CALM + 1 : BUSY - 1, false)
        if (was !== watch.isCalm) changes++
      }
      expect([before, changes]).toEqual([start === 0, 0])
    }
  })

  it('要注意があれば帰り、なくなってからも少し待つ', () => {
    const watch = new CalmWatch()
    feed(watch, 2, 30)
    expect(feed(watch, 2, 1, true)).toBe(false)
    expect(feed(watch, 2, 9)).toBe(false)
    expect(feed(watch, 2, 1)).toBe(true)
  })

  it('測れない間は数えず、取り直す間は、今のままにする', () => {
    const watch = new CalmWatch()
    expect(feed(watch, null, 60)).toBe(false)
    feed(watch, 2, 20)
    watch.forget()
    expect(feed(watch, 90, 9)).toBe(true)
    expect(feed(watch, 90, 1)).toBe(false)
  })
})

describe('鹿', () => {
  const IDLE = [process(1, 'a', { cpu: 20 })]
  const settled = (): ForestModel => {
    const model = openForest(new SampleProcesses(seeded(3)).next().processes!.map((p) => ({ ...p, cpu: 0 })))
    return model
  }

  it('静かになると出てきて、忙しくなると、木の間へ逃げる', () => {
    const model = openForest(IDLE)
    run(model, IDLE, 8)
    expect(model.stag.isHere).toBe(false)
    run(model, IDLE, 5)
    expect([model.stag.isHere, model.stag.doing]).toEqual([true, 'walk'])
    run(model, IDLE, 25)
    expect(model.stag.distance).toBeLessThan(16)
    const game = [...IDLE, process(2, 'game', { kind: 'big', cpu: 900 })]
    run(model, game, 60)
    expect(model.stag.isHere).toBe(false)
  })

  it('Rigoramaが使うCPUでは、逃げない', () => {
    const own = [...IDLE, process(2, 'Rigorama', { cpu: 900 }), process(3, 'Rigorama.Sensors', { cpu: 900 })]
    const model = openForest(own)
    run(model, own, 30)
    expect(model.stag.isHere).toBe(true)
  })

  it('要注意が出ると、驚いて逃げる', () => {
    const model = openForest(IDLE)
    run(model, IDLE, 30)
    const hung = [process(1, 'a', { cpu: 20, hung: true })]
    run(model, hung, 1)
    expect(['startled', 'flee']).toContain(model.stag.doing)
    run(model, hung, 12)
    expect(model.stag.isHere).toBe(false)
  })

  it('CPUを使い続けている間は、PC全体が静かでも出てこない', () => {
    const busy = [process(1, 'a', { cpu: 90 })]
    const model = openForest(busy)
    run(model, busy, 30, 10)
    expect(model.stag.isHere).toBe(true)
    run(model, busy, LONG_BUSY, 10)
    expect(model.stag.isHere).toBe(false)
  })

  it('着いた足は滑らず、歩くときは、いつも2本以上が着いている', () => {
    const model = settled()
    const { stag } = model
    const seen = new Set<string>()
    let old: { x: number; d: number; swinging: boolean }[] | null = null
    let [slip, jump, fewest, checked] = [0, 0, 4, 0]
    for (let i = 0; i < 60 * 240; i++) {
      const [bx, bd, wasHere] = [stag.deer.x, stag.deer.d, stag.isHere]
      stag.step(1 / 60, i < 60 * 230, model.trees.values())
      if (!stag.isHere || !wasHere) {
        old = null
        continue
      }
      seen.add(stag.doing)
      checked++
      const { feet, running, x, d } = stag.deer
      jump = Math.max(jump, Math.hypot(x - bx, d - bd))
      feet.forEach((foot, j) => {
        const before = old?.[j]
        if (before && !before.swinging && !foot.swinging) slip = Math.max(slip, Math.hypot(foot.x - before.x, foot.d - before.d))
      })
      if (!running) fewest = Math.min(fewest, feet.filter((foot) => !foot.swinging).length)
      old = feet.map(({ x, d, swinging }) => ({ x, d, swinging }))
    }
    expect(slip).toBe(0)
    expect(fewest).toBeGreaterThanOrEqual(2)
    expect(jump).toBeLessThan(0.15)
    expect(checked).toBeGreaterThan(60 * 200)
    expect([...seen].sort()).toEqual(['flee', 'graze', 'look', 'startled', 'walk'])
  })

  it('コマの間隔が空いても、足は体から離れすぎない', () => {
    const deer = newDeer(0, 9, 0)
    deer.wish = 0.7
    for (let i = 0; i < 100; i++) {
      stepDeer(deer, 0.1)
      for (const foot of deer.feet) expect(Math.hypot(foot.x - deer.x, foot.d - deer.d)).toBeLessThan(1)
    }
    expect(deer.x).toBeGreaterThan(5)
  })

  it('草地から出ず、木を通り抜けない', () => {
    const model = settled()
    const { stag, space } = model
    const trees = [...model.trees.values()].map(({ u, d }) => ({ x: u * space.half(d), d }))
    let nearest = Infinity
    for (let i = 0; i < 30 * 300; i++) {
      stag.step(1 / 30, true, model.trees.values())
      const at = { x: stag.deer.x * 1.42, d: stag.distance }
      for (const tree of trees) nearest = Math.min(nearest, Math.hypot(tree.x - at.x, tree.d - at.d))
      if (i > 30 * 40) {
        expect(at.d).toBeGreaterThan(9)
        expect(at.d).toBeLessThan(16)
      }
    }
    expect(nearest).toBeGreaterThan(0.5)
  })

  it('逃げるときも、木を通り抜けない', () => {
    for (const [width, height] of [[1280, 800], [1920, 1040]] as const) {
      const model = openForest(new SampleProcesses(seeded(3)).next().processes!.map((p) => ({ ...p, cpu: 0 })), width, height)
      const { space } = model
      const trees = [...model.trees.values()].map(({ u, d }) => ({ x: u * space.half(d), d }))
      let through = 0
      for (let run = 0; run < 40; run++) {
        const stag = new Stag(space, seeded(run + 1))
        for (let i = 0; i < 30 * (15 + run); i++) stag.step(1 / 30, true, model.trees.values())
        let nearest = Infinity
        let left = 30 * 12
        while (stag.isHere && left--) {
          stag.step(1 / 30, false, model.trees.values())
          if (stag.deer.fade < 0.5) continue
          for (const tree of trees) nearest = Math.min(nearest, Math.hypot(tree.x - stag.deer.x * 1.42, tree.d - stag.distance))
        }
        expect(stag.isHere).toBe(false)
        if (nearest < 0.4) through++
      }
      expect(through).toBeLessThanOrEqual(1)
    }
  })

  it('隠れていた間のことは見せない。静かなら草地にいて、そうでなければいない', () => {
    const model = openForest(IDLE)
    for (let i = 0; i < 20; i++) model.receive(IDLE, true, false, PC)
    expect([model.stag.isHere, model.stag.doing, model.stag.deer.fade]).toEqual([true, 'graze', 1])
    expect(model.stag.distance).toBeLessThan(15)
    const busy = [process(1, 'a', { cpu: 1900 })]
    for (let i = 0; i < 60; i++) model.receive(busy, true, false, PC)
    expect(model.stag.isHere).toBe(false)
  })

  it('動きを減らす設定では、静かな間だけ立っていて、動かない', () => {
    const stag = new Stag(new ForestSpace(), seeded(1))
    stag.pose(false)
    expect(stag.isHere).toBe(false)
    stag.pose(true)
    const first = figureOf(stag.deer)
    stag.pose(true)
    expect(stag.isHere).toBe(true)
    expect(figureOf(stag.deer)).toEqual(first)
    expect(JSON.stringify(first)).not.toContain('null') // 数でないものがない
  })
})

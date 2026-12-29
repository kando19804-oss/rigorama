import { describe, expect, it } from 'vitest'
import { displayName, Layout } from '../src/renderer/src/layout'
import { SceneModel } from '../src/renderer/src/scene/model'
import type { Device } from '../src/shared/network'
import { emptySaved } from '../src/shared/saved'
import { gatewayDevice, scannedDevice } from './fixtures-scan'

const many = (from: number, count: number) =>
  Array.from({ length: count }, (_, i) => scannedDevice(from + i))
const byId = (devices: Device[]) => new Map(devices.map((d) => [d.id, d]))

describe('配置', () => {
  it('0台でも動き、ルーターがなければインターネットも描かない', () => {
    expect(new Layout(false).arrange([]).devices).toEqual([])
    const { devices } = new Layout(false).arrange([scannedDevice(5)])
    expect(devices).toHaveLength(1)
    expect(devices[0]!.parent).toBeNull()
  })

  it('階層と接続を推測し、確定とは扱わない', () => {
    const { devices } = new Layout(false).arrange([
      gatewayDevice,
      scannedDevice(2, { isSelf: true, kind: 'pc' }),
      scannedDevice(3, { kind: 'phone' }),
      scannedDevice(4, { randomMac: true }),
      scannedDevice(5)
    ])
    expect(devices.map((d) => [d.kind, d.layer, d.parent])).toEqual([
      ['internet', 'gateway', null],
      ['router', 'gateway', 'internet'],
      ['pc', 'wired', gatewayDevice.id],
      ['phone', 'wireless', gatewayDevice.id],
      ['unknown', 'wireless', gatewayDevice.id],
      ['unknown', 'wired', gatewayDevice.id]
    ])
    expect(devices.every((d) => !d.confirmed)).toBe(true)
  })

  it('ノートPCとゲーム機は、無線の階に置く', () => {
    const { devices } = new Layout(false).arrange([
      gatewayDevice,
      scannedDevice(2, { kind: 'laptop' }),
      scannedDevice(3, { kind: 'gameConsole' })
    ])
    expect(devices.slice(2).map((d) => [d.name, d.layer])).toEqual([
      ['ノートPC', 'wireless'],
      ['ゲーム機', 'wireless']
    ])
  })

  it('有線でつないだ自分のノートPCは、有線の階に置く', () => {
    const { devices } = new Layout(false).arrange([scannedDevice(2, { isSelf: true, kind: 'laptop' })])
    expect(devices[0]!.layer).toBe('wired')
  })

  it('このPCが無線なら、無線の階に置く', () => {
    const { devices } = new Layout(true).arrange([scannedDevice(2, { isSelf: true, kind: 'pc' })])
    expect(devices[0]!.layer).toBe('wireless')
  })

  it('アクセスポイントが1台のときだけ、無線の機器をそこにつなぐ', () => {
    const ap = scannedDevice(2, { kind: 'accessPoint' })
    const phone = scannedDevice(3, { kind: 'phone' })
    const layout = new Layout(false)
    const parentOfPhone = (...others: ReturnType<typeof scannedDevice>[]) =>
      byId(layout.arrange([gatewayDevice, ap, phone, ...others]).devices).get(phone.id)!.parent
    expect(parentOfPhone()).toBe(ap.id)
    expect(parentOfPhone(scannedDevice(4, { kind: 'accessPoint' }))).toBe(gatewayDevice.id)
  })

  it('途中経過が増えても、置いた機器は動かない', () => {
    const layout = new Layout(false)
    const before = byId(layout.arrange([gatewayDevice, ...many(2, 5)]).devices)
    const changed = scannedDevice(3, { kind: 'phone' })
    const rest = many(2, 20).map((d) => (d.id === changed.id ? changed : d))
    const after = byId(layout.arrange([gatewayDevice, ...rest]).devices)
    for (const [id, d] of before) {
      if (id === changed.id) expect(after.get(id)!.layer).toBe('wireless')
      else expect(after.get(id)!.position).toEqual(d.position)
    }
  })

  it('前のスキャンと違う順に種類が分かっても、前と同じ席に置く', () => {
    const unknown = [scannedDevice(2), scannedDevice(3)] as const
    const known = unknown.map((d) => ({ ...d, kind: 'laptop' as const }))
    const [a, b] = [known[0]!, known[1]!]
    const places = (layout: Layout) =>
      layout.arrange([gatewayDevice, a, b]).devices.slice(2).map((d) => d.position)

    const first = new Layout(false)
    first.arrange([gatewayDevice, ...unknown])
    first.arrange([gatewayDevice, a, unknown[1]])
    const before = places(first)
    expect(before[0]).not.toEqual(before[1])

    const second = new Layout(false, first.currentSeats())
    second.arrange([gatewayDevice, ...unknown])
    second.arrange([gatewayDevice, unknown[0], b])
    expect(places(second)).toEqual(before)
  })

  it('前の席に戻る機器がいても、今そこにいる機器は動かさない', () => {
    // いちばん小さい方眼の24席を、前のスキャンの機器ですべて覚えている
    const seats = Object.fromEntries(
      many(100, 24).map((d, seat) => [d.id, { layer: 'wireless' as const, seat }])
    )
    const layout = new Layout(false, seats)
    const returning = scannedDevice(100)
    const newcomer = scannedDevice(2, { kind: 'phone' })
    const positionOf = (devices: Device[]) => byId(devices).get(newcomer.id)!.position
    const before = positionOf(layout.arrange([returning, newcomer]).devices)
    const after = layout.arrange([{ ...returning, kind: 'laptop' }, newcomer]).devices
    expect(positionOf(after)).toEqual(before)
    expect(byId(after).get(returning.id)!.layer).toBe('wireless')
  })

  it.each([1, 24, 25, 50, 200])('%i台を、重ねず、床からはみ出さずに置く', (count) => {
    const { devices } = new Layout(false).arrange([gatewayDevice, ...many(2, count)])
    const placed = devices.filter((d) => d.layer === 'wired')
    expect(placed).toHaveLength(count)
    for (const [i, a] of placed.entries()) {
      expect(Math.abs(a.position.x) + a.size.width / 2).toBeLessThanOrEqual(4.2)
      expect(Math.abs(a.position.z) + a.size.depth / 2).toBeLessThanOrEqual(4.2)
      expect(Math.hypot(a.position.x, a.position.z)).toBeGreaterThan(0.1)
      for (const b of placed.slice(i + 1)) {
        const apart =
          Math.abs(a.position.x - b.position.x) >= (a.size.width + b.size.width) / 2 ||
          Math.abs(a.position.z - b.position.z) >= (a.size.depth + b.size.depth) / 2
        expect(apart).toBe(true)
      }
    }
  })
})

describe('呼び名', () => {
  it.each([
    [{ name: '居間', vendor: 'Example' }, '居間'],
    [{ vendor: 'Example Co.,Ltd' }, 'Example製の機器'],
    [{ vendor: 'Example Products Inc.', kind: 'appliance' as const }, 'Exampleの家電'],
    [{ kind: 'phone' as const }, 'スマホ'],
    [{}, '不明な機器'],
    [{ isGateway: true, vendor: 'Example' }, 'ルーター'],
    [{ isGateway: true, name: 'RT-A' }, 'RT-A']
  ])('%j → %s', (overrides, expected) => {
    expect(displayName(scannedDevice(9, overrides))).toBe(expected)
  })
})

describe('スキャン中の図', () => {
  const layout = new Layout(false)
  const model = SceneModel.forScan()
  const [a, b] = [scannedDevice(2), scannedDevice(3)]
  const node = (id: string) => model.get(id)!

  it('見つかった順に、少しずつずらして出す', () => {
    model.update(layout.arrange([gatewayDevice, a]), 1)
    model.update(layout.arrange([gatewayDevice, a, b]), 1.1)
    const times = model.nodes.map((n) => n.appearAt)
    expect(times).toEqual([...times].sort((x, y) => x - y))
    expect(new Set(times).size).toBe(4)
    expect(times[0]).toBeGreaterThan(1)
  })

  it('種類が分かったら、出現の時刻を変えずに無線の階へ動かす', () => {
    const { appearAt } = node(a.id)
    model.update(layout.arrange([gatewayDevice, { ...a, kind: 'phone' }, b]), 5)
    model.advance(5.45)
    expect(node(a.id).pose.level).toBeGreaterThan(1)
    expect(node(a.id).pose.level).toBeLessThan(2)
    model.advance(6)
    expect(node(a.id).pose.level).toBe(2)
    expect(node(a.id).appearAt).toBe(appearAt)
    expect(node(a.id).alias).toBe('スマホ 1')
  })

  it('スキャンが終わるまで輪を出し続ける', () => {
    expect(model.isBuilding(60)).toBe(true)
    expect(model.ringRadius(0, 58)).not.toBeNull()
    model.endScan(10)
    expect(model.isBuilding(60)).toBe(false)
    expect(model.ringRadius(0, 58)).toBeNull()
  })

  it('もう一度見せるときは、ずっと後で足した機器も、スキャンの機器に続けて出す', () => {
    const scanned = SceneModel.forScan()
    const layout = new Layout(false)
    scanned.update(layout.arrange([gatewayDevice, a]), 1)
    scanned.endScan(10)
    const before = scanned.nodes.map((n) => n.appearAt)
    const added = { ...emptySaved(), added: ['added:1', 'added:2'] }
    scanned.update(layout.arrange([gatewayDevice, a], added), 300)
    expect(scanned.isSettled(60)).toBe(false)

    scanned.rewind()
    const after = scanned.nodes.map((n) => n.appearAt)
    expect(after.slice(0, before.length)).toEqual(before)
    expect(after.at(-2)).toBe(10)
    expect(after.at(-1)).toBeGreaterThan(10)
    expect(scanned.isSettled(12)).toBe(true)
  })

  it('動きを減らす設定の時刻には、後から直した分も含めて演出が終わっている', () => {
    const scanned = SceneModel.forScan()
    const layout = new Layout(false)
    scanned.update(layout.arrange([gatewayDevice, a]), 1)
    scanned.endScan(10)
    expect(scanned.settledTime).toBe(99)
    scanned.update(layout.arrange([gatewayDevice, { ...a, kind: 'phone' }]), 300)
    scanned.advance(scanned.settledTime)
    expect(scanned.get(a.id)!.pose.level).toBe(2)
    const added = { ...emptySaved(), added: ['added:1'] }
    scanned.update(layout.arrange([gatewayDevice, a], added), 400)
    expect(scanned.get('added:1')!.appearAt).toBeLessThan(scanned.settledTime)
    expect(scanned.isSettled(scanned.settledTime)).toBe(true)
  })

  it('200台が一度に見つかっても、数秒で出し終える', () => {
    const crowd = SceneModel.forScan()
    const layout = new Layout(false)
    for (const [count, time] of [[80, 1], [140, 2], [200, 3]] as const) {
      crowd.update(layout.arrange(many(2, count)), time)
    }
    const times = crowd.nodes.map((n) => n.appearAt)
    expect(times).toEqual([...times].sort((a, b) => a - b))
    expect(times.at(-1)).toBeLessThan(8)
  })
})

import { describe, expect, it } from 'vitest'
import { DeviceDrag } from '../src/renderer/src/device-drag'
import { Layout } from '../src/renderer/src/layout'
import { Camera } from '../src/renderer/src/scene/camera'
import { floorHeight } from '../src/renderer/src/scene/geometry'
import type { SceneNode } from '../src/renderer/src/scene/model'
import type { SceneView } from '../src/renderer/src/scene/view'
import { HomeSession } from '../src/renderer/src/session'
import { emptySaved, parseSaved, type SavedNetwork } from '../src/shared/saved'
import type { ScannedDevice } from '../src/shared/scan-result'
import { gatewayDevice, scannedDevice } from './fixtures-scan'

const [pc, phone, other] = [
  scannedDevice(2, { kind: 'pc', isSelf: true }),
  scannedDevice(3, { kind: 'phone' }),
  scannedDevice(4)
]
const found = [gatewayDevice, pc, phone, other]
const target = {
  id: 't',
  interfaceName: 'LAN',
  subnet: '192.168.50.0/24',
  range: '192.168.50.0/24',
  narrowed: false,
  gateway: '192.168.50.1'
}

function openSession(saved: SavedNetwork = emptySaved(), devices: ScannedDevice[] = found) {
  const session = new HomeSession(target, saved, () => {}, () => 20)
  session.finish(devices)
  const device = (id: string) => session.model.get(id)?.device
  return { session, device }
}

describe('直した内容の反映', () => {
  it('名前、種類、階層、位置を置き換え、再スキャンしても残る', () => {
    const { session } = openSession()
    const position = { x: 1, z: 2 }
    session.edit(other.id, { name: '居間のレコーダー', kind: 'tv', layer: 'wireless', position })
    const again = openSession(session.savedData)
    expect(again.device(other.id)).toMatchObject({
      name: '居間のレコーダー',
      kind: 'tv',
      layer: 'wireless',
      position
    })
  })

  it('接続先を決めると確定になり、相手がいない間だけ推測に戻る', () => {
    const { session, device } = openSession()
    expect(device(other.id)).toMatchObject({ parent: gatewayDevice.id, confirmed: false })
    session.edit(other.id, { parent: pc.id })
    expect(device(other.id)).toMatchObject({ parent: pc.id, confirmed: true })

    const withoutPc = openSession(session.savedData, [gatewayDevice, phone, other])
    expect(withoutPc.device(other.id)).toMatchObject({ parent: gatewayDevice.id, confirmed: false })
    const back = openSession(withoutPc.session.savedData)
    expect(back.device(other.id)).toMatchObject({ parent: pc.id, confirmed: true })
  })

  it('接続が輪になる組み合わせは採らない', () => {
    const { session } = openSession()
    session.edit(pc.id, { parent: other.id })
    session.edit(other.id, { parent: pc.id })
    session.edit(phone.id, { parent: phone.id })
    for (const n of session.model.nodes) {
      const seen = new Set<SceneNode>()
      for (let cur: SceneNode | null = n; cur; cur = cur.upstream) {
        expect(seen.has(cur)).toBe(false)
        seen.add(cur)
      }
    }
  })

  it('ルーターと外の間に入れた機器を、直した順番にかかわらず確定できる', () => {
    const { session, device } = openSession()
    const id = session.add()
    session.edit(id, { parent: 'internet' })
    session.edit(gatewayDevice.id, { parent: id })
    expect(device(gatewayDevice.id)).toMatchObject({ parent: id, confirmed: true })
    expect(device(id)).toMatchObject({ parent: 'internet', confirmed: true })
    // 自分より下流につながると推測されていた機器は、推測のほうを変える
    session.edit(id, { parent: undefined })
    expect(device(gatewayDevice.id)).toMatchObject({ parent: id, confirmed: true })
    expect(device(id)).toMatchObject({ parent: 'internet', confirmed: false })
  })

  it('推測に戻せる', () => {
    const { session, device } = openSession()
    const before = device(other.id)
    session.edit(other.id, { name: '仮', layer: 'wireless' })
    expect(session.isEdited(other.id)).toBe(true)
    session.reset(other.id)
    expect(session.isEdited(other.id)).toBe(false)
    expect(device(other.id)).toMatchObject({ name: before!.name, layer: 'wired' })
  })
})

describe('覚えておく数', () => {
  const crowd = (from: number, count: number): ScannedDevice[] =>
    Array.from({ length: count }, (_, i) => scannedDevice(2, { id: `x${from + i}`, mac: null }))

  it('MACを変え続ける機器があっても、直した内容を保存できる', () => {
    let saved = emptySaved()
    for (let round = 0; round < 30; round++) {
      const { session } = openSession(saved, [gatewayDevice, pc, ...crowd(round * 250, 250)])
      if (!round) session.edit(pc.id, { name: '書斎' })
      session.markKnown(session.newDevices())
      saved = session.savedData
    }
    expect(() => parseSaved(saved)).not.toThrow()
    expect(saved.known).toHaveLength(1000)
    expect(Object.keys(saved.seats)).toHaveLength(1000)
    expect(saved.edits[pc.id]).toEqual({ name: '書斎' })
    expect(saved.known).toEqual(expect.arrayContaining([gatewayDevice.id, pc.id, 'x7499']))
  })

  it('しばらく見えなくても、直した機器の席と「知っている」の印は忘れない', () => {
    const { session } = openSession()
    session.edit(other.id, { name: '居間' })
    const seat = session.savedData.seats[other.id]
    const model = new HomeSession(target, session.savedData, () => {}, () => 1)
    for (let i = 0; i < 20; i++) model.progress(crowd(i * 250, 250))
    model.finish([gatewayDevice])
    for (let i = 0; i < 6; i++) {
      model.finish(crowd(i * 250, 250))
      model.markKnown(model.newDevices())
    }
    expect(model.savedData.known).toHaveLength(1000)
    expect(model.savedData.known).toContain(other.id)
    expect(seat).toBeDefined()
    expect(model.savedData.seats[other.id]).toEqual(seat)
  })
})

describe('自分のPC', () => {
  it('有線とWi-Fiを切り替えても、MACで覚えていた内容も含めて引き継ぐ', () => {
    const old = { ...emptySaved(), edits: { [pc.id]: { name: '書斎のPC' } }, known: [pc.id] }
    const wired = openSession(old, [gatewayDevice, { ...pc, id: 'self' }])
    expect(wired.device('self')).toMatchObject({ name: '書斎のPC', isNew: false })
    const onWifi = { ...pc, id: 'self', mac: '00:00:5E:00:53:99' }
    const wireless = openSession(wired.session.savedData, [gatewayDevice, onWifi])
    expect(wireless.device('self')).toMatchObject({ name: '書斎のPC' })
  })
})

describe('手で追加した機器', () => {
  it('ハブを足すと、有線の機器はそこを通ると推測する', () => {
    const { session, device } = openSession()
    const id = session.add()
    expect(device(id)).toMatchObject({ kind: 'switch', added: true, parent: gatewayDevice.id })
    expect(device(other.id)).toMatchObject({ parent: id, confirmed: false })
    expect(device(phone.id)!.parent).toBe(gatewayDevice.id)

    const again = openSession(session.savedData)
    expect(again.device(id)).toBeDefined()
    again.session.remove(id)
    expect(again.device(id)).toBeUndefined()
    expect(again.device(other.id)!.parent).toBe(gatewayDevice.id)
  })

  it('ONUを足すと、ルーターとインターネットの間に入る', () => {
    const { session, device } = openSession()
    const id = session.add()
    session.edit(id, { kind: 'onu' })
    expect(device(id)).toMatchObject({ layer: 'gateway', parent: 'internet' })
    expect(device(gatewayDevice.id)!.parent).toBe(id)
  })

  it('スキャンの途中では、見つかった機器のように出さない', () => {
    const saved = { ...emptySaved(), added: ['added:1'] }
    const session = new HomeSession(target, saved, () => {}, () => 1)
    session.progress([gatewayDevice])
    expect(session.model.get('added:1')).toBeNull()
    session.finish(found)
    expect(session.model.get('added:1')).not.toBeNull()
  })
})

describe('新しい機器', () => {
  it('このPC以外は、「知っている」にするまで新しい機器とする', () => {
    const { session } = openSession()
    expect(session.newDevices()).toEqual([gatewayDevice.id, phone.id, other.id])
    session.markKnown([phone.id])
    session.edit(other.id, { name: 'テレビ' }) // 名前を付けたなら、知っている機器
    session.edit(gatewayDevice.id, { position: { x: 1, z: 1 } }) // 動かしただけでは変えない
    expect(session.newDevices()).toEqual([gatewayDevice.id])

    const guest = scannedDevice(9)
    const again = openSession(session.savedData, [...found, guest])
    expect(again.session.newDevices()).toEqual([gatewayDevice.id, guest.id])
  })
})

describe('席の記憶', () => {
  it('見つかる順番が変わっても、同じ場所に出る', () => {
    const { session, device } = openSession()
    const again = openSession(session.savedData, [other, phone, pc, gatewayDevice])
    for (const { id } of found) {
      expect(again.device(id)!.position).toEqual(device(id)!.position)
    }
  })

  it('今いない機器の席には、なるべくほかの機器を置かない', () => {
    const { session, device } = openSession()
    const place = device(other.id)!.position
    const guest = scannedDevice(9)
    const without = openSession(session.savedData, [gatewayDevice, pc, guest])
    expect(without.device(guest.id)!.position).not.toEqual(place)
    expect(openSession(without.session.savedData).device(other.id)!.position).toEqual(place)
  })

  it('動かした機器の近くには、新しい機器を置かない', () => {
    const position = { x: 3.3, z: -3.3 }
    const saved = { ...emptySaved(), edits: { [other.id]: { position } } }
    const crowd = Array.from({ length: 20 }, (_, i) => scannedDevice(20 + i))
    const { devices } = new Layout(false).arrange([gatewayDevice, other, ...crowd], saved)
    for (const d of devices.filter((n) => n.layer === 'wired' && n.id !== other.id)) {
      expect(Math.hypot(d.position.x - 3.3, d.position.z + 3.3)).toBeGreaterThan(0.9)
    }
  })
})

describe('図の位置', () => {
  it.each([
    [1280, 800, 208, 0],
    [900, 700, 208, 0],
    [880, 700, 0, 54],
    [480, 560, 0, 54]
  ])('%d×%dの窓で、左に%d、下に%d空けても、階の床がはみ出さない', (width, height, left, foot) => {
    const camera = new Camera()
    camera.resize(width, height)
    camera.setInsets(left, foot)
    for (const yaw of [0, 0.5, 0.785, 2]) {
      camera.yaw = yaw
      camera.update(1)
      for (const [x, z] of [[-4.2, -4.2], [4.2, -4.2], [4.2, 4.2], [-4.2, 4.2]] as const) {
        const [sx, sy] = camera.project([x, floorHeight(2, camera.gap), z])
        expect(sx).toBeGreaterThan(left)
        expect(sx).toBeLessThan(width)
        expect(sy).toBeLessThan(height - foot)
      }
    }
  })

  it('空けた分を戻すと、図も元の位置に戻る', () => {
    const camera = new Camera()
    camera.resize(1280, 800)
    camera.update(1)
    const before = camera.project([1, 2, 3])
    camera.setInsets(208, 0)
    camera.update(1)
    expect(camera.project([1, 2, 3])[0]).toBeGreaterThan(before[0])
    camera.setInsets(0, 0)
    camera.update(1)
    expect(camera.project([1, 2, 3])).toEqual(before)
  })
})

describe('ドラッグ', () => {
  const camera = new Camera()
  camera.resize(1280, 800)
  camera.yaw = 0.3
  camera.update(1)
  const screen = (x: number, z: number, level: number) =>
    camera.project([x, floorHeight(level, camera.gap), z])

  it('画面の位置から、床の上の位置を逆算できる', () => {
    for (const [x, z, level] of [[0, 0, 1], [3, -2, 2], [-4, 1.5, 0]] as const) {
      const [sx, sy] = screen(x, z, level)
      const point = camera.unproject(sx, sy, floorHeight(level, camera.gap))
      expect(point.x).toBeCloseTo(x)
      expect(point.z).toBeCloseTo(z)
    }
  })

  /** 描画なしで、つかむ、動かす、離すを試す。 */
  function grab(id: string, over: string | null = null) {
    const { session } = openSession()
    const node = session.model.get(id)!
    let accept = true
    const view = {
      camera,
      dropTargetId: null,
      nodeAt: (_x: number, _y: number, test?: (n: SceneNode) => boolean) => {
        if (!test) return node
        const overNode = session.model.get(over)
        accept = overNode !== null && test(overNode)
        return accept ? overNode : null
      },
      place: (n: SceneNode, pose: SceneNode['pose']) => session.model.place(n, pose)
    }
    const [x, y] = screen(node.pose.x, node.pose.z, node.pose.level)
    const drag = DeviceDrag.start(view as unknown as SceneView, x, y)
    return { drag, node, accepted: () => accept }
  }

  it('同じ階の中で動かせる', () => {
    const { drag } = grab(other.id)
    const [x, y] = screen(1, -1, 1)
    drag!.move(x, y)
    const edit = drag!.drop()!
    expect(edit.layer).toBe('wired')
    expect(edit.position!.x).toBeCloseTo(1)
    expect(edit.position!.z).toBeCloseTo(-1)
  })

  it('床の外まで引っぱると、その先の階へ移る', () => {
    const { drag, node } = grab(other.id)
    // 無線の階の手前の端。有線の床の外になる
    const nearest = [[4, 4], [-4, 4], [4, -4], [-4, -4]]
      .map(([x, z]) => screen(x!, z!, 2))
      .sort((a, b) => b[1] - a[1])[0]!
    drag!.move(nearest[0], nearest[1] - 5)
    expect(drag!.drop()!.layer).toBe('wireless')
    expect(node.pose.level).toBe(2)
  })

  it('どの床からも外れたら、端で止まる', () => {
    const { drag, node } = grab(other.id)
    drag!.move(-5000, 9000)
    drag!.drop()
    expect(Math.abs(node.pose.x)).toBeLessThanOrEqual(4.2)
    expect(Math.abs(node.pose.z)).toBeLessThanOrEqual(4.2)
  })

  it('別の機器に重ねると接続になり、下流の機器には重ねてもつながらない', () => {
    const { drag } = grab(other.id, pc.id)
    drag!.move(10, 10)
    expect(drag!.drop()).toEqual({ parent: pc.id })

    const upstream = grab(gatewayDevice.id, pc.id) // pcはルーターの下流
    upstream.drag!.move(10, 10)
    expect(upstream.accepted()).toBe(false)
    expect(upstream.drag!.drop()).not.toHaveProperty('parent')
  })

  it('取り消すと元の場所に戻り、インターネットはつかめない', () => {
    const { drag, node } = grab(other.id)
    const before = node.pose
    drag!.move(700, 300)
    drag!.cancel()
    expect(node.pose).toEqual(before)
    expect(grab('internet').drag).toBeNull()
  })
})

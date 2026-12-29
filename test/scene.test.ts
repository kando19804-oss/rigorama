import { describe, expect, it } from 'vitest'
import { cableRoute, easeOut, easeOutBack, partialPath } from '../src/renderer/src/scene/geometry'
import { pathToTop, SceneModel } from '../src/renderer/src/scene/model'
import { parseNetwork } from '../src/shared/network'
import { deviceJson, networkJson } from './fixtures'

describe('イージング', () => {
  it.each([easeOut, easeOutBack])('範囲の外は0と1に収まる', (ease) => {
    expect(ease(-1)).toBe(0)
    expect(ease(2)).toBe(1)
  })
})

describe('cableRoute', () => {
  it('違う階へは、親の真下に降りてから直角に曲がる', () => {
    const child = { level: 2, x: 3, z: 1 }
    const parent = { level: 1, x: 0, z: 0 }
    expect(cableRoute(child, parent, 3)).toEqual([
      [0, 0, 0],
      [0, -2.97, 0],
      [0, -2.97, 1],
      [3, -2.97, 1]
    ])
  })
})

describe('partialPath', () => {
  const path: [number, number, number][] = [
    [0, 0, 0],
    [2, 0, 0],
    [2, 0, 2]
  ]

  it('道のりの割合で切る', () => {
    expect(partialPath(path, 0.75)).toEqual([
      [0, 0, 0],
      [2, 0, 0],
      [2, 0, 1]
    ])
  })

  it('最後まで進むと全体になる', () => {
    expect(partialPath(path, 1)).toEqual(path)
  })
})

describe('見本の図', () => {
  const model = SceneModel.forSample(
    parseNetwork(
      networkJson(
        deviceJson({ id: 'net', name: '回線', kind: 'internet', ip: '' }),
        deviceJson({ id: 'rt', parent: 'net', foundAt: 1.4 }),
        deviceJson({ id: 'me', kind: 'pc', layer: 'wired', parent: 'rt', isSelf: true }),
        deviceJson({ id: 'p1', name: '佐藤のスマホ', kind: 'phone', layer: 'wireless', parent: 'rt' }),
        deviceJson({
          id: 'p2',
          name: '鈴木のスマホ',
          kind: 'phone',
          layer: 'wireless',
          parent: 'rt',
          position: { x: 3, z: 0 }
        })
      )
    )
  )
  const node = (id: string) => model.get(id)!

  it('隠すときの呼び名に、本当の名前を使わない', () => {
    expect(model.nodes.map((n) => n.alias)).toEqual([
      'インターネット',
      'ルーター 1',
      'パソコン 1',
      'スマホ 1',
      'スマホ 2'
    ])
  })

  it('見つかった時刻があれば使い、なければ中心からの距離で決める', () => {
    expect(node('rt').appearAt).toBe(1.4)
    expect(node('p1').appearAt).toBeCloseTo(3.9)
    expect(node('p2').appearAt).toBeCloseTo(4.9)
  })

  it('自分のPCは、動画でも初めから出ている', () => {
    expect(node('me').appearAt).toBeLessThan(0)
    expect(model.forVideo().get('me')!.appearAt).toBeLessThan(0)
  })

  it('最上流まで経路をたどる', () => {
    expect(pathToTop(node('p2')).map((n) => n.device.id)).toEqual(['p2', 'rt', 'net'])
  })
})

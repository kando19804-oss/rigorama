import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { parseNetwork } from '../src/shared/network'
import { deviceJson, networkJson } from './fixtures'

describe('parseNetwork', () => {
  it('同梱のサンプルを読める', () => {
    const file = new URL('../data/sample-network.json', import.meta.url)
    const network = parseNetwork(JSON.parse(readFileSync(file, 'utf8')))
    expect(network.sample).toBe(true)
    expect(network.devices).toHaveLength(22)
  })

  it('機器が0台でも読める', () => {
    expect(parseNetwork(networkJson()).devices).toEqual([])
  })

  it('知らない項目は受け渡さない', () => {
    const { devices } = parseNetwork(networkJson(deviceJson({ extra: 'x' })))
    expect(devices[0]).not.toHaveProperty('extra')
  })

  it.each([
    ['配列でないdevices', { sample: true, devices: {} }, /devices/],
    ['知らない種類', networkJson(deviceJson({ kind: 'spy' })), /kind/],
    ['知らない階層', networkJson(deviceJson({ layer: 'roof' })), /layer/],
    ['長すぎる名前', networkJson(deviceJson({ name: 'あ'.repeat(201) })), /name/],
    ['数値でない座標', networkJson(deviceJson({ position: { x: '0', z: 0 } })), /position\.x/],
    ['大きさ0', networkJson(deviceJson({ size: { width: 0, height: 1, depth: 1 } })), /width/],
    ['空のid', networkJson(deviceJson({ id: '' })), /id/],
    ['重複したid', networkJson(deviceJson(), deviceJson()), /重複/],
    ['存在しない接続先', networkJson(deviceJson({ parent: 'z' })), /接続先 z がない/],
    ['自分への接続', networkJson(deviceJson({ parent: 'a' })), /循環/],
    [
      '循環した接続',
      networkJson(deviceJson({ id: 'a', parent: 'b' }), deviceJson({ id: 'b', parent: 'a' })),
      /循環/
    ]
  ])('%sは断る', (_name, input, message) => {
    expect(() => parseNetwork(input)).toThrow(message)
  })
})

import { mkdtemp, open, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { JsonFile } from '../../src/main/json-file'
import { SavedStore } from '../../src/main/saved-store'
import { emptySaved, networkKey, parseSaved, renameDevice, type SavedNetwork } from '../../src/shared/saved'

const saved: SavedNetwork = {
  edits: { A: { name: '書斎', kind: 'pc', layer: 'wired', parent: 'B', position: { x: 1, z: -2 } } },
  added: ['added:1'],
  known: ['A'],
  seats: { A: { layer: 'wired', seat: 3 } }
}

describe('保存する内容の検査', () => {
  it('正しい内容はそのまま、知らない項目は落とす', () => {
    expect(parseSaved(saved)).toEqual(saved)
    expect(parseSaved({ ...saved, extra: 1 })).toEqual(saved)
  })

  it.each([
    ['知らない種類', { ...saved, edits: { A: { kind: 'spy' } } }],
    ['数値でない位置', { ...saved, edits: { A: { position: { x: null, z: 0 } } } }],
    ['長すぎる名前', { ...saved, edits: { A: { name: 'あ'.repeat(201) } } }],
    ['小数の席', { ...saved, seats: { A: { layer: 'wired', seat: 0.5 } } }],
    ['文字でないid', { ...saved, known: [1] }],
    ['項目の不足', { edits: {} }],
    ['null', null]
  ])('%sは断る', (_name, input) => {
    expect(() => parseSaved(input)).toThrow('データが不正')
  })

  it('有線と無線を切り替えても、同じ家は同じ鍵になる', () => {
    const home = { subnet: '192.168.50.0/24', gateway: '192.168.50.1' }
    expect(networkKey({ ...home })).toBe(networkKey(home))
    expect(networkKey({ ...home, gateway: null })).not.toBe(networkKey(home))
  })
})

describe('idの付け替え', () => {
  it('直した内容、接続先、印、席を引き継ぐ', () => {
    const before: SavedNetwork = {
      edits: { A: { name: '書斎' }, C: { parent: 'A' } },
      added: ['added:1'],
      known: ['A', 'C'],
      seats: { A: { layer: 'wired', seat: 3 } }
    }
    expect(renameDevice(before, 'A', 'self')).toEqual({
      edits: { self: { name: '書斎' }, C: { parent: 'self' } },
      added: ['added:1'],
      known: ['self', 'C'],
      seats: { self: { layer: 'wired', seat: 3 } }
    })
    expect(renameDevice(before, 'X', 'self')).toEqual(before)
  })

  it('新しいidで直した項目は上書きしない', () => {
    const before = { ...emptySaved(), edits: { A: { name: '古い', kind: 'pc' }, self: { name: '新しい' } } }
    expect(renameDevice(before as SavedNetwork, 'A', 'self').edits).toEqual({
      self: { name: '新しい', kind: 'pc' }
    })
  })
})

describe('保存', () => {
  let dir: string
  let file: string
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'rigorama-test-'))
    file = join(dir, 'networks.json')
  })
  afterEach(() => rm(dir, { recursive: true }))

  it('開き直しても、ネットワークごとに残っている', async () => {
    const store = new SavedStore(file)
    expect(await store.load('家')).toEqual(emptySaved())
    await store.save('家', saved)
    await store.save('実家', { ...saved, added: [] })
    const reopened = new SavedStore(file)
    expect(await reopened.load('家')).toEqual(saved)
    expect((await reopened.load('実家')).added).toEqual([])
  })

  it('待たずに何度書いても、呼んだ順に、呼んだ時点の内容を書く', async () => {
    const json = new JsonFile(file, (data) => data)
    const value = { n: 0 }
    const writes = Array.from({ length: 30 }, () => {
      value.n++
      return json.write(value)
    })
    value.n = -1
    await json.idle()
    expect(JSON.parse(await readFile(file, 'utf8'))).toEqual({ n: 30 })
    await Promise.all(writes)
    expect(await readdir(dir)).toEqual(['networks.json'])
  })

  it('ほかのソフトがファイルを開いていても、閉じるのを待って書く', async () => {
    const json = new JsonFile(file, (data) => data)
    await json.write({ n: 1 })
    const reader = await open(file)
    const writing = json.write({ n: 2 })
    await new Promise((resolve) => setTimeout(resolve, 80))
    await reader.close()
    await writing
    expect(await json.read()).toEqual({ n: 2 })
  })

  it('続けて保存しても、最後の内容が残る', async () => {
    const store = new SavedStore(file)
    for (let i = 0; i < 20; i++) void store.save('家', { ...saved, known: [String(i)] })
    await store.load('家')
    await store.save('家', { ...saved, known: ['最後'] })
    await store.idle()
    expect((await new SavedStore(file).load('家')).known).toEqual(['最後'])
    expect(await readdir(dir)).toEqual(['networks.json'])
  })

  it('不正な内容は書き込まない', async () => {
    const store = new SavedStore(file)
    await store.save('家', saved)
    await expect(store.save('家', { edits: 1 })).rejects.toThrow('データが不正')
    expect(await new SavedStore(file).load('家')).toEqual(saved)
  })

  it('壊れたファイルは、上書きせずに別の名前で残す', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    await writeFile(file, '{途中で切れた')
    const store = new SavedStore(file)
    expect(await store.load('家')).toEqual(emptySaved())
    await store.save('家', saved)
    const backup = (await readdir(dir)).find((f) => f.includes('.broken-'))
    expect(await readFile(join(dir, backup!), 'utf8')).toBe('{途中で切れた')
    vi.restoreAllMocks()
  })
})

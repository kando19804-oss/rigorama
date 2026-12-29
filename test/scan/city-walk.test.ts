import { describe, expect, it } from 'vitest'
import { usedSize, walk, type Inspected, type WalkIo } from '../../src/main/city/walk'
import { CityTally } from '../../src/shared/city-tally'

const MB = 2 ** 20
const CLUSTER = 4096
const HOME = 1n

type Fake =
  | { files: Record<string, Fake>; refused?: boolean; asLink?: boolean; volume?: bigint }
  | (Partial<Inspected> & { size: number; asLink?: boolean; gone?: boolean; closed?: number })
  | 'link'

const isFolder = (f: Fake): f is Extract<Fake, { files: unknown }> => typeof f === 'object' && 'files' in f
const refusal = (code: string): Error => Object.assign(new Error(code), { code })

/** 架空のドライブ。読んだ場所も記録する。 */
function fakeDrive(root: Fake): { io: WalkIo; listed: string[] } {
  const listed: string[] = []
  let nextId = 100n
  const find = (path: string): Fake => {
    let at = root
    for (const name of path.split('\\').slice(1).filter(Boolean)) {
      const next = isFolder(at) ? at.files[name] : undefined
      if (next === undefined) throw refusal('ENOENT')
      at = next
    }
    return at
  }
  const io: WalkIo = {
    async list(path) {
      const f = find(path)
      if (!isFolder(f)) throw refusal(f === 'link' ? 'ELOOP' : 'ENOTDIR')
      if (f.refused) throw refusal('EPERM')
      listed.push(path)
      return Object.entries(f.files).map(([name, child]) => ({
        name,
        kind: child === 'link' || child.asLink ? 'link' : isFolder(child) ? 'folder' : 'file'
      }))
    },
    async inspect(path) {
      const f = find(path)
      const none = { id: 0n, links: 1, size: 0, allocated: 0, newest: 0 }
      if (f === 'link') return { ...none, kind: 'link' }
      if (isFolder(f)) return { ...none, kind: 'folder' }
      if (f.gone) throw refusal('ENOENT')
      if (f.closed !== undefined) throw refusal('EPERM')
      return { kind: 'file', id: nextId++, links: 1, allocated: f.size, newest: 0, ...f }
    },
    async volumeOf(path) {
      const f = find(path)
      return isFolder(f) ? (f.volume ?? HOME) : HOME
    },
    listedSize(path) {
      const f = find(path)
      return typeof f === 'object' && !isFolder(f) ? (f.closed ?? null) : null
    }
  }
  return { io, listed }
}

async function count(files: Record<string, Fake>, used = 1000 * MB) {
  const tally = new CityTally(used)
  const { io, listed } = fakeDrive({ files })
  await walk('X:\\', CLUSTER, tally, io)
  return { ...tally.read(), listed }
}

describe('ファイルの大きさ', () => {
  it('ディスクの上で使っている量を数える', () => {
    expect(usedSize(10_000, 12_288, CLUSTER)).toBe(12_288)
    expect(usedSize(10_000, 4096, CLUSTER)).toBe(4096) // 圧縮されている
    expect(usedSize(10_000, 0, CLUSTER)).toBe(0) // オンライン専用
  })

  it('でたらめに大きい値は、大きさから分かる量に抑える', () => {
    expect(usedSize(288, 11_604_454_968_571_809 * 512, CLUSTER)).toBe(4096)
    expect(usedSize(0, 2 ** 60, CLUSTER)).toBe(0)
  })
})

describe('ドライブの走査', () => {
  it('最上位を街区、その1つ下をビルにし、ドライブ直下のファイルは1つずつビルにする', async () => {
    const { size, files, blocks, buildings } = await count({
      Work: { files: { a: { files: { '1.bin': { size: 40 * MB }, deep: { files: { x: { size: 10 * MB } } } } } } },
      'page.sys': { size: 20 * MB }
    })
    expect([size, files]).toEqual([70 * MB, 3])
    expect(blocks.map((b) => [b.name, b.root, b.folders])).toEqual([
      ['Work', false, 1],
      ['ドライブ直下', true, 0]
    ])
    expect(buildings.map((b) => [b.kind, b.name, b.size, b.files])).toEqual([
      ['folder', 'a', 50 * MB, 2],
      ['file', 'page.sys', 20 * MB, 1]
    ])
    expect(buildings[0]!.largest).toEqual([
      { name: '1.bin', size: 40 * MB },
      { name: 'deep', size: 10 * MB }
    ])
  })

  it('許可のないフォルダーがあっても続け、読めなかった印を付ける', async () => {
    const { size, blocks, buildings } = await count({
      Closed: { files: {}, refused: true },
      Open: { files: { inside: { files: {}, refused: true }, b: { files: { f: { size: 5 * MB } } } } }
    })
    expect(size).toBe(5 * MB)
    expect(blocks.map((b) => [b.name, b.locked])).toEqual([['Closed', true], ['Open', false]])
    expect(buildings.map((b) => [b.kind, b.name])).toEqual([['locked', 'inside'], ['folder', 'b']])
  })

  it('途中で消えたファイルは数えず、ほかは数える', async () => {
    const { size, files } = await count({
      A: { files: { gone: { size: 9 * MB, gone: true }, here: { size: 3 * MB } } }
    })
    expect([size, files]).toEqual([3 * MB, 1])
  })

  it('リンクはたどらない。リンクに見えるOneDriveのフォルダーとファイルは数える', async () => {
    const { size, listed } = await count({
      Users: {
        files: {
          loop: 'link',
          OneDrive: { asLink: true, files: { f: { size: 7 * MB }, online: { size: 90 * MB, allocated: 0, asLink: true } } }
        }
      }
    })
    expect(size).toBe(7 * MB)
    expect(listed).toEqual(['X:\\', 'X:\\Users', 'X:\\Users\\OneDrive'])
  })

  it('別のドライブにつながるフォルダーには入らない', async () => {
    const { size, listed } = await count({
      Mount: { asLink: true, volume: 2n, files: { f: { size: 50 * MB } } },
      A: { files: { f: { size: MB } } }
    })
    expect(size).toBe(MB)
    expect(listed).not.toContain('X:\\Mount')
  })

  it('ハードリンクは1回だけ数える。番号が近い別のファイルとは取り違えない', async () => {
    const id = 2n ** 60n
    const { size, files } = await count({
      A: { files: { one: { size: 4 * MB, id, links: 2 }, next: { size: 2 * MB, id: id + 1n, links: 2 } } },
      B: { files: { same: { size: 4 * MB, id, links: 2 } } }
    })
    expect(Number(id)).toBe(Number(id + 1n)) // ふつうの数値では、見分けられない
    expect([size, files]).toEqual([6 * MB, 2])
  })

  it('開けないファイルは、一覧に載っている大きさで数える', async () => {
    const { buildings } = await count({ 'hiberfil.sys': { size: 0, closed: 25 * MB + 1 } })
    expect(buildings.map((b) => [b.name, b.size])).toEqual([['hiberfil.sys', 25 * MB + CLUSTER]])
  })

  it('表示を偽装できる文字は、名前から取り除く', async () => {
    const { blocks, buildings } = await count({ 'a\u202eexe.b': { files: { '\u200b': { files: { f: { size: 5 * MB } } } } } })
    expect(blocks[0]!.name).toBe('a exe.b')
    expect(buildings[0]!.name).toBe('(表示できない名前)')
  })

  it('空のドライブでも終わり、いちばん上が読めなければ失敗する', async () => {
    expect(await count({})).toMatchObject({ size: 0, blocks: [], buildings: [] })
    const { io } = fakeDrive({ files: {}, refused: true })
    await expect(walk('X:\\', CLUSTER, new CityTally(1), io)).rejects.toThrow('EPERM')
  })

  it('街区の数と広さが決まるまで、街を出さない。決まった後は変わらない', async () => {
    const tally = new CityTally(1000 * MB)
    const { io } = fakeDrive({
      files: { A: { files: { a: { files: {} } } }, B: { files: { f: { size: MB } } }, 'x.sys': { size: MB } }
    })
    const seen: string[] = []
    const watched: WalkIo = {
      ...io,
      async inspect(path) {
        seen.push(JSON.stringify(tally.read().blocks))
        return io.inspect(path)
      },
      async list(path) {
        if (path !== 'X:\\') expect(tally.read().blocks.length === 0 || path === 'X:\\A\\a').toBe(true)
        return io.list(path)
      }
    }
    await walk('X:\\', CLUSTER, tally, watched)
    const final = JSON.stringify(tally.read().blocks)
    for (const blocks of seen) expect(['[]', final]).toContain(blocks)
  })
})

import { describe, expect, it, vi } from 'vitest'
import { usedSize, walk, type Inspected, type WalkIo } from '../../src/main/city/walk'
import { CityTally } from '../../src/shared/city-tally'

// Windowsのドライブを走査する試験なので、ほかのOSで動かしても、場所はWindowsの書き方でつなぐ
vi.mock('node:path', async (load) => (await load<typeof import('node:path')>()).win32)

const MB = 2 ** 20
const CLUSTER = 4096

type Fake =
  | { files: Record<string, Fake>; error?: string; asLink?: boolean; volume?: bigint; realPath?: string }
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
      if (f.error) throw refusal(f.error)
      listed.push(path)
      return Object.entries(f.files).map(([name, child]) => ({
        name,
        kind: child === 'link' || child.asLink ? 'link' : isFolder(child) ? 'folder' : 'file'
      }))
    },
    async inspect(path) {
      const f = find(path)
      const none = { volume: 1n, id: 0n, links: 1, size: 0, allocated: 0, newest: 0 }
      if (f === 'link') return { ...none, kind: 'link' }
      if (isFolder(f)) return { ...none, kind: 'folder', volume: f.volume ?? 1n }
      if (f.gone) throw refusal('ENOENT')
      if (f.closed !== undefined) throw refusal('EPERM')
      return { kind: 'file', volume: 1n, id: nextId++, links: 1, allocated: f.size, newest: 0, ...f }
    },
    async realPath(path) {
      const f = find(path)
      return (isFolder(f) && f.realPath) || path.toUpperCase()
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

  it.each(['EPERM', 'EACCES', 'EIO'])('読めないフォルダー(%s)があっても続け、読めなかった印を付ける', async (error) => {
    const { size, blocks, buildings } = await count({
      Closed: { files: {}, error },
      Open: { files: { inside: { files: {}, error }, b: { files: { f: { size: 5 * MB } } } } }
    })
    expect(size).toBe(5 * MB)
    expect(blocks.map((b) => [b.name, b.locked])).toEqual([['Closed', true], ['Open', false]])
    expect(buildings.map((b) => [b.block, b.kind, b.name])).toEqual([
      [0, 'locked', 'Closed'],
      [1, 'locked', 'inside'],
      [1, 'folder', 'b']
    ])
  })

  it('途中でドライブごと抜かれたら、残りのフォルダーに読めない印を付けない', async () => {
    const drive = { files: { A: { files: { a: { files: {}, error: 'UNKNOWN' } } } } }
    const { io } = fakeDrive(drive)
    let pulled = false
    const watched: WalkIo = {
      ...io,
      list: (path) => {
        pulled = path !== 'X:\\'
        return io.list(path)
      },
      inspect: (path) => (pulled ? Promise.reject(refusal('UNKNOWN')) : io.inspect(path))
    }
    const tally = new CityTally(1000 * MB)
    await walk('X:\\', CLUSTER, tally, watched)
    expect(tally.read().buildings).toEqual([])
  })

  it('一覧にする前に消えたフォルダーは、読めない印を付けない', async () => {
    const { blocks, buildings } = await count({ A: { files: {}, error: 'ENOENT' } })
    expect(blocks.map((b) => b.locked)).toEqual([false])
    expect(buildings).toEqual([])
  })

  it('場所と拡張子から、ビルの種類を決める', async () => {
    const { buildings } = await count({
      'Program Files (x86)': {
        files: {
          Steam: { files: { steamapps: { files: { 'a.bin': { size: 90 * MB }, 'b.mp4': { size: 5 * MB } } }, 'steam.exe': { size: 4 * MB } } },
          Launcher: { files: { 'Launcher.exe': { size: 2 * MB }, app: { files: { 'UnityPlayer.dll': { size: MB }, Play_Data: { files: { level0: { size: 60 * MB } } } } } } },
          Editor: { files: { 'editor.exe': { size: 3 * MB }, 'help.pdf': { size: 2 * MB } } }
        }
      },
      Windows: { files: { Media: { files: { 'ring.wav': { size: 2 * MB } } } } },
      Users: { files: { me: { files: { 'a.mkv': { size: 30 * MB }, 'b.jpg': { size: 10 * MB } } } } },
      [`${'長い名前'.repeat(40)}.mkv`]: { size: 5 * MB }
    })
    const genres = Object.fromEntries(buildings.map((b) => [b.name, b.genre?.name ?? null]))
    expect(buildings.find((b) => b.kind === 'file')?.genre?.name).toBe('video') // 名前は切り詰めて出すが、拡張子は元の名前で見る
    expect(genres).toMatchObject({ Steam: 'game', Launcher: 'game', Editor: 'tool', Media: null, me: 'video' })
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

  it('ドライブをつないだフォルダーには入らない。別のドライブでも、同じドライブでも', async () => {
    const { size, listed } = await count({
      Other: { asLink: true, volume: 2n, files: { f: { size: 50 * MB } } },
      Same: { asLink: true, realPath: 'X:\\', files: { f: { size: 50 * MB } } },
      A: { files: { f: { size: MB } } }
    })
    expect(size).toBe(MB)
    expect(listed).toEqual(['X:\\', 'X:\\A'])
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
    const { io } = fakeDrive({ files: {}, error: 'EPERM' })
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
        return io.list(path)
      }
    }
    await walk('X:\\', CLUSTER, tally, watched)
    const final = JSON.stringify(tally.read().blocks)
    for (const blocks of seen) expect(['[]', final]).toContain(blocks)
  })

  it('最上位のフォルダーや直下のファイルが多くても、ファイルを調べ始める前に街区を決める', async () => {
    const many = (n: number, make: (i: number) => Fake): Record<string, Fake> =>
      Object.fromEntries(Array.from({ length: n }, (_, i) => [`n${i}`, make(i)]))
    const { io } = fakeDrive({
      files: {
        ...many(100, () => ({ files: many(30, () => ({ size: MB })) })),
        ...Object.fromEntries(Array.from({ length: 500 }, (_, i) => [`root${i}`, { size: MB }]))
      }
    })
    const tally = new CityTally(10_000 * MB)
    let early = 0
    const watched: WalkIo = {
      ...io,
      async inspect(path) {
        if (path !== 'X:\\' && !tally.read().blocks.length) early++
        await new Promise((resolve) => setImmediate(resolve))
        return io.inspect(path)
      }
    }
    await walk('X:\\', CLUSTER, tally, watched)
    expect(early).toBe(0)
    expect(tally.read()).toMatchObject({ files: 3500, size: 3500 * MB })
  })
})

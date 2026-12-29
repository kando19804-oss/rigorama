import { describe, expect, it } from 'vitest'
import { NO_GENRES } from '../src/shared/city-genre'
import { CityTally, type Folder } from '../src/shared/city-tally'

const USED = 1_000_000
const put = (tally: CityTally, to: Folder, size: number): void =>
  tally.addFiles(to, { size, count: 1, newest: size, named: [], genres: NO_GENRES })

function town(used = USED): { tally: CityTally; block: Folder; add: (name: string, size: number, to?: Folder) => Folder } {
  const tally = new CityTally(used)
  const block = tally.addBlock('A')
  tally.open()
  const add = (name: string, size: number, to = block): Folder => {
    const folder = tally.addFolder(to, name)
    if (size) put(tally, folder, size)
    return folder
  }
  return { tally, block, add }
}
const list = (tally: CityTally) => tally.read().buildings.map((b) => [b.kind, b.name, b.size])

describe('ビルにする条件', () => {
  it('使用量の1万分の1を超えたらビルにし、それまでは「その他」にまとめる', () => {
    const { tally, add } = town()
    const small = add('small', 100)
    add('big', 101)
    expect(list(tally)).toEqual([['folder', 'big', 101], ['rest', 'その他', 100]])
    put(tally, small, 1)
    expect(list(tally)).toEqual([['folder', 'small', 101], ['folder', 'big', 101], ['rest', 'その他', 0]])
  })

  it('フォルダーにまとめずに置かれたファイルも、大きければ1棟にする', () => {
    const { tally, block } = town()
    put(tally, block, 5000)
    expect(list(tally)).toEqual([['files', 'A', 5000]])
  })

  it('300棟を超えたら、使用量の300分の1を超えたものだけをビルにする', () => {
    const { tally, add } = town()
    for (let i = 0; i < 400; i++) add(`f${i}`, 200)
    expect(tally.read().buildings.filter((b) => b.kind === 'folder')).toHaveLength(300)
    add('late', 3000)
    add('late-big', 4000)
    const names = tally.read().buildings.map((b) => b.name)
    expect(names).toContain('late-big')
    expect(names).not.toContain('late')
  })
})

describe('大きいビルを分ける', () => {
  it('10%を超えたら、いちばん大きい中身が元のビルを引き継ぎ、残りは近くに建つ', () => {
    const { tally, add } = town()
    const games = add('games', 0)
    const first = add('first', 60_000, games)
    const [before] = tally.read().buildings
    expect(before!.name).toBe('games')
    add('second', 50_000, games)
    put(tally, games, 40)
    const after = tally.read().buildings
    expect(after.map((b) => [b.name, b.id === before!.id, b.near])).toEqual([
      ['first', true, null],
      ['second', false, before!.id],
      ['その他', false, null]
    ])
    put(tally, first, 1)
    expect(tally.read().buildings[0]!.size).toBe(60_001)
  })

  it('1つがほとんどを占める間は、その中で分ける。隣が後から大きくなっても、「その他」に埋もれない', () => {
    const { tally, add } = town()
    const shelf = add('shelf', 0)
    const library = add('library', 0, shelf)
    add('one', 90_000, library)
    add('two', 80_000, library)
    const cache = add('cache', 50, shelf)
    expect(list(tally).map(([, name]) => name)).toEqual(['one', 'two', 'その他'])
    put(tally, cache, 70_000)
    expect(list(tally).map(([, name]) => name).sort()).toEqual(['cache', 'one', 'two', 'その他'].sort())
  })

  it('枝分かれしなければ、分けない。中身ではなく、元のフォルダーの名前のままにする', () => {
    const { tally, add } = town()
    const game = add('Some Game', 0)
    const content = add('Content', 0, game)
    put(tally, content, 200_000)
    expect(list(tally)).toEqual([['folder', 'Some Game', 200_000]])
  })

  it('じかに置かれたファイルがいちばん大きければ、それが元のビルを引き継ぐ', () => {
    const { tally, add } = town()
    const videos = add('videos', 150_000)
    add('old', 60_000, videos)
    expect(list(tally)).toEqual([['files', 'videos', 150_000], ['folder', 'old', 60_000]])
  })

  it('分けた棟も10%を超えていれば、さらに分ける。ビルの合計は、数えた合計と一致する', () => {
    const { tally, add } = town()
    let to = add('root', 0)
    for (let i = 0; i < 6; i++) {
      for (let j = 0; j < 5; j++) add(`leaf ${i}-${j}`, 9000 + j * 700 + i, to)
      to = add(`deep ${i}`, 0, to)
    }
    const seen = new Set<number>()
    for (let i = 0; i < 3; i++) {
      const { size, files, buildings } = tally.read()
      expect(buildings.reduce((sum, b) => sum + b.size, 0)).toBe(size)
      expect(buildings.reduce((sum, b) => sum + b.files, 0)).toBe(files)
      expect(new Set(buildings.map((b) => b.id)).size).toBe(buildings.length)
      for (const id of seen) expect(buildings.some((b) => b.id === id)).toBe(true) // 消えない
      buildings.forEach((b) => seen.add(b.id))
      add(`more ${i}`, 20_000, to)
    }
  })
})

describe('読めない最上位のフォルダー', () => {
  it('街区そのものを、読めない1棟にする', () => {
    const { tally, block } = town()
    tally.lock(block)
    expect(tally.read().buildings).toMatchObject([{ kind: 'locked', name: 'A', size: 0, block: 0 }])
    expect(tally.read().buildings).toHaveLength(1)
  })
})

describe('中の大きいもの', () => {
  it('フォルダーと大きいファイルを混ぜて、大きい順に5つまで', () => {
    const { tally, block } = town(1e12)
    const MB = 2 ** 20
    const f = tally.addFolder(block, 'mix')
    for (const [name, size] of [['a', 5], ['b', 50], ['c', 20], ['d', 30]] as const) put(tally, tally.addFolder(f, name), size * MB)
    const named = [{ name: 'movie', size: 40 * MB }, { name: 'clip', size: 10 * MB }]
    tally.addFiles(f, { size: 50 * MB, count: 2, newest: 7, named, genres: NO_GENRES })
    const [building] = tally.read().buildings
    expect(building!.largest.map((i) => i.name)).toEqual(['b', 'movie', 'd', 'c', 'clip'])
    expect(building!.newest).toBe(50 * MB)
  })

  it('小さいフォルダーは出さない。名前を渡されない小さいファイルより、大きく見えるため', () => {
    const { tally, block } = town()
    const f = tally.addFolder(block, 'mix')
    put(tally, tally.addFolder(f, 'old'), 5000)
    put(tally, f, 90 * 900 * 1024)
    expect(tally.read().buildings.flatMap((b) => b.largest)).toEqual([])
  })
})

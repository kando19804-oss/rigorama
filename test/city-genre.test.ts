import { describe, expect, it } from 'vitest'
import { GENRES, genreOfFile, isGameFolder, mainGenre, NO_GENRES, oneGenre, placeOf } from '../src/shared/city-genre'
import { CityTally, type Folder } from '../src/shared/city-tally'

const MB = 2 ** 20

describe('フォルダーの場所', () => {
  it('ゲームの置き場所は、どこにあっても中まですべてゲームにする', () => {
    const apps = placeOf('Program Files (x86)', null, [])
    const shelf = placeOf('Steam', apps, ['Program Files (x86)'])
    const library = placeOf('SteamApps', shelf, ['Steam', 'Program Files (x86)'])
    expect([apps, shelf, library]).toEqual(['apps', 'apps', 'game'])
    expect(placeOf('Windows', library, ['SteamApps', 'Steam'])).toBe('game')
    expect(placeOf('XboxGames', null, [])).toBe('game')
  })

  it('Steamのサウンドトラックは、ゲームと見なさない', () => {
    expect(placeOf('music', 'game', ['steamapps', 'Steam'])).toBe('open')
    expect(placeOf('music', 'game', ['Some Game', 'common'])).toBe('game')
  })

  it('ゲームを作る道具が置くファイルとフォルダーがそろっていれば、ゲームのフォルダーにする', () => {
    const files = ['play.exe', 'UnityPlayer.dll']
    expect(isGameFolder('play', 'open', files, ['Play_Data'])).toBe(true)
    expect(isGameFolder('play', 'open', files, ['movies'])).toBe(false) // ファイルだけが紛れている
    expect(isGameFolder('play', 'open', ['play.exe'], ['Play_Data'])).toBe(false)
    expect(isGameFolder('play', 'system', files, ['Play_Data'])).toBe(false)
    expect(isGameFolder('Downloads', 'open', files, ['Play_Data', 'movies'])).toBe(false)
  })

  it('Windowsのフォルダーは、最上位にあるときだけ特別に扱う', () => {
    const windows = placeOf('Windows', null, [])
    expect(windows).toBe('system')
    expect(placeOf('Media', windows, ['Windows'])).toBe('system')
    expect(placeOf('Windows', 'open', ['backup'])).toBe('open')
    expect(placeOf('Program Files', 'open', ['backup'])).toBe('open')
  })

  it('自分だけに入れたアプリの場所も、アプリとして扱う', () => {
    expect(placeOf('Programs', 'open', ['Local', 'AppData'])).toBe('apps')
    expect(placeOf('Programs', 'open', ['work', 'Users'])).toBe('open')
  })
})

describe('ファイルの種類', () => {
  it('拡張子で見分ける。大文字でもよく、分からないものには付けない', () => {
    const kinds = ['a.MP4', 'b.flac', 'c.tar.gz', 'd.Xlsx', 'e.pak', 'f.dll', 'g.jpg', 'h.sys', 'i.tibx', 'j.avhdx'].map((name) => genreOfFile('open', name, MB))
    expect(kinds).toEqual(['video', 'music', 'store', 'docs', 'game', 'tool', null, null, 'store', 'store'])
  })

  it('拡張子のないファイルや、おかしな名前で取り違えない', () => {
    for (const name of ['zip', 'mp4', '', '.', 'constructor', 'a.constructor', 'a.__proto__', 'mp4.']) {
      expect(genreOfFile('open', name, MB)).toBeNull()
    }
  })

  it('.tsと.mtsは、大きければ動画、小さければプログラム', () => {
    expect(genreOfFile('open', 'camera.MTS', 900 * MB)).toBe('video')
    expect(genreOfFile('open', 'index.d.mts', 2000)).toBeNull()
    expect(genreOfFile('open', 'recording.ts', 900 * MB)).toBe('video')
    expect(genreOfFile('open', 'index.ts', 2000)).toBeNull()
  })

  it('アプリの中は、ゲームでなければツール。ゲームの中はすべてゲーム。Windowsの中には付けない', () => {
    expect(genreOfFile('apps', 'intro.mp4', MB)).toBe('tool')
    expect(genreOfFile('apps', 'readme', 10)).toBe('tool')
    expect(genreOfFile('apps', 'world.pak', MB)).toBe('game')
    expect(genreOfFile('game', 'intro.mp4', MB)).toBe('game')
    expect(genreOfFile('system', 'ring.wav', MB)).toBeNull()
  })
})

describe('ビルの種類', () => {
  const sizes = (game: number, video: number): number[] => GENRES.map((g) => (g === 'game' ? game : g === 'video' ? video : 0))

  it('6割以上を占める種類があれば付ける。空や、混ざっているものには付けない', () => {
    expect(mainGenre(sizes(60, 40), 100, null)).toEqual({ name: 'game', share: 0.6 })
    expect(mainGenre(sizes(59, 41), 100, null)).toBeNull()
    expect(mainGenre(NO_GENRES, 0, null)).toBeNull()
  })

  it('いったん付けた種類は、5割を切るまで替えない', () => {
    expect(mainGenre(sizes(50, 50), 100, 'game')?.name).toBe('game')
    expect(mainGenre(sizes(49, 51), 100, 'game')).toBeNull()
    expect(mainGenre(sizes(35, 65), 100, 'game')?.name).toBe('video')
  })
})

describe('種類の集計', () => {
  const put = (tally: CityTally, to: Folder, size: number, genre: (typeof GENRES)[number] | null): void =>
    tally.addFiles(to, { size, count: 1, newest: 0, named: [], genres: oneGenre(genre, size) })

  it('中のフォルダーの分も合わせて決める。「その他」と、読めないフォルダーには付けない', () => {
    const tally = new CityTally(1_000_000)
    const block = tally.addBlock('A')
    tally.open()
    const mixed = tally.addFolder(block, 'album')
    put(tally, tally.addFolder(mixed, 'live'), 700, 'music')
    put(tally, mixed, 300, 'docs')
    put(tally, tally.addFolder(block, 'tiny'), 50, 'video')
    tally.lock(tally.addFolder(block, 'shut'))
    const found = tally.read().buildings.map((b) => [b.name, b.genre])
    expect(found).toEqual([
      ['album', { name: 'music', share: 0.7 }],
      ['shut', null],
      ['その他', null]
    ])
  })

  it('分けたら、棟ごとに決め直す。じかに置かれたファイルは、そのファイルだけで決める', () => {
    const tally = new CityTally(1_000_000)
    const block = tally.addBlock('A')
    tally.open()
    const all = tally.addFolder(block, 'all')
    put(tally, tally.addFolder(all, 'films'), 90_000, 'video')
    tally.read()
    put(tally, tally.addFolder(all, 'songs'), 60_000, 'music')
    put(tally, all, 50_000, 'store')
    const found = tally.read().buildings.map((b) => [b.kind, b.name, b.genre?.name ?? null])
    expect(found.sort()).toEqual([['files', 'all', 'store'], ['folder', 'films', 'video'], ['folder', 'songs', 'music']])
  })

  it('調べ終わったら、調べた順番に引きずられずに決め直す', () => {
    const last = (order: readonly ['video' | 'docs', number][]): string | null => {
      const tally = new CityTally(1_000_000)
      const block = tally.addBlock('A')
      tally.open()
      const folder = tally.addFolder(block, 'mix')
      for (const [genre, size] of order) {
        put(tally, folder, size, genre)
        tally.read()
      }
      return tally.read(true).buildings[0]!.genre?.name ?? null
    }
    expect(last([['video', 55_000], ['docs', 45_000]])).toBeNull()
    expect(last([['docs', 45_000], ['video', 55_000]])).toBeNull()
    expect(last([['docs', 35_000], ['video', 65_000]])).toBe('video')
  })

  it('ドライブ直下のファイルにも付ける。休止状態のファイルには付けない', () => {
    const tally = new CityTally(1_000_000)
    tally.addRootBlock()
    tally.addRootFile('hiberfil.sys', 5000, 0, null)
    tally.addRootFile('backup.vhdx', 5000, 0, 'store')
    tally.open()
    expect(tally.read().buildings.map((b) => b.genre?.name ?? null)).toEqual([null, 'store'])
  })
})

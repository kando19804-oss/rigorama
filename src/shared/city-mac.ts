import { GAME_FOLDERS, genreOfFile, isGameFolder, type CityRules, type Genre, type Place } from './city-genre'

/** macOSが使う、最上位のフォルダー。 */
const SYSTEM_FOLDERS = new Set([
  ...['macos', 'system', 'private', 'cores', 'home', 'volumes', 'mobilesoftwareupdate', '.trashes', '.fseventsd'],
  ...['.spotlight-v100', '.documentrevisions-v100', '.temporaryitems', '.previoussysteminformation']
])
/** アプリや、道具を入れる、最上位のフォルダー。 */
const APP_FOLDERS = new Set(['applications', 'opt', 'usr'])

const EXTENSIONS: ReadonlyMap<string, Genre> = new Map([
  ...['dmg', 'sparseimage', 'xip', 'aar', 'ipsw'].map((name) => [name, 'store'] as const),
  ...['pkg', 'dylib', 'so'].map((name) => [name, 'tool'] as const),
  ...['m4p', 'caf', 'aifc'].map((name) => [name, 'music'] as const),
  ...['pages', 'numbers', 'key'].map((name) => [name, 'docs'] as const)
])

const isApp = (name: string): boolean => /\.app$/i.test(name)

export const MAC_CITY: CityRules = {
  placeOf(name, above, parents): Place {
    const key = name.toLowerCase()
    // Steamで買ったサウンドトラックは、ゲームではなく音楽
    if (above === 'game' && key === 'music' && parents[0]?.toLowerCase() === 'steamapps') return 'open'
    if (above === 'game' || above === 'system') return above
    if (GAME_FOLDERS.has(key)) return 'game'
    if (above === null) {
      if (SYSTEM_FOLDERS.has(key)) return 'system'
      return APP_FOLDERS.has(key) || isApp(name) ? 'apps' : 'open'
    }
    // 自分だけに入れたアプリの場所: Users/名前/Applications
    const isUserApps = key === 'applications' && parents[1]?.toLowerCase() === 'users'
    return isUserApps || isApp(name) ? 'apps' : above
  },
  isGameFolder,
  genreOfFile(place, name, size) {
    const genre = genreOfFile(place, name, size)
    if (genre || place !== 'open') return genre
    return EXTENSIONS.get(/\.([^.]+)$/.exec(name)?.[1]?.toLowerCase() ?? '') ?? null
  },
  /** アプリはフォルダーの形をしているが、Finderでは1つのものに見える。 */
  isSealed: isApp
}

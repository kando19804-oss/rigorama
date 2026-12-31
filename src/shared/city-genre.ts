/** ビルの中身の種類。種類ごとに、街での姿が変わる。 */
export type Genre = 'game' | 'video' | 'music' | 'docs' | 'tool' | 'store'

export const GENRES: readonly Genre[] = ['game', 'video', 'music', 'docs', 'tool', 'store']

/** 種類ごとのバイト数。GENRESと同じ順。 */
export type GenreSizes = readonly number[]

/** まだ何も数えていない。フォルダーは数十万個になることがあるので、使い回す。 */
export const NO_GENRES: GenreSizes = GENRES.map(() => 0)

/**
 * フォルダーの場所から分かること。中のフォルダーにも引き継ぐ。
 * game=中はすべてゲーム、system=種類を付けない、apps=ゲームでなければツール、open=ファイルごとに見分ける。
 */
export type Place = 'game' | 'system' | 'apps' | 'open'

/** ゲームを入れる場所として知られた名前。どこにあっても、中はすべてゲームと見なす。水槽でも使う。 */
export const GAME_FOLDERS: ReadonlySet<string> = new Set([
  ...['steamapps', 'steamlibrary', 'epic games', 'xboxgames', 'gog games', 'gog galaxy', 'ea games'],
  ...['origin games', 'riot games', 'rockstar games', 'ubisoft game launcher', 'battle.net', '.minecraft']
])
/** Windowsが使う、最上位のフォルダー。 */
const SYSTEM_FOLDERS = new Set([
  ...['windows', 'windows.old', '$windows.~bt', '$windows.~ws', '$winreagent', '$recycle.bin'],
  ...['system volume information', 'perflogs', 'msocache', 'config.msi']
])
const APP_FOLDERS = new Set(['program files', 'program files (x86)'])
/** いろいろなものを置くフォルダー。ゲームが混ざっていても、全体をゲームとは見なさない。 */
const MIXED_FOLDERS = new Set([
  ...['downloads', 'desktop', 'documents', 'onedrive', 'temp', 'ダウンロード', 'デスクトップ', 'ドキュメント']
])

/** parentsは、すぐ上から順に並べた、上のフォルダーの名前。最上位なら空。 */
export function placeOf(name: string, above: Place | null, parents: readonly string[]): Place {
  const key = name.toLowerCase()
  // Steamで買ったサウンドトラックは、ゲームではなく音楽
  if (above === 'game' && key === 'music' && parents[0]?.toLowerCase() === 'steamapps') return 'open'
  if (above === 'game' || above === 'system') return above
  if (GAME_FOLDERS.has(key)) return 'game'
  if (above === null) {
    if (SYSTEM_FOLDERS.has(key)) return 'system'
    return APP_FOLDERS.has(key) ? 'apps' : 'open'
  }
  // 自分だけに入れたアプリの場所: AppData\Local\Programs
  const isUserApps =
    key === 'programs' && parents[0]?.toLowerCase() === 'local' && parents[1]?.toLowerCase() === 'appdata'
  return isUserApps ? 'apps' : above
}

/**
 * じかに置かれたものの名前から、ゲームが入っているフォルダーだと分かるか。
 * ゲームを作る道具(Unity)は、決まった名前のファイルと「ゲーム名_Data」のフォルダーを、必ず並べて置く。
 */
export const isGameFolder = (
  name: string,
  place: Place,
  files: readonly string[],
  folders: readonly string[]
): boolean =>
  place !== 'system' &&
  !MIXED_FOLDERS.has(name.toLowerCase()) &&
  files.some((file) => file.toLowerCase() === 'unityplayer.dll') &&
  folders.some((folder) => folder.toLowerCase().endsWith('_data'))

const EXTENSIONS: Record<Genre, string> = {
  game: 'pak ucas utoc uasset vpk bsa ba2 rpf forge pck wad unity3d assets ress',
  video: 'mp4 mkv mov avi wmv webm m4v mpg mpeg ts m2ts mts vob flv',
  music: 'mp3 flac wav m4a aac ogg wma opus aif aiff mid dsf als flp',
  docs: 'pdf doc docx xls xlsx xlsm ppt pptx odt ods odp rtf txt csv one pst eml',
  tool: 'exe dll msi msix appx',
  store: 'zip 7z rar tar gz xz zst cab iso img wim esd vhd vhdx avhd avhdx vmdk vdi qcow2 tib tibx mrimg vbk vib gho'
}
const BY_EXTENSION = new Map(
  GENRES.flatMap((genre) => EXTENSIONS[genre].split(' ').map((name) => [name, genre] as const))
)
/** 動画にもプログラムにも使われる拡張子。小さければプログラムと見なす。 */
const SHARED_EXTENSIONS = new Set(['ts', 'mts'])
const MIN_SHARED_VIDEO = 2 ** 20

/** 中身は開かず、場所と名前と大きさだけで決める。分からなければnull。 */
export function genreOfFile(place: Place, name: string, size: number): Genre | null {
  if (place === 'game') return 'game'
  if (place === 'system') return null
  const dot = name.lastIndexOf('.')
  const extension = dot < 0 ? '' : name.slice(dot + 1).toLowerCase()
  const isProgram = SHARED_EXTENSIONS.has(extension) && size < MIN_SHARED_VIDEO
  const genre = isProgram ? null : (BY_EXTENSION.get(extension) ?? null)
  return place === 'apps' && genre !== 'game' ? 'tool' : genre
}

/** ビルの種類の決め方。フォルダーの置き方は、OSごとに違う。 */
export interface CityRules {
  /** aboveは、すぐ上のフォルダーで分かったこと。最上位ならnull。parentsは、すぐ上から順に並べた名前。 */
  placeOf(name: string, above: Place | null, parents: readonly string[]): Place
  isGameFolder(name: string, place: Place, files: readonly string[], folders: readonly string[]): boolean
  genreOfFile(place: Place, name: string, size: number): Genre | null
  /** どれだけ大きくても、中を分けずに1棟にするフォルダーか。 */
  isSealed(name: string): boolean
}

export const WINDOWS_CITY: CityRules = { placeOf, isGameFolder, genreOfFile, isSealed: () => false }

export const addGenres = (to: GenreSizes, more: GenreSizes): GenreSizes =>
  more === NO_GENRES ? to : to.map((size, i) => size + more[i]!)

export const oneGenre = (genre: Genre | null, size: number): GenreSizes =>
  genre ? GENRES.map((g) => (g === genre ? size : 0)) : NO_GENRES

/** 容量のこの割合を占める種類があれば、ビルをその種類にする。 */
const MAIN_SHARE = 0.6
/** いったん付けた種類は、これを切るまで替えない。走査の間に、姿が何度も変わらないようにする。 */
const KEEP_SHARE = 0.5

/** ビルの種類と、容量に占める割合。beforeは、これまでの種類。 */
export function mainGenre(
  sizes: GenreSizes,
  total: number,
  before: Genre | null
): { name: Genre; share: number } | null {
  if (total <= 0) return null
  const shareOf = (genre: Genre): number => sizes[GENRES.indexOf(genre)]! / total
  if (before && shareOf(before) >= KEEP_SHARE) return { name: before, share: shareOf(before) }
  const name = GENRES.find((genre) => shareOf(genre) >= MAIN_SHARE)
  return name ? { name, share: shareOf(name) } : null
}

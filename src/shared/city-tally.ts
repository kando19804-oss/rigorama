import type { BuildingKind, CityBuilding, CityItem, CityTotals } from './city'
import {
  addGenres,
  mainGenre,
  NO_GENRES,
  oneGenre,
  WINDOWS_CITY,
  type CityRules,
  type Genre,
  type GenreSizes,
  type Place
} from './city-genre'

/** ビルにする大きさの下限。使用量に対する割合。 */
const MIN_SHARE = 1 / 10_000
/** 棟数の目安。これを超えたら、下限を上げる。 */
const MANY_BUILDINGS = 300
const MIN_SHARE_CROWDED = 1 / 300
/** これより大きいビルは、中のフォルダーごとの棟に分ける。 */
const SPLIT_SHARE = 0.1
/** 中の1つがこれより多くを占めていたら、分けずにその中を見る。 */
const DOMINANT_SHARE = 0.9
const MAX_LARGEST = 5
/** 「中の大きいもの」に出す大きさの下限(バイト)。これより小さいファイルは、名前を渡さなくてよい。 */
export const NAMED_SIZE = 2 ** 20

export const ROOT_BLOCK_NAME = 'ドライブ直下'
export const REST_NAME = 'その他'

/** 1つのフォルダーに、じかに置かれたファイル。 */
export interface FolderFiles {
  size: number
  count: number
  newest: number
  /** 大きいファイル。 */
  named: CityItem[]
  genres: GenreSizes
}

/** 走査で見つかったフォルダー。中を見るのはCityTallyだけ。 */
export interface Folder {
  readonly name: string
  readonly parent: Folder | null
  /** ドライブ直下のファイル。 */
  readonly isFile: boolean
  place: Place
  /** 中のフォルダーの分も含む合計。 */
  size: number
  files: number
  newest: number
  genres: GenreSizes
  /** じかに置かれたファイルだけの合計。 */
  own: FolderFiles
  children: Folder[]
  locked: boolean
  /** このフォルダー全体で1棟になっていれば、そのビル。 */
  whole: Building | null
  /** じかに置かれたファイルだけで1棟になっていれば、そのビル。 */
  loose: Building | null
  /**
   * 中のフォルダーごとに分けたか。pathは、自分から、枝分かれした場所までのフォルダー。
   * 途中のフォルダーの隣にあるものも、後から大きくなることがあるので、すべて見る。
   */
  opened: { path: Folder[]; site: number } | null
}

interface Building {
  readonly id: number
  readonly near: number | null
  genre: Genre | null
}

/** 1棟になりうるもの。looseなら、じかに置かれたファイルだけ。 */
interface Part {
  folder: Folder
  loose: boolean
}

const partSize = ({ folder, loose }: Part): number => (loose ? folder.own.size : folder.size)

/**
 * 走査の結果を街区とビルに集計する。生えたビルは消えず、分かれた棟は元のビルの番号を引き継ぐ。
 * ディスクにも画面にも触れない。
 */
export class CityTally {
  private readonly blocks: Folder[] = []
  private readonly rests = new Map<Folder, Building>()
  private rootBlock: Folder | null = null
  private ready = false
  private nextId = 1
  /** 今あるビルの数。「その他」と、読めないフォルダーは数えない。 */
  private count = 0

  /** usedは、ドライブの使用量(バイト)。 */
  constructor(
    private readonly used: number,
    readonly rules: CityRules = WINDOWS_CITY
  ) {}

  addBlock(name: string): Folder {
    const block = this.folder(name, null)
    this.blocks.push(block)
    return block
  }

  addFolder(parent: Folder, name: string): Folder {
    const child = this.folder(name, parent)
    adopt(parent, child)
    return child
  }

  /** ドライブ直下のファイルを集める街区。ファイルを足す前に作る。 */
  addRootBlock(): void {
    this.rootBlock = this.addBlock(ROOT_BLOCK_NAME)
  }

  addRootFile(name: string, size: number, newest: number, genre: Genre | null): void {
    if (!this.rootBlock) throw new Error('ドライブ直下の街区がない')
    const file = this.folder(name, this.rootBlock, true)
    adopt(this.rootBlock, file)
    this.addFiles(file, { size, count: 1, newest, named: [], genres: oneGenre(genre, size) })
  }

  addFiles(to: Folder, { size, count, newest, named, genres }: FolderFiles): void {
    const { own } = to
    own.size += size
    own.count += count
    own.newest = Math.max(own.newest, newest)
    own.genres = addGenres(own.genres, genres)
    if (named.length) own.named = largestOf([...own.named, ...named])
    for (let f: Folder | null = to; f; f = f.parent) {
      f.size += size
      f.files += count
      f.newest = Math.max(f.newest, newest)
      f.genres = addGenres(f.genres, genres)
    }
  }

  /** じかに置かれたものの名前を見て、ゲームのフォルダーなら印を付ける。中のフォルダーを足す前に呼ぶ。 */
  inspectNames(target: Folder, files: readonly string[], folders: readonly string[]): void {
    if (this.rules.isGameFolder(target.name, target.place, files, folders)) target.place = 'game'
  }

  /** 中を調べず、大きさだけが分かっている街区。 */
  addSizedBlock(name: string, size: number): void {
    const inside = this.addFolder(this.addBlock(name), name)
    this.addFiles(inside, { size, count: 0, newest: 0, named: [], genres: NO_GENRES })
  }

  /** 許可がないか、傷んでいて、中を読めなかった。 */
  lock(target: Folder): void {
    target.locked = true
  }

  /** 街区の数と広さが決まった。これより前は、街区もビルも出さない。 */
  open(): void {
    this.ready = true
  }

  /**
   * 今の街。大きくなったものをビルにし、大きくなりすぎたビルを分ける。
   * finalなら、ビルの種類を、これまでの種類に引きずられずに決め直す。
   */
  read(final = false): CityTotals {
    const size = this.blocks.reduce((sum, b) => sum + b.size, 0)
    const files = this.blocks.reduce((sum, b) => sum + b.files, 0)
    if (!this.ready) return { size, files, blocks: [], buildings: [] }
    const ids = new Map(this.blocks.map((b, i) => [b, i]))
    const buildings: CityBuilding[] = []
    for (const [block, id] of ids) {
      if (block.locked) block.whole ??= this.build(null)
      else this.considerInside([block], null)
      buildings.push(...this.standing(block, id, final))
    }
    const blocks = [...ids].map(([b, id]) => ({
      id,
      name: b.name,
      root: b === this.rootBlock,
      folders: b === this.rootBlock ? 0 : b.children.length,
      locked: b.locked
    }))
    return { size, files, blocks, buildings }
  }

  private get least(): number {
    return this.used * (this.count >= MANY_BUILDINGS ? MIN_SHARE_CROWDED : MIN_SHARE)
  }

  private build(near: number | null): Building {
    return { id: this.nextId++, near, genre: null }
  }

  private consider(f: Folder, near: number | null): void {
    if (f.locked) {
      f.whole ??= this.build(near)
      return
    }
    if (f.opened) return this.considerInside(f.opened.path, f.opened.site)
    if (!f.whole) {
      if (f.size <= this.least) return
      f.whole = this.build(near)
      this.count++
    }
    if (f.size > this.used * SPLIT_SHARE) this.split(f, f.whole)
  }

  private considerLoose(f: Folder, near: number | null): void {
    if (f.loose || f.own.size <= this.least) return
    f.loose = this.build(near)
    this.count++
  }

  private considerInside(path: Folder[], near: number | null): void {
    path.forEach((f, i) => {
      for (const child of f.children) if (child !== path[i + 1]) this.consider(child, near)
      this.considerLoose(f, near)
    })
  }

  /** 元のビルは、中のいちばん大きいものに変わる。残りは近くに建つので、消えるビルはない。 */
  private split(f: Folder, building: Building): void {
    const path = this.branchOf(f)
    if (!path) return
    const biggest = biggestPart(path.at(-1)!)!
    f.whole = null
    f.opened = { path, site: building.id }
    if (biggest.loose) biggest.folder.loose = building
    else biggest.folder.whole = building
    this.considerInside(path, building.id)
  }

  /** 街区に建っているビル。どのビルにも入らない分は、「その他」の1棟にまとめる。 */
  private standing(block: Folder, id: number, final: boolean): CityBuilding[] {
    const found: CityBuilding[] = []
    const add = (building: Building, kind: BuildingKind, part: Part): void => {
      const { folder: f, loose } = part
      const { size, count, newest, genres } = loose ? f.own : { ...f, count: f.files }
      const shown = kind === 'locked' ? { size: 0, files: 0, newest: 0 } : { size, files: count, newest }
      const genre = kind === 'locked' ? null : mainGenre(genres, size, final ? null : building.genre)
      building.genre = genre?.name ?? null
      const largest = this.rules.isSealed(f.name) ? [] : contents(part)
      found.push({ ...building, block: id, kind, name: f.name, ...shown, largest, genre })
    }
    const collect = (f: Folder): void => {
      if (f.whole) add(f.whole, f.locked ? 'locked' : f.isFile ? 'file' : 'folder', { folder: f, loose: false })
      if (f.opened) collectInside(f.opened.path)
    }
    const collectInside = (path: Folder[]): void => {
      path.forEach((f, i) => {
        if (f.loose) add(f.loose, 'files', { folder: f, loose: true })
        for (const child of f.children) if (child !== path[i + 1]) collect(child)
      })
    }
    if (block.whole) add(block.whole, 'locked', { folder: block, loose: false })
    collectInside([block])

    const size = found.reduce((left, b) => left - b.size, block.size)
    const files = found.reduce((left, b) => left - b.files, block.files)
    if (size > 0 && !this.rests.has(block)) this.rests.set(block, this.build(null))
    const rest = this.rests.get(block)
    if (rest) {
      const { newest } = block
      const shown = { name: REST_NAME, size, files, newest, largest: [], genre: null }
      found.push({ ...rest, block: id, kind: 'rest', ...shown })
    }
    return found
  }

  private folder(name: string, parent: Folder | null, isFile = false): Folder {
    return {
      name,
      parent,
      isFile,
      place: this.rules.placeOf(name, parent?.place ?? null, [parent?.name ?? '', parent?.parent?.name ?? '']),
      size: 0,
      files: 0,
      newest: 0,
      genres: NO_GENRES,
      own: { size: 0, count: 0, newest: 0, named: NO_ITEMS, genres: NO_GENRES },
      children: NO_FOLDERS,
      locked: false,
      whole: null,
      loose: null,
      opened: null
    }
  }

  /**
   * 分ける場所までの道のり。1つがほとんどを占める間は、その中を見る。枝分かれしなければnull。
   * 分けた棟が、何のフォルダーか分からない名前になるのを防ぐ。
   */
  private branchOf(f: Folder): Folder[] | null {
    if (this.rules.isSealed(f.name)) return null
    for (const path = [f]; ; ) {
      const at = path.at(-1)!
      const biggest = biggestPart(at)
      if (!biggest) return null
      if (partSize(biggest) < at.size * DOMINANT_SHARE) return path
      if (biggest.loose || this.rules.isSealed(biggest.folder.name)) return null
      path.push(biggest.folder)
    }
  }
}

/** フォルダーは数十万個になることがあるので、空の一覧は使い回す。足すときに、新しい一覧に替える。 */
const NO_FOLDERS: Folder[] = []
const NO_ITEMS: CityItem[] = []

function adopt(parent: Folder, child: Folder): void {
  if (parent.children === NO_FOLDERS) parent.children = [child]
  else parent.children.push(child)
}

function biggestPart(at: Folder): Part | null {
  let biggest: Part | null = at.own.size > 0 ? { folder: at, loose: true } : null
  for (const child of at.children) {
    if (child.size > (biggest ? partSize(biggest) : 0)) biggest = { folder: child, loose: false }
  }
  return biggest
}

/** 大きい順に、決まった数まで。 */
function largestOf(items: Iterable<CityItem>): CityItem[] {
  const top: CityItem[] = []
  for (const item of items) {
    if (top.length === MAX_LARGEST && item.size <= top.at(-1)!.size) continue
    const at = top.findIndex((t) => t.size < item.size)
    top.splice(at < 0 ? top.length : at, 0, item)
    if (top.length > MAX_LARGEST) top.pop()
  }
  return top
}

function contents({ folder: f, loose }: Part): CityItem[] {
  const folders = loose ? [] : f.children.filter((c) => c.size >= NAMED_SIZE)
  return largestOf([...folders, ...f.own.named]).map(({ name, size }) => ({ name, size }))
}

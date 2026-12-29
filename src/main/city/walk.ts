import { join } from 'node:path'
import {
  NAMED_SIZE,
  type CityTally,
  type Folder,
  type FolderFiles
} from '../../shared/city-tally'
import { GENRES, genreOfFile, NO_GENRES } from '../../shared/city-genre'
import { cleanText } from '../scan/text'

/** 名前と、大きさなどだけを読む窓口。ファイルの中身は開かない。テストでは差し替える。 */
export interface WalkIo {
  /** linkは、リンクのほか、OneDriveのフォルダーやファイルのこともある。 */
  list(path: string): Promise<{ name: string; kind: 'file' | 'folder' | 'link' }[]>
  /** リンクはたどらず、リンクそのものを調べる。 */
  inspect(path: string): Promise<Inspected>
  /** たどった先の、本当の場所。 */
  realPath(path: string): Promise<string>
  /** 開けないファイルの大きさを、フォルダーの一覧から読む。分からなければnull。 */
  listedSize(path: string): number | null
}

export interface Inspected {
  kind: 'file' | 'folder' | 'link'
  /** どのドライブにあるか。 */
  volume: bigint
  /** ドライブの中での番号。ふつうの数値では桁が足りず、別のファイルが同じ番号になる。 */
  id: bigint
  /** 同じファイルが、いくつの場所にあるか。 */
  links: number
  size: number
  /** ディスクの上で使っている量。小さいファイルでは、でたらめな値のことがある。 */
  allocated: number
  /** 更新日時と作成日時の、新しいほう(ミリ秒)。 */
  newest: number
}

interface Job {
  path: string
  /** ドライブのいちばん上ならnull。 */
  folder: Folder | null
  /** 一覧にし終わっていて、大きさを調べるのを待っているファイル。 */
  files?: string[]
}

/** 同時に調べるフォルダーの数。 */
const PARALLEL = 32
/** 1つのフォルダーの中で、同時に調べるファイルの数。 */
const FILES_AT_ONCE = 256
const UNREADABLE_NAME = '(表示できない名前)'

const codeOf = (error: unknown): unknown => (error as NodeJS.ErrnoException | null)?.code
/** 調べている間に消えた。 */
const isGone = (error: unknown): boolean => ['ENOENT', 'ENOTDIR'].includes(String(codeOf(error)))
/** 許可がないか、ほかのプログラムが閉め切っている。 */
const isRefused = (error: unknown): boolean =>
  ['EPERM', 'EACCES', 'EBUSY'].includes(String(codeOf(error)))
const isSamePath = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase()

/** 使っている量。最小単位に切り上げた大きさより多ければ、でたらめな値と見なす。 */
export const usedSize = (size: number, allocated: number, cluster: number): number =>
  Math.min(allocated, Math.ceil(size / cluster) * cluster)

/** ドライブを、浅いフォルダーから順に調べて集計する。読めないものや、途中で消えたものがあっても続ける。 */
export async function walk(root: string, cluster: number, tally: CityTally, io: WalkIo): Promise<void> {
  const seen = new Set<bigint>()
  const { volume } = await io.inspect(root)
  let queue: Job[] = [{ path: root, folder: null }]
  let next = 0
  /** まだ中を一覧にしていない、最上位のフォルダーの数。 */
  let unlisted = 0
  let opened = false
  /** 街区が決まるまで後回しにする、浅い所のファイル。先に調べると、街が現れるのが遅れる。 */
  const later: Job[] = []

  const listed = (job: Job): void => {
    if (job.folder && !job.folder.parent) unlisted--
    if (opened || unlisted > 0) return
    opened = true
    tally.open()
    for (const job of later) queue.push(job)
  }

  /**
   * 一覧でリンクと出たものの正体。リンクならnull。OneDriveのフォルダーは、本当の場所も同じになる。
   * ドライブをフォルダーにつないだ場所は、ふつうのフォルダーに見えるが、本当の場所が違う。
   * 別のドライブの分や、同じ場所を二重に数えないように飛ばす。
   */
  const resolve = async (path: string): Promise<'file' | 'folder' | null> => {
    try {
      const found = await io.inspect(path)
      if (found.kind === 'link' || found.volume !== volume) return null
      if (found.kind === 'folder' && !isSamePath(await io.realPath(path), path)) return null
      return found.kind
    } catch {
      return null
    }
  }

  /** 中を読めないフォルダーか。ドライブごと抜かれたときは、残りのフォルダーをそう見なさない。 */
  const isUnreadable = async (error: unknown): Promise<boolean> => {
    if (isGone(error)) return false
    return isRefused(error) || io.inspect(root).then(() => true, () => false)
  }

  const measure = async (path: string): Promise<{ size: number; newest: number } | null> => {
    try {
      const f = await io.inspect(path)
      if (f.kind !== 'file') return null
      if (f.links > 1) {
        if (seen.has(f.id)) return null
        seen.add(f.id)
      }
      return { size: usedSize(f.size, f.allocated, cluster), newest: f.newest }
    } catch (error) {
      if (isGone(error)) return null
      const size = io.listedSize(path)
      return size === null ? null : { size: Math.ceil(size / cluster) * cluster, newest: 0 }
    }
  }

  const visit = async (job: Job, pump: () => void): Promise<void> => {
    if (job.files) return measureAll(job, job.files)
    let entries: Awaited<ReturnType<WalkIo['list']>>
    try {
      entries = await io.list(job.path)
    } catch (error) {
      if (!job.folder) throw error
      if (await isUnreadable(error)) tally.lock(job.folder)
      return listed(job)
    }
    const files: string[] = []
    const folders: string[] = []
    await Promise.all(
      entries.map(async ({ name, kind }) => {
        const real = kind === 'link' ? await resolve(join(job.path, name)) : kind
        if (real === 'folder') folders.push(name)
        else if (real === 'file') files.push(name)
      })
    )
    if (job.folder) tally.inspectNames(job.folder, files, folders)
    for (const name of folders) {
      const shown = cleanText(name) ?? UNREADABLE_NAME
      const folder = job.folder ? tally.addFolder(job.folder, shown) : tally.addBlock(shown)
      if (!job.folder) unlisted++
      queue.push({ path: join(job.path, name), folder })
    }
    if (!job.folder && files.length) tally.addRootBlock()
    const shallow = !job.folder?.parent
    if (shallow && files.length) later.push({ ...job, files })
    listed(job)
    pump() // 見つけたフォルダーを、このフォルダーのファイルを調べ終わるのを待たずに始める
    if (!shallow) await measureAll(job, files)
  }

  const measureAll = async (job: Job, files: readonly string[]): Promise<void> => {
    for (let i = 0; i < files.length; i += FILES_AT_ONCE) {
      const sum: FolderFiles = { size: 0, count: 0, newest: 0, named: [], genres: NO_GENRES }
      const genres = GENRES.map(() => 0)
      await Promise.all(
        files.slice(i, i + FILES_AT_ONCE).map(async (name) => {
          const file = await measure(join(job.path, name))
          if (!file) return
          const shown = (): string => cleanText(name) ?? UNREADABLE_NAME
          const genre = genreOfFile(job.folder?.place ?? 'open', name, file.size)
          if (!job.folder) return tally.addRootFile(shown(), file.size, file.newest, genre)
          sum.size += file.size
          sum.count++
          sum.newest = Math.max(sum.newest, file.newest)
          if (genre) genres[GENRES.indexOf(genre)]! += file.size
          if (file.size >= NAMED_SIZE) sum.named.push({ name: shown(), size: file.size })
        })
      )
      if (genres.some((size) => size > 0)) sum.genres = genres
      if (job.folder) tally.addFiles(job.folder, sum)
    }
  }

  await new Promise<void>((resolveAll, reject) => {
    let active = 0
    const pump = (): void => {
      while (active < PARALLEL && next < queue.length) {
        const job = queue[next++]!
        if (next > 10_000) {
          queue = queue.slice(next) // 済んだ分を片付けて、メモリーを使いすぎないようにする
          next = 0
        }
        active++
        visit(job, pump).then(() => {
          active--
          pump()
        }, reject)
      }
      if (!active) resolveAll()
    }
    pump()
  })
}

import type { Dirent, Stats, BigIntStats } from 'node:fs'
import { lstat, readdir, stat } from 'node:fs/promises'
import { openListing } from './listing'
import type { Inspected, WalkIo } from './walk'

const kindOf = (f: Dirent | Stats | BigIntStats): Inspected['kind'] =>
  f.isSymbolicLink() ? 'link' : f.isDirectory() ? 'folder' : 'file'

/** 実際のドライブを読む窓口。名前、大きさ、日時などだけを読み、ファイルの中身は開かない。 */
export function openWalkIo(): WalkIo {
  const listedSize = openListing()
  return {
    async list(path) {
      const entries = await readdir(path, { withFileTypes: true })
      return entries.map((e) => ({ name: e.name, kind: kindOf(e) }))
    },
    async inspect(path) {
      const f = await lstat(path, { bigint: true })
      return {
        kind: kindOf(f),
        id: f.ino,
        links: Number(f.nlink),
        size: Number(f.size),
        allocated: Number(f.blocks) * 512,
        newest: Math.max(Number(f.mtimeMs), Number(f.birthtimeMs))
      }
    },
    volumeOf: async (path) => (await stat(path, { bigint: true })).dev,
    listedSize
  }
}

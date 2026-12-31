import type { Dirent, Stats, BigIntStats } from 'node:fs'
import { lstat, readdir, realpath } from 'node:fs/promises'
import type { Inspected, WalkIo } from './walk'

const kindOf = (f: Dirent | Stats | BigIntStats): Inspected['kind'] =>
  f.isSymbolicLink() ? 'link' : f.isDirectory() ? 'folder' : 'file'

/**
 * 実際のドライブを読む窓口。名前、大きさ、日時などだけを読み、ファイルの中身は開かない。
 * listedSizeは、開けないファイルの大きさを、フォルダーの一覧から読む口。
 */
export function openWalkIo(listedSize: WalkIo['listedSize']): WalkIo {
  return {
    async list(path) {
      const entries = await readdir(path, { withFileTypes: true })
      return entries.map((e) => ({ name: e.name, kind: kindOf(e) }))
    },
    async inspect(path) {
      const f = await lstat(path, { bigint: true })
      return {
        kind: kindOf(f),
        volume: f.dev,
        id: f.ino,
        links: Number(f.nlink),
        size: Number(f.size),
        allocated: Number(f.blocks) * 512,
        newest: Math.max(Number(f.mtimeMs), Number(f.birthtimeMs))
      }
    },
    realPath: (path) => realpath(path),
    listedSize
  }
}

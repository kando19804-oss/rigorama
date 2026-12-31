import { createHash } from 'node:crypto'
import { readdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

/**
 * macOSの実行ファイルに入っている、見分けるための番号(UUID)を付け替える。
 * Electronで作ったアプリは、どれもElectronと同じ番号になる。macOSは「ローカルネットワーク」の許可を、
 * この番号も使って覚えるので、同じだと、ほかのアプリと取り違えて、許可の画面が出ないことがある。
 * https://developer.apple.com/documentation/technotes/tn3179-understanding-local-network-privacy
 */

const MAGIC_64 = 0xfeedfacf
const HEADER_SIZE = 32
const COUNT_AT = 16
const UUID_COMMAND = 0x1b
const UUID_SIZE = 16

/** 番号の書いてある位置。実行ファイルの形が違えば、理由を投げる。 */
function uuidAt(program: Buffer): number {
  if (program.length < HEADER_SIZE || program.readUInt32LE(0) !== MAGIC_64) throw new Error('知らない形の実行ファイル')
  let at = HEADER_SIZE
  for (let i = 0; i < program.readUInt32LE(COUNT_AT); i++) {
    if (at + 8 > program.length) break
    if (program.readUInt32LE(at) === UUID_COMMAND) return at + 8
    at += Math.max(8, program.readUInt32LE(at + 4))
  }
  throw new Error('実行ファイルに番号がない')
}

/** 名前から決めた番号。同じ名前からは、いつも同じ番号になる。 */
export function uuidFor(name: string): Buffer {
  const uuid = createHash('sha256').update(name).digest().subarray(0, UUID_SIZE)
  uuid[6] = (uuid[6]! & 0x0f) | 0x80 // 番号の作り方(独自)と、書き方の種類
  uuid[8] = (uuid[8]! & 0x3f) | 0x80
  return uuid
}

/** 番号だけを替えた写しを作る。 */
export function withUuid(program: Buffer, uuid: Buffer): Buffer {
  const copy = Buffer.from(program)
  uuid.copy(copy, uuidAt(program), 0, UUID_SIZE)
  return copy
}

/** アプリ(.app)の本体と、その中の部品の番号を付け替える。署名の前に行う。 */
export async function stampApp(app: string, name: string, version: string): Promise<void> {
  const helpers = join(app, 'Contents/Frameworks')
  const names = (await readdir(helpers)).filter((entry) => entry.endsWith('.app'))
  const programs = [
    join(app, 'Contents/MacOS', name),
    ...names.map((entry) => join(helpers, entry, 'Contents/MacOS', entry.slice(0, -'.app'.length)))
  ]
  for (const path of programs) {
    const label = path.slice(path.lastIndexOf('/') + 1)
    await writeFile(path, withUuid(await readFile(path), uuidFor(`${label} ${version}`)))
  }
}

import { writeFile } from 'node:fs/promises'
import { APP_NAME } from '../shared/app'
import { EXPORT_FORMATS, type ExportFormat } from '../shared/ipc'

const MAX_BYTES = 500 * 1024 * 1024

/** ファイルの先頭にある、形式ごとの決まった印。 */
const SIGNATURES: Record<ExportFormat, readonly number[]> = {
  png: [0x89, 0x50, 0x4e, 0x47],
  webm: [0x1a, 0x45, 0xdf, 0xa3]
}

/**
 * 書き出した画像や動画を、本人が選んだ場所に保存する。取りやめたらfalse。
 * 画面側は保存先を指定できず、画像と動画以外は渡せない。
 */
export async function saveExport(
  format: unknown,
  data: unknown,
  choosePath: (format: ExportFormat, fileName: string) => Promise<string | null>,
  write: (path: string, data: Uint8Array) => Promise<void> = writeFile
): Promise<boolean> {
  const known = EXPORT_FORMATS.find((f) => f === format)
  if (!known || !(data instanceof Uint8Array) || data.length > MAX_BYTES) {
    throw new Error('書き出すデータが不正')
  }
  if (!SIGNATURES[known].every((byte, i) => data[i] === byte)) {
    throw new Error(`${known}の形式ではない`)
  }
  const path = await choosePath(known, defaultFileName(known, new Date()))
  if (path === null) return false
  await write(path, data)
  return true
}

/** PC名などを入れず、日時だけの名前にする。 */
export function defaultFileName(format: ExportFormat, now: Date): string {
  const two = (n: number): string => String(n).padStart(2, '0')
  const date = `${now.getFullYear()}${two(now.getMonth() + 1)}${two(now.getDate())}`
  const time = `${two(now.getHours())}${two(now.getMinutes())}${two(now.getSeconds())}`
  return `${APP_NAME}-${date}-${time}.${format}`
}

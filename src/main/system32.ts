import { join } from 'node:path'

/** 同じ名前の別のファイルを読み込まないように、Windowsの部品は場所まで指定する。 */
export const system32 = (name: string): string =>
  join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', name)

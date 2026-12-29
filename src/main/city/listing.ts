import koffi from 'koffi'
import { system32 } from '../system32'

/** WIN32_FIND_DATAWの大きさと、その中の、ファイルの大きさの場所。 */
const FIND_DATA_SIZE = 592
const SIZE_HIGH = 28
const SIZE_LOW = 32
const INVALID_HANDLE = -1

/**
 * フォルダーの一覧に載っている、ファイルの大きさを読む。
 * 休止状態やページングのファイルは、許可がなくて開けないが、一覧には大きさが載っている。
 */
export function openListing(): (path: string) => number | null {
  const kernel = koffi.load(system32('kernel32.dll'))
  const findFirst = kernel.func('intptr __stdcall FindFirstFileW(str16 path, void *data)')
  const findClose = kernel.func('bool __stdcall FindClose(intptr handle)')
  return (path) => {
    const data = Buffer.alloc(FIND_DATA_SIZE)
    const handle = findFirst(path, data) as number
    if (handle === INVALID_HANDLE) return null
    findClose(handle)
    return data.readUInt32LE(SIZE_HIGH) * 2 ** 32 + data.readUInt32LE(SIZE_LOW)
  }
}

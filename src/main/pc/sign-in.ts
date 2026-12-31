import koffi from 'koffi'
import { system32 } from '../system32'

/** 今の人のもの、という番号。 */
const CURRENT_SESSION = 0xffffffff
/** サインインについての、時刻などのまとまりを尋ねる番号。 */
const SESSION_INFO = 24
/** そのまとまりの大きさと、サインインした時刻の位置。前のほうには人の名前も入っているが、読まない。 */
const INFO_SIZE = 216
const LOGON_TIME = 200
/** Windowsの時刻は、1601年からの、100ナノ秒の数。 */
const TICKS = 10_000
const FROM_1601 = 11_644_473_600_000

/** 今の人がサインインした時刻(1970年からのミリ秒)。読めなければnull。管理者の許可は要らない。 */
export function readSignIn(): number | null {
  const terminal = koffi.load(system32('wtsapi32.dll'))
  const query = terminal.func(
    'bool __stdcall WTSQuerySessionInformationW(void *server, uint32 session, int kind, _Out_ void **info, _Out_ uint32 *size)'
  )
  const free = terminal.func('void __stdcall WTSFreeMemory(void *info)')
  const info: [unknown] = [null]
  const size = [0]
  if (!query(null, CURRENT_SESSION, SESSION_INFO, info, size) || !info[0]) return null
  try {
    return size[0]! >= INFO_SIZE ? toTime(koffi.decode(info[0], LOGON_TIME, 'int64') as number | bigint) : null
  } finally {
    free(info[0])
  }
}

/** Windowsの時刻を直す。分からないときは0が入っている。 */
export const toTime = (ticks: number | bigint): number | null =>
  Number(ticks) > 0 ? Number(ticks) / TICKS - FROM_1601 : null

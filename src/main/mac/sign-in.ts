import { userInfo } from 'node:os'
import koffi from 'koffi'

/** ログインの記録1件の、大きさと、その中の位置。 */
const SIZE = 640
const AT = { user: 0, screen: 260, kind: 296, seconds: 304 }
const NAME_LENGTH = 256
const SCREEN_LENGTH = 32
/** 今ログインしている人の記録。 */
const USER = 7

/** このMacの画面からログインした、今の人の時刻(1970年からのミリ秒)。違う記録ならnull。 */
export function decodeSignIn(record: Buffer, name: string): number | null {
  const text = (at: number, length: number): string => {
    const field = record.subarray(at, at + length)
    const end = field.indexOf(0)
    return field.toString('utf8', 0, end < 0 ? length : end)
  }
  if (record.readInt16LE(AT.kind) !== USER) return null
  if (text(AT.screen, SCREEN_LENGTH) !== 'console' || text(AT.user, NAME_LENGTH) !== name) return null
  const seconds = Number(record.readBigInt64LE(AT.seconds))
  return seconds > 0 ? seconds * 1000 : null
}

/** 今の人がログインした時刻。読めなければnull。 */
export function readSignIn(): number | null {
  const system = koffi.load('/usr/lib/libSystem.B.dylib')
  const rewind = system.func('void setutxent()')
  const next = system.func('void *getutxent()')
  const close = system.func('void endutxent()')
  const { username } = userInfo()
  rewind()
  try {
    for (let record = next() as unknown; record; record = next() as unknown) {
      const at = decodeSignIn(Buffer.from(koffi.decode(record, koffi.array('uint8', SIZE)) as Uint8Array), username)
      if (at !== null) return at
    }
    return null
  } finally {
    close()
  }
}

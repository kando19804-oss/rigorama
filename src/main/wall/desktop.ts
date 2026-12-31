import koffi from 'koffi'
import { system32 } from '../system32'
import type { Area } from './cover'

const DESKTOP = 'Progman'
const ICONS = 'SHELLDLL_DefView'
const PAPER = 'WorkerW'

/** アイコンと壁紙の層を分けるように、デスクトップに頼む知らせ。 */
const SPLIT = 0x052c
/** 相手が固まっていたら、待たずにやめる。 */
const ABORT_IF_HUNG = 2
const SPLIT_TIMEOUT = 1000

const STYLE = -16
const EX_STYLE = -20
/** 枠、題名、大きさを変える縁、単独の窓としての印。 */
const FRAME = 0x80cf0000n
const CHILD = 0x40000000n
/** 重ねて描く窓。マウスは、後ろへ通す。 */
const SEE_THROUGH = 0x80000n | 0x20n
/** デスクトップが、2つの層を重ねて描く作りになっている印。Windows 11の24H2から。 */
const LAYERED_DESKTOP = 0x200000n
const OPAQUE = 2

const PARENT = 1
const ROOT = 2
const NO_ACTIVATE = 0x10
const FRAME_CHANGED = 0x20

/** 画面が点いているかを知らせてもらう番号(GUID_CONSOLE_DISPLAY_STATE)。 */
const DISPLAY_STATE = Buffer.from('5695e66f4a70a0478f24c28d936fda47', 'hex')
export const POWER_MESSAGE = 0x218
const SETTING_CHANGED = 0x8013n

/** 入れた窓の様子。movedは、並びだけが変わった。goneは、デスクトップから外れたか、なくなった。 */
export type Place = 'kept' | 'moved' | 'gone'

/** エクスプローラーのデスクトップへの口。窓の題名や中身は読まない。 */
export interface Desktop {
  /** アイコンの後ろ、元の壁紙の前に、窓を入れる。入れられなければ、理由を投げる。 */
  insert(window: number, area: Area): void
  placeOf(window: number): Place
  /** 画面のその点に、デスクトップが見えているか。 */
  isBare(x: number, y: number): boolean
  /** 画面が点いたり消えたりしたら、窓にPOWER_MESSAGEが届くようにする。返した関数でやめる。 */
  watchDisplay(window: number): () => void
  /** 届いた知らせから、画面が点いているかを読む。ほかの知らせならnull。 */
  readDisplay(kind: Buffer, detail: Buffer): boolean | null
}

export function openDesktop(): Desktop {
  const user = koffi.load(system32('user32.dll'))
  koffi.struct('SCREEN_POINT', { x: 'long', y: 'long' })
  const find = user.func('intptr __stdcall FindWindowW(str16 kind, str16 title)')
  const findIn = user.func('intptr __stdcall FindWindowExW(intptr parent, intptr after, str16 kind, str16 title)')
  const isHung = user.func('bool __stdcall IsHungAppWindow(intptr window)')
  const send = user.func(
    'intptr __stdcall SendMessageTimeoutW(intptr window, uint32 message, uintptr w, intptr l, uint32 how, uint32 ms, _Out_ uintptr *result)'
  )
  const getLong = user.func('intptr __stdcall GetWindowLongPtrW(intptr window, int what)')
  const setLong = user.func('intptr __stdcall SetWindowLongPtrW(intptr window, int what, intptr value)')
  const setOpacity = user.func('bool __stdcall SetLayeredWindowAttributes(intptr window, uint32 color, uint8 alpha, uint32 how)')
  const setParent = user.func('intptr __stdcall SetParent(intptr window, intptr parent)')
  const above = user.func('intptr __stdcall GetAncestor(intptr window, uint32 which)')
  const setPosition = user.func(
    'bool __stdcall SetWindowPos(intptr window, intptr after, int x, int y, int width, int height, uint32 how)'
  )
  const toInside = user.func(
    'int __stdcall MapWindowPoints(intptr from, intptr to, _Inout_ SCREEN_POINT *points, uint32 count)'
  )
  const windowAt = user.func('intptr __stdcall WindowFromPoint(SCREEN_POINT point)')
  const register = user.func('intptr __stdcall RegisterPowerSettingNotification(intptr window, void *setting, uint32 how)')
  const unregister = user.func('bool __stdcall UnregisterPowerSettingNotification(intptr handle)')

  const flags = (window: number, what: number): bigint => BigInt(getLong(window, what))
  /** 知っている形なら、アイコンの層を返す。違えば0。 */
  const iconsIn = (desktop: number): number => {
    if (!(flags(desktop, EX_STYLE) & LAYERED_DESKTOP) || !findIn(desktop, 0, PAPER, null)) return 0
    return Number(findIn(desktop, 0, ICONS, null))
  }
  const findDesktop = (): { desktop: number; icons: number } => {
    const desktop = Number(find(DESKTOP, null))
    if (!desktop) throw new Error('デスクトップが見つからない')
    if (isHung(desktop)) throw new Error('デスクトップが返事をしない')
    if (!iconsIn(desktop)) send(desktop, SPLIT, 0xd, 1, ABORT_IF_HUNG, SPLIT_TIMEOUT, [0])
    const icons = iconsIn(desktop)
    if (!icons) throw new Error('知らない形のデスクトップ')
    return { desktop, icons }
  }
  /** 窓を入れた先。 */
  let home = 0

  return {
    insert(window, { x, y, width, height }) {
      const { desktop, icons } = findDesktop()
      const isInside = (): boolean => Number(above(window, PARENT)) === desktop && (flags(window, STYLE) & CHILD) !== 0n
      if (!isInside()) {
        setLong(window, STYLE, Number((flags(window, STYLE) & ~FRAME) | CHILD))
        setLong(window, EX_STYLE, Number(flags(window, EX_STYLE) | SEE_THROUGH))
        setOpacity(window, 0, 255, OPAQUE)
        setParent(window, desktop)
        if (!isInside()) throw new Error('デスクトップに入れられない')
      }
      home = desktop
      const [corner] = [{ x, y }]
      toInside(0, desktop, corner, 1)
      if (!setPosition(window, icons, corner.x, corner.y, width, height, NO_ACTIVATE | FRAME_CHANGED)) {
        throw new Error('デスクトップの中に置けない')
      }
    },
    placeOf(window) {
      if (!home || Number(above(window, PARENT)) !== home) return 'gone'
      const isBehindIcons = !findIn(home, window, ICONS, null)
      return isBehindIcons && findIn(home, window, PAPER, null) ? 'kept' : 'moved'
    },
    isBare: (x, y) => home !== 0 && Number(above(windowAt({ x, y }), ROOT)) === home,
    watchDisplay(window) {
      const handle = register(window, DISPLAY_STATE, 0)
      if (!handle) console.warn('画面が消えたことを、知らせてもらえない')
      return () => void (handle && unregister(handle))
    },
    readDisplay(kind, detail) {
      if (kind.readBigUInt64LE() !== SETTING_CHANGED) return null
      // 番号(16バイト)、長さ(4バイト)、値の順に入っている
      const setting = Buffer.from(koffi.decode(detail.readBigUInt64LE(), koffi.array('uint8', 24)))
      return setting.subarray(0, 16).equals(DISPLAY_STATE) ? setting.readUInt32LE(20) !== 0 : null
    }
  }
}

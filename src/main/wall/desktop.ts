import koffi from 'koffi'
import type { Insets } from '../../shared/wallpaper'
import { system32 } from '../system32'
import type { Area } from './cover'

const DESKTOP = 'Progman'
const ICONS = 'SHELLDLL_DefView'
const PAPER = 'WorkerW'
/** 自分で作る、入れ物の窓の種類。 */
const BOX = 'RigoramaWall'

/** アイコンと壁紙の層を分けるように、デスクトップに頼む知らせ。 */
const SPLIT = 0x052c
/** 相手が固まっていたら、待たずにやめる。 */
const ABORT_IF_HUNG = 2
const SPLIT_TIMEOUT = 1000

const STYLE = -16
const EX_STYLE = -20
/** 枠、題名、大きさを変える縁、単独の窓としての印。 */
const FRAME = 0x80cf0000n
const CHILD = 0x40000000
const VISIBLE = 0x10000000
const CLIP_CHILDREN = 0x02000000
/** 作ったときと消したときに、親の窓に知らせない。知らせると、エクスプローラーが固まっている間は待たされる。 */
const NO_PARENT_NOTIFY = 0x4
/** 重ねて描く窓。マウスは、後ろへ通す。 */
const SEE_THROUGH = 0x80000n | 0x20n
/** デスクトップが、2つの層を重ねて描く作りになっている印。Windows 11の24H2から。 */
const LAYERED_DESKTOP = 0x200000n
const OPAQUE = 2

const PARENT = 1
const ROOT = 2
const HIDE = 0
const PRIMARY = 1
/** いちばん上。 */
const TOP = 0
const NO_ACTIVATE = 0x10
const FRAME_CHANGED = 0x20
/** 並びだけを変える(大きさと場所はそのまま)。 */
const ORDER_ONLY = NO_ACTIVATE | 0x1 | 0x2

const DESTROY = 0x2
const NC_DESTROY = 0x82

/** 画面が点いているかを知らせてもらう番号(GUID_CONSOLE_DISPLAY_STATE)。 */
const DISPLAY_STATE = Buffer.from('5695e66f4a70a0478f24c28d936fda47', 'hex')
export const POWER_MESSAGE = 0x218
const SETTING_CHANGED = 0x8013n

koffi.struct('SCREEN_POINT', { x: 'long', y: 'long' })
koffi.struct('SCREEN_RECT', { left: 'long', top: 'long', right: 'long', bottom: 'long' })
const monitorInfo = koffi.struct('MONITOR_INFO', { size: 'uint32', all: 'SCREEN_RECT', work: 'SCREEN_RECT', flags: 'uint32' })
const windowProc = koffi.proto('intptr __stdcall WindowProc(intptr window, uint32 message, uintptr w, intptr l)')
const windowClass = koffi.struct('WINDOW_CLASS', {
  ...{ size: 'uint32', style: 'uint32', proc: koffi.pointer(windowProc), classExtra: 'int', windowExtra: 'int' },
  ...{ instance: 'intptr', icon: 'intptr', cursor: 'intptr', background: 'intptr' },
  ...{ menu: 'str16', name: 'str16', smallIcon: 'intptr' }
})

/** 入れた窓の様子。movedは、並びか、画面の大きさや場所が変わった。goneは、デスクトップから外れたか、なくなった。 */
export type Place = 'kept' | 'moved' | 'gone'

/** メインの画面。どちらも、拡大率によらない、実際のピクセルで表す。 */
interface MainScreen {
  area: Area
  /** 画面の端から、タスクバーなどに隠れる幅。 */
  insets: Insets
}

/** エクスプローラーのデスクトップへの口。窓の題名や中身は読まない。 */
export interface Desktop {
  mainScreen(): MainScreen
  /** アイコンの後ろ、元の壁紙の前に、メインの画面いっぱいに窓を入れる。入れられなければ、理由を投げる。 */
  insert(window: number): void
  placeOf(window: number): Place
  /** 入れた窓を、外に出して隠す。閉じる前に呼ぶ。 */
  release(): void
  /** 画面のその点に、デスクトップが見えているか。 */
  isBare(x: number, y: number): boolean
  /** 画面が点いたり消えたりしたら、窓にPOWER_MESSAGEが届くようにする。返した関数でやめる。 */
  watchDisplay(window: number): () => void
  /** 届いた知らせから、画面が点いているかを読む。ほかの知らせならnull。 */
  readDisplay(kind: Buffer, detail: Buffer): boolean | null
}

/**
 * Electronの窓は、親の窓ごと外から消されると、アプリ全体を巻き込んで落ちる。エクスプローラーが落ちたときに
 * 起きるので、デスクトップには自分で作った「入れ物」を入れ、Electronの窓はその中に置く。
 * エクスプローラーが落ちると、入れ物の中身は、上にあるものから順に消える。いちばん上に「見張り」を置いておき、
 * それが消えた知らせを受けて、Electronの窓が消される前に外へ出す。
 */
export function openDesktop(): Desktop {
  const user = koffi.load(system32('user32.dll'))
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
  const showWindow = user.func('bool __stdcall ShowWindow(intptr window, int how)')
  const toInside = user.func(
    'int __stdcall MapWindowPoints(intptr from, intptr to, _Inout_ SCREEN_POINT *points, uint32 count)'
  )
  const monitorAt = user.func('intptr __stdcall MonitorFromPoint(SCREEN_POINT point, uint32 usual)')
  const describe = user.func('bool __stdcall GetMonitorInfoW(intptr monitor, _Inout_ MONITOR_INFO *info)')
  const edges = user.func('bool __stdcall GetWindowRect(intptr window, _Out_ SCREEN_RECT *rect)')
  const windowAt = user.func('intptr __stdcall WindowFromPoint(SCREEN_POINT point)')
  const register = user.func('intptr __stdcall RegisterPowerSettingNotification(intptr window, void *setting, uint32 how)')
  const unregister = user.func('bool __stdcall UnregisterPowerSettingNotification(intptr handle)')
  const usual = user.func('intptr __stdcall DefWindowProcW(intptr window, uint32 message, uintptr w, intptr l)')
  const addClass = user.func('uint16 __stdcall RegisterClassExW(const WINDOW_CLASS *kind)')
  const create = user.func(
    'intptr __stdcall CreateWindowExW(uint32 exStyle, str16 kind, str16 title, uint32 style, int x, int y, int width, int height, intptr parent, intptr menu, intptr instance, void *extra)'
  )
  const destroy = user.func('bool __stdcall DestroyWindow(intptr window)')

  /** 入れ物を入れた先のデスクトップ、入れ物、見張り、中に入れた窓。なければ0。 */
  let home = 0
  let box = 0
  let guard = 0
  let inside = 0

  const parentOf = (window: number): number => Number(above(window, PARENT))
  /** 中の窓を、入れ物から出して隠す。 */
  const free = (): void => {
    const window = inside
    inside = 0
    if (!window || parentOf(window) !== box) return
    showWindow(window, HIDE)
    setParent(window, 0)
  }
  const onMessage = koffi.register((window: number, message: number, w: number | bigint, l: number | bigint): unknown => {
    // エクスプローラーが、落ちたときは見張りに、自分で終わったときは入れ物に、先に届く
    if ((message === NC_DESTROY && window === guard) || (message === DESTROY && window === box)) {
      try {
        free()
      } catch (error) {
        console.error('壁紙の窓を外に出せない:', error) // ここから投げると、後の知らせを処理できなくなる
      }
    }
    if (message === NC_DESTROY && window === box) box = guard = 0
    return usual(window, message, w, l)
  }, koffi.pointer(windowProc))
  const none = { style: 0, classExtra: 0, windowExtra: 0, instance: 0, icon: 0, cursor: 0, background: 0, menu: null, smallIcon: 0 }
  if (!addClass({ ...none, size: koffi.sizeof(windowClass), proc: onMessage, name: BOX })) {
    throw new Error('入れ物の窓を用意できない')
  }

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
  const mainScreen = (): MainScreen => {
    const none = { left: 0, top: 0, right: 0, bottom: 0 }
    const info = { size: koffi.sizeof(monitorInfo), all: none, work: none, flags: 0 }
    if (!describe(monitorAt({ x: 0, y: 0 }, PRIMARY), info)) throw new Error('画面の大きさが分からない')
    const { all, work } = info
    return {
      area: { x: all.left, y: all.top, width: all.right - all.left, height: all.bottom - all.top },
      insets: {
        ...{ top: work.top - all.top, left: work.left - all.left },
        ...{ right: all.right - work.right, bottom: all.bottom - work.bottom }
      }
    }
  }
  const isFitted = (window: number): boolean => {
    const { x, y, width, height } = mainScreen().area
    const rect = { left: 0, top: 0, right: 0, bottom: 0 }
    edges(window, rect)
    return rect.left === x && rect.top === y && rect.right === x + width && rect.bottom === y + height
  }
  const release = (): void => {
    free()
    const old = box
    home = box = guard = 0
    if (old) destroy(old)
  }

  return {
    mainScreen,
    insert(window) {
      const { desktop, icons } = findDesktop()
      const { x, y, width, height } = mainScreen().area
      if (box && parentOf(box) !== desktop) throw new Error('デスクトップが替わった')
      if (!box) {
        home = desktop
        box = Number(
          create(NO_PARENT_NOTIFY, BOX, null, CHILD | VISIBLE | CLIP_CHILDREN, 0, 0, width, height, desktop, 0, 0, null)
        )
        if (!box) throw new Error('デスクトップに入れられない')
        guard = Number(create(0, BOX, null, CHILD, 0, 0, 1, 1, box, 0, 0, null))
        if (!guard) throw new Error('見張りの窓を作れない')
      }
      if (parentOf(window) !== box || !(flags(window, STYLE) & BigInt(CHILD))) {
        setLong(window, STYLE, Number((flags(window, STYLE) & ~FRAME) | BigInt(CHILD)))
        setLong(window, EX_STYLE, Number(flags(window, EX_STYLE) | SEE_THROUGH))
        setOpacity(window, 0, 255, OPAQUE)
        setParent(window, box)
        if (parentOf(window) !== box) throw new Error('入れ物に入れられない')
      }
      inside = window
      const [corner] = [{ x, y }]
      toInside(0, desktop, corner, 1)
      if (
        !setPosition(box, icons, corner.x, corner.y, width, height, NO_ACTIVATE) ||
        !setPosition(window, TOP, 0, 0, width, height, NO_ACTIVATE | FRAME_CHANGED) ||
        !setPosition(guard, TOP, 0, 0, 0, 0, ORDER_ONLY)
      ) {
        throw new Error('デスクトップの中に置けない')
      }
    },
    placeOf(window) {
      if (!box || parentOf(box) !== home || parentOf(window) !== box) return 'gone'
      const isBehindIcons = !findIn(home, box, ICONS, null)
      const isGuarded = Number(findIn(box, 0, null, null)) === guard
      const isOrdered = isBehindIcons && isGuarded && findIn(home, box, PAPER, null)
      return isOrdered && isFitted(box) && isFitted(window) ? 'kept' : 'moved'
    },
    release,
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

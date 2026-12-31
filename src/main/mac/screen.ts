import koffi from 'koffi'
import type { Area } from '../wall/cover'
import { coreFoundation, framework, type Ref } from './core-foundation'

/** 見えている窓だけを、デスクトップを除いて調べる。 */
const ON_SCREEN = 0x1
const NO_DESKTOP = 0x10
/** ふつうの窓の高さ。メニューバーやDock、知らせなどは、これより上にある。 */
const NORMAL_LAYER = 0
/** これより薄い窓は、後ろが見えていることにする。 */
const SOLID = 0.9

export interface Screen {
  /** 見えている、ふつうの窓の場所。左上を原点にした、拡大率を除いた長さ。窓の題名は読まない。 */
  windows(): Area[]
  /** 主な画面が消えているか。 */
  isAsleep(): boolean
}

export function openScreen(): Screen {
  const graphics = koffi.load(framework('CoreGraphics'))
  const cf = coreFoundation()
  const copyWindows = graphics.func('void *CGWindowListCopyWindowInfo(uint32 options, uint32 relative)')
  const readBounds = graphics.func('bool CGRectMakeWithDictionaryRepresentation(void *table, _Out_ void *bounds)')
  const mainDisplay = graphics.func('uint32 CGMainDisplayID()')
  const isAsleep = graphics.func('bool CGDisplayIsAsleep(uint32 display)')
  return {
    windows() {
      const list = copyWindows(ON_SCREEN | NO_DESKTOP, 0) as Ref
      try {
        return cf.items(list).flatMap((window) => {
          if (cf.number(cf.get(window, 'kCGWindowLayer')) !== NORMAL_LAYER) return []
          if ((cf.number(cf.get(window, 'kCGWindowAlpha')) ?? 1) < SOLID) return []
          const table = cf.get(window, 'kCGWindowBounds')
          const bounds = Buffer.alloc(32)
          if (table === null || !readBounds(table, bounds)) return []
          const [x, y, width, height] = [0, 8, 16, 24].map((at) => bounds.readDoubleLE(at)) as [number, number, number, number]
          return [{ x, y, width, height }]
        })
      } finally {
        cf.release(list)
      }
    },
    isAsleep: () => isAsleep(mainDisplay()) as boolean
  }
}

/**
 * アプリを隠したとき(⌘H)も、窓を隠さないようにする。壁紙用の窓に使う。
 * viewは、getNativeWindowHandleで受け取った、窓の中身の場所。
 */
export function stayWithDesktop(view: Buffer): void {
  const objc = koffi.load('/usr/lib/libobjc.A.dylib')
  const nameOf = objc.func('void *sel_registerName(const char *name)')
  const ask = objc.func('objc_msgSend', 'void *', ['uintptr', 'void *'])
  const tell = objc.func('objc_msgSend', 'void', ['void *', 'void *', 'bool'])
  const window = ask(view.readBigUInt64LE(), nameOf('window')) as Ref
  if (window === null) throw new Error('窓が見つからない')
  tell(window, nameOf('setCanHide:'), false)
}

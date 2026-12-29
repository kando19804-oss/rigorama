import koffi from 'koffi'
import { system32 } from '../system32'

/** DwmGetWindowAttributeで、見えない所に隠されているかを尋ねる番号。 */
const CLOAKED = 14
/** 固まった窓を触ると、Windowsが代わりに置く、写しの窓の種類。 */
const STAND_IN = 'Ghost'

/**
 * Windowsが「応答なし」と見なした窓を持つ、プロセスの番号を調べる。窓の題名は読まない。
 * 見えない窓には、ふだんから返事をしないものが多いので、見えている窓だけを見る。
 */
export function openHungFinder(): () => Set<number> {
  const user = koffi.load(system32('user32.dll'))
  const composer = koffi.load(system32('dwmapi.dll'))
  const visitor = koffi.pointer(koffi.proto('bool', ['intptr', 'intptr']))
  const everyWindow = user.func('EnumWindows', 'bool', [visitor, 'intptr'])
  const isVisible = user.func('bool __stdcall IsWindowVisible(intptr window)')
  const isHung = user.func('bool __stdcall IsHungAppWindow(intptr window)')
  const className = user.func('int __stdcall GetClassNameW(intptr window, void *name, int length)')
  const ownerOf = user.func('uint32 __stdcall GetWindowThreadProcessId(intptr window, _Out_ uint32 *pid)')
  const originalOf = user.func('intptr __stdcall HungWindowFromGhostWindow(intptr window)')
  const attribute = composer.func(
    'int32 __stdcall DwmGetWindowAttribute(intptr window, uint32 what, _Out_ uint32 *value, uint32 size)'
  )

  const isStandIn = (window: number): boolean => {
    const name = Buffer.alloc(64)
    const length = className(window, name, name.length / 2) as number
    return name.toString('utf16le', 0, length * 2) === STAND_IN
  }
  const isCloaked = (window: number): boolean => {
    const value = [0]
    return attribute(window, CLOAKED, value, 4) === 0 && value[0] !== 0
  }

  return () => {
    const visible: number[] = []
    everyWindow((window: number) => {
      if (isVisible(window)) visible.push(window)
      return true
    }, 0)
    const pids = new Set<number>()
    for (const window of visible) {
      const original = isStandIn(window) ? (originalOf(window) as number) : window
      if (!original || !isHung(original) || (original === window && isCloaked(window))) continue
      const pid = [0]
      ownerOf(original, pid)
      if (pid[0]) pids.add(pid[0])
    }
    return pids
  }
}

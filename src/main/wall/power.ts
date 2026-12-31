import koffi from 'koffi'
import { system32 } from '../system32'

koffi.struct('POWER_STATUS', {
  ...{ line: 'uint8', battery: 'uint8', percent: 'uint8', saver: 'uint8' },
  ...{ secondsLeft: 'uint32', secondsFull: 'uint32' }
})
/** コンセントにつながっていない。分からないときは、別の値になる。 */
const UNPLUGGED = 0

/**
 * 電池で動いているかを調べる口。ElectronのisOnBatteryPowerは、切り替わった知らせを覚えているだけなので、
 * 知らせが届かなければ古いまま。Windowsに直接尋ねる。
 */
export function openPowerCheck(): () => boolean {
  const ask = koffi
    .load(system32('kernel32.dll'))
    .func('bool __stdcall GetSystemPowerStatus(_Out_ POWER_STATUS *status)')
  return () => {
    const status = { line: 1 }
    return ask(status) && status.line === UNPLUGGED
  }
}

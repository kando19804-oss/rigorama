import koffi from 'koffi'
import { coreFoundation, framework, type Ref } from './core-foundation'

/** 電池で動いているかを調べる口。電池のないMacでは、いつもfalse。 */
export function openPowerCheck(): () => boolean {
  const kit = koffi.load(framework('IOKit'))
  const cf = coreFoundation()
  const copyState = kit.func('void *IOPSCopyPowerSourcesInfo()')
  const sourceOf = kit.func('void *IOPSGetProvidingPowerSourceType(void *state)')
  return () => {
    const state = copyState() as Ref
    if (state === null) return false
    const source = cf.text(sourceOf(state))
    cf.release(state)
    return source === 'Battery Power'
  }
}

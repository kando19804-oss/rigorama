import { rgba } from '../color'
import { create } from '../dom'
import { readouts, type PcModel, type Readout } from './model'

/** 下に並べる数字。measuredOnlyなら、測っていないCPUの温度のことは書かない。 */
export function readoutNodes(pc: PcModel, measuredOnly = false): HTMLElement[] {
  return readouts(pc, measuredOnly).map((r) => {
    const bar = create('b', '')
    bar.style.width = `${r.ratio}%`
    bar.style.background = rgba(r.color, 1)
    return create(
      'div',
      '',
      create('dt', '', r.label),
      create('dd', '', r.value, create('small', '', r.unit)),
      create('i', '', bar),
      create('p', '', r.note, ...extraNote(r))
    )
  })
}

function extraNote({ extra }: Readout): (string | Node)[] {
  return extra ? ['　', create('span', extra.alert ? 'alert' : '', extra.text)] : []
}

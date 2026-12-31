import type { MemoryUse } from '../../../shared/pc'
import { element } from '../dom'
import { put } from './rows'

const GB = 1024 ** 3

/** PC全体のメモリの書き方。PCの画面の下の数字とそろえる。 */
export const memoryTexts = ({ used, total }: MemoryUse): [used: string, total: string] => [
  `${(used / GB).toFixed(1)} GB`,
  `/ ${Math.round(total / GB)} GB`
]

/** 一覧のいちばん上の、PC全体のメモリ。 */
export class MemoryGauge {
  private readonly place = element('tank-memory')
  private readonly used = element('tank-memory-used')
  private readonly total = element('tank-memory-total')
  private readonly bar = element('tank-memory-bar')

  /** まだ値がなければnull。 */
  show(memory: MemoryUse | null): void {
    this.place.hidden = !memory
    if (!memory) return
    const [used, total] = memoryTexts(memory)
    put(this.used, used)
    put(this.total, total)
    this.bar.style.width = `${(100 * memory.used) / memory.total}%`
  }
}

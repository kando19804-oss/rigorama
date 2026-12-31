import { freemem, totalmem } from 'node:os'
import type { MemoryUse } from '../../shared/pc'

/** Windowsが使っているメモリと、全体のメモリ。PCの画面と水槽で、同じ数字になるように、ここだけで読む。 */
export function readMemory(): MemoryUse {
  const total = totalmem()
  return { used: total - freemem(), total }
}

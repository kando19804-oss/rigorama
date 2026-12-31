import { totalmem } from 'node:os'
import koffi from 'koffi'
import type { MemoryUse } from '../../shared/pc'

const SYSTEM_LIBRARY = '/usr/lib/libSystem.B.dylib'
/** メモリの使い方を尋ねる番号と、返る値(uint32)の数の上限。 */
const VM_INFO = 4
const MAX_WORDS = 128
/** 返る値の中の位置(バイト)。 */
const AT = { wired: 12, purgeable: 88, compressor: 128, internal: 140 }

/**
 * 使用中のメモリ。「アクティビティモニタ」の「使用済みメモリ」と同じ考え方で、
 * アプリのメモリ(捨ててよい分を除く)、固定、圧縮を足す。
 */
export function usedPages(data: Buffer): number {
  const at = (offset: number): number => data.readUInt32LE(offset)
  return Math.max(0, at(AT.internal) - at(AT.purgeable)) + at(AT.wired) + at(AT.compressor)
}

/** メモリの量を読む口。読めなければ、totalが0になる。 */
export function openMemory(): () => MemoryUse {
  const system = koffi.load(SYSTEM_LIBRARY)
  const host = system.func('uint32 mach_host_self()')() as number // 呼ぶたびに数が増えるので、1度だけにする
  const statistics = system.func('int host_statistics64(uint32 host, int kind, _Out_ void *info, _Inout_ uint32 *count)')
  const pageSize = Number(system.func('int getpagesize()')())
  return () => {
    const data = Buffer.alloc(MAX_WORDS * 4)
    if (statistics(host, VM_INFO, data, [MAX_WORDS]) !== 0) return { used: 0, total: 0 }
    return { used: usedPages(data) * pageSize, total: totalmem() }
  }
}

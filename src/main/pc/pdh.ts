import koffi from 'koffi'
import { system32 } from '../system32'

/**
 * Windowsのパフォーマンスカウンター。管理者権限は要らない。
 * 毎秒コマンドを起動すると重いので、pdh.dllを直接呼ぶ。
 */

const FORMAT_DOUBLE = 0x200
const MORE_DATA = 0x800007d2
/** 1件の大きさ: 名前へのポインター(8)、状態(4)、隙間(4)、値(8)。 */
const ITEM_SIZE = 24

export interface CounterItem {
  name: string
  value: number
}

export class PerformanceCounters {
  private readonly pdh = koffi.load(system32('pdh.dll'))
  private readonly collectData = this.pdh.func('int32 __stdcall PdhCollectQueryData(void *query)')
  private readonly closeQuery = this.pdh.func('int32 __stdcall PdhCloseQuery(void *query)')
  private readonly getValue = this.pdh.func(
    'int32 __stdcall PdhGetFormattedCounterValue(void *counter, uint32 format, void *type, _Out_ uint8 *value)'
  )
  private readonly getArray = this.pdh.func(
    'int32 __stdcall PdhGetFormattedCounterArrayW(void *counter, uint32 format, _Inout_ uint32 *size, _Out_ uint32 *count, void *items)'
  )
  private readonly query: unknown
  private readonly diskIdle: unknown
  private readonly gpuEngines: unknown

  constructor() {
    const openQuery = this.pdh.func(
      'int32 __stdcall PdhOpenQueryW(void *source, uintptr user, _Out_ void **query)'
    )
    // English付きの関数なら、日本語版のWindowsでも英語の名前で指定できる
    const addCounter = this.pdh.func(
      'int32 __stdcall PdhAddEnglishCounterW(void *query, str16 path, uintptr user, _Out_ void **counter)'
    )
    const query = [null]
    if (openQuery(null, 0, query) !== 0) throw new Error('カウンターを開けない')
    this.query = query[0]
    const add = (path: string): unknown => {
      const counter = [null]
      return addCounter(this.query, path, 0, counter) === 0 ? counter[0] : null
    }
    this.diskIdle = add('\\PhysicalDisk(_Total)\\% Idle Time')
    this.gpuEngines = add('\\GPU Engine(*)\\Utilization Percentage')
    this.collectData(this.query) // 使用率は前回との差で決まるので、1回目を読んでおく
  }

  read(): { diskIdle: number | null; gpuEngines: CounterItem[] | null } {
    this.collectData(this.query)
    return { diskIdle: this.readValue(this.diskIdle), gpuEngines: this.readArray(this.gpuEngines) }
  }

  close(): void {
    this.closeQuery(this.query)
  }

  private readValue(counter: unknown): number | null {
    if (counter === null) return null
    const value = Buffer.alloc(16)
    const ok = this.getValue(counter, FORMAT_DOUBLE, null, value) === 0
    return ok ? value.readDoubleLE(8) : null
  }

  private readArray(counter: unknown): CounterItem[] | null {
    if (counter === null) return null
    const size = [0]
    const count = [0]
    const status = this.getArray(counter, FORMAT_DOUBLE, size, count, null)
    if (status >>> 0 !== MORE_DATA) return status === 0 ? [] : null
    const items = Buffer.alloc(size[0]!)
    if (this.getArray(counter, FORMAT_DOUBLE, size, count, items) !== 0) return null
    return decodeItems(items, koffi.address(items), count[0]!)
  }
}

/** 名前は同じ領域の後ろに置かれ、先頭の表からアドレスで指されている。 */
export function decodeItems(items: Buffer, address: bigint, count: number): CounterItem[] {
  const result: CounterItem[] = []
  for (let i = 0; i < count; i++) {
    const at = i * ITEM_SIZE
    if (items.readUInt32LE(at + 8) > 1) continue // 値が無効
    const start = Number(items.readBigUInt64LE(at) - address)
    if (start < 0 || start >= items.length) continue
    let end = start
    while (end + 1 < items.length && items.readUInt16LE(end) !== 0) end += 2
    result.push({ name: items.toString('utf16le', start, end), value: items.readDoubleLE(at + 16) })
  }
  return result
}

/**
 * タスクマネージャーと同じ考え方で、GPUの使用率にする。
 * 値はプロセスごとに分かれているので装置ごとに足し、いちばん忙しい装置を採る。
 */
export function gpuUsage(engines: readonly CounterItem[]): number | null {
  const byEngine = new Map<string, number>()
  for (const { name, value } of engines) {
    const engine = /luid_\w+?_phys_\d+_eng_\d+/i.exec(name)?.[0]
    if (engine) byEngine.set(engine, (byEngine.get(engine) ?? 0) + value)
  }
  return byEngine.size ? Math.max(0, Math.min(100, Math.max(...byEngine.values()))) : null
}

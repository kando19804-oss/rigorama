import koffi from 'koffi'
import { system32 } from '../system32'

/**
 * Windowsのパフォーマンスカウンター。管理者権限は要らない。
 * 毎秒コマンドを起動すると重いので、pdh.dllを直接呼ぶ。
 */

const FORMAT_DOUBLE = 0x200
const FORMAT_NO_CAP = 0x8000
const MORE_DATA = 0x800007d2
/** 1件の大きさ: 名前へのポインター(8)、状態(4)、隙間(4)、値(8)。 */
const ITEM_SIZE = 24

export interface CounterItem {
  name: string
  value: number
}

const openLibrary = () => {
  const pdh = koffi.load(system32('pdh.dll'))
  return {
    open: pdh.func('int32 __stdcall PdhOpenQueryW(void *source, uintptr user, _Out_ void **query)'),
    // English付きの関数なら、日本語版のWindowsでも英語の名前で指定できる
    add: pdh.func(
      'int32 __stdcall PdhAddEnglishCounterW(void *query, str16 path, uintptr user, _Out_ void **counter)'
    ),
    collect: pdh.func('int32 __stdcall PdhCollectQueryData(void *query)'),
    close: pdh.func('int32 __stdcall PdhCloseQuery(void *query)'),
    value: pdh.func(
      'int32 __stdcall PdhGetFormattedCounterValue(void *counter, uint32 format, void *type, _Out_ uint8 *value)'
    ),
    array: pdh.func(
      'int32 __stdcall PdhGetFormattedCounterArrayW(void *counter, uint32 format, _Inout_ uint32 *size, _Out_ uint32 *count, void *items)'
    )
  }
}
let library: ReturnType<typeof openLibrary> | null = null

/** いくつかのカウンターを、同じ時刻でまとめて読む。 */
class CounterQuery {
  private readonly pdh = (library ??= openLibrary())
  private readonly query: unknown

  constructor() {
    const query = [null]
    if (this.pdh.open(null, 0, query) !== 0) throw new Error('カウンターを開けない')
    this.query = query[0]
  }

  /** 使えないカウンターならnull。 */
  add(path: string): unknown {
    const counter = [null]
    return this.pdh.add(this.query, path, 0, counter) === 0 ? counter[0] : null
  }

  /** 使用率は前回との差で決まるので、読む前に1回は呼んでおく。 */
  collect(): boolean {
    return this.pdh.collect(this.query) === 0
  }

  close(): void {
    this.pdh.close(this.query)
  }

  value(counter: unknown): number | null {
    if (counter === null) return null
    const value = Buffer.alloc(16)
    const ok = this.pdh.value(counter, FORMAT_DOUBLE, null, value) === 0
    return ok ? value.readDoubleLE(8) : null
  }

  array(counter: unknown, format = FORMAT_DOUBLE): CounterItem[] | null {
    if (counter === null) return null
    const size = [0]
    const count = [0]
    const status = this.pdh.array(counter, format, size, count, null)
    if (status >>> 0 !== MORE_DATA) return status === 0 ? [] : null
    const items = Buffer.alloc(size[0]!)
    if (this.pdh.array(counter, format, size, count, items) !== 0) return null
    return decodeItems(items, koffi.address(items), count[0]!)
  }
}

/** プロセスと装置ごとの、GPUの使用率。 */
const GPU_ENGINES = '\\GPU Engine(*)\\Utilization Percentage'

/** PC全体の、ディスクとGPUの忙しさ。 */
export class PerformanceCounters {
  private readonly query = new CounterQuery()
  private readonly diskIdle = this.query.add('\\PhysicalDisk(_Total)\\% Idle Time')
  private readonly gpuEngines = this.query.add(GPU_ENGINES)

  constructor() {
    this.query.collect()
  }

  read(): { diskIdle: number | null; gpuEngines: CounterItem[] | null } {
    this.query.collect()
    return { diskIdle: this.query.value(this.diskIdle), gpuEngines: this.query.array(this.gpuEngines) }
  }

  close(): void {
    this.query.close()
  }
}

/** プロセスごとの値。名前は「chrome:1234」のように、番号付きで届く。 */
export interface ProcessReading {
  /** ほかのプロセスと分け合っていない、使用中のメモリ(バイト)。 */
  memory: CounterItem[]
  /** 1コアを使い切ると100。1回目はまとめて読めないので、空になる。 */
  cpu: CounterItem[]
}

export class ProcessCounters {
  private readonly query = new CounterQuery()
  private readonly memory = this.query.add('\\Process V2(*)\\Working Set - Private')
  private readonly cpu = this.query.add('\\Process V2(*)\\% Processor Time')

  /** 読めなければnull。 */
  read(): ProcessReading | null {
    if (!this.query.collect()) return null
    const memory = this.query.array(this.memory)
    // 何もしなければ、2コア以上を使うプロセスの値が100で切り捨てられる
    return memory && { memory, cpu: this.query.array(this.cpu, FORMAT_DOUBLE | FORMAT_NO_CAP) ?? [] }
  }

  close(): void {
    this.query.close()
  }
}

/**
 * プロセスごとの、動いている長さ(秒)。読めなければnull。
 * 1回にかかるCPUの時間が、上の値の何倍もあるので、毎秒は呼ばない。
 */
export function readProcessAges(): CounterItem[] | null {
  const query = new CounterQuery()
  try {
    const age = query.add('\\Process V2(*)\\Elapsed Time')
    return query.collect() ? query.array(age) : null
  } finally {
    query.close()
  }
}

/** プロセスごとの、GPUの使用率。 */
export class GpuCounter {
  private readonly query = new CounterQuery()
  private readonly engines = this.query.add(GPU_ENGINES)

  /** 使用率は前回との差で決まるので、1回は読んでおく。 */
  constructor() {
    this.query.collect()
  }

  /** skipの番号のプロセスを除いた、使用率(%)。読めなければnull。 */
  read(skip: ReadonlySet<number>): number | null {
    const engines = this.query.collect() ? this.query.array(this.engines) : null
    return engines && gpuUsage(engines, skip)
  }

  close(): void {
    this.query.close()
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
 * 値はプロセスごとに分かれているので装置ごとに足し、いちばん忙しい装置を採る。skipの番号のプロセスは数えない。
 */
export function gpuUsage(engines: readonly CounterItem[], skip: ReadonlySet<number> = new Set()): number | null {
  const byEngine = new Map<string, number>()
  for (const { name, value: used } of engines) {
    // 除いても装置は数え、ほかに何も使っていないことと、読めないことを分ける
    const value = skip.has(Number(/^pid_(\d+)_/.exec(name)?.[1])) ? 0 : used
    const engine = /luid_\w+?_phys_\d+_eng_\d+/i.exec(name)?.[0]
    if (engine) byEngine.set(engine, (byEngine.get(engine) ?? 0) + value)
  }
  return byEngine.size ? Math.max(0, Math.min(100, Math.max(...byEngine.values()))) : null
}

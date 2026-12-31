import koffi from 'koffi'

/** macOSの部品の場所。同じ名前の別のファイルを読み込まないように、場所まで指定する。 */
export const framework = (name: string): string => `/System/Library/Frameworks/${name}.framework/${name}`

const UTF8 = 0x08000100
const INT64 = 4
const FLOAT64 = 6
const MAX_TEXT = 1024

/** macOSの値。中身は、下の関数で取り出す。 */
export type Ref = unknown

/** macOSの値の読み書き。Createか、Copyと名の付いた関数で受け取った値は、使い終わったらreleaseする。 */
function open() {
  const cf = koffi.load(framework('CoreFoundation'))
  const createText = cf.func('void *CFStringCreateWithCString(void *allocator, const char *text, uint32 encoding)')
  const typeOf = cf.func('ulong CFGetTypeID(void *value)')
  const typeId = (name: string): number => Number(cf.func(`ulong ${name}GetTypeID()`)())
  const types = {
    text: typeId('CFString'),
    number: typeId('CFNumber'),
    flag: typeId('CFBoolean'),
    list: typeId('CFArray'),
    table: typeId('CFDictionary')
  }
  const copyText = cf.func('bool CFStringGetCString(void *value, _Out_ void *text, long size, uint32 encoding)')
  const readNumber = cf.func('bool CFNumberGetValue(void *value, long type, _Out_ void *number)')
  const readFlag = cf.func('bool CFBooleanGetValue(void *value)')
  const count = cf.func('long CFArrayGetCount(void *list)')
  const at = cf.func('void *CFArrayGetValueAtIndex(void *list, long index)')
  const find = cf.func('void *CFDictionaryGetValue(void *table, void *key)')
  const createTable = cf.func(
    'void *CFDictionaryCreateMutable(void *allocator, long capacity, void *keys, void *values)'
  )
  const createNumber = cf.func('void *CFNumberCreate(void *allocator, long type, void *number)')
  const setValue = cf.func('void CFDictionarySetValue(void *table, void *key, void *value)')
  const free = cf.func('void CFRelease(void *value)')
  const is = (value: Ref, type: number): boolean => value !== null && Number(typeOf(value)) === type

  const keys = new Map<string, Ref>()
  /** 名前。何度も使うので、作ったものを持っておく。 */
  const key = (name: string): Ref => {
    let found = keys.get(name)
    if (found === undefined) keys.set(name, (found = createText(null, name, UTF8)))
    return found
  }
  const number = (value: Ref): number | null => {
    if (!is(value, types.number)) return null
    const out = Buffer.alloc(8)
    return readNumber(value, FLOAT64, out) ? out.readDoubleLE() : null
  }
  return {
    key,
    number,
    text(value: Ref): string | null {
      if (!is(value, types.text)) return null
      const out = Buffer.alloc(MAX_TEXT)
      return copyText(value, out, out.length, UTF8) ? out.toString('utf8', 0, out.indexOf(0)) : null
    },
    flag: (value: Ref): boolean | null => (is(value, types.flag) ? (readFlag(value) as boolean) : null),
    /** 中の値は、listを片付けるまで使える。 */
    items: (list: Ref): Ref[] =>
      is(list, types.list) ? Array.from({ length: Number(count(list)) }, (_, i) => at(list, i) as Ref) : [],
    /** 中の値は、tableを片付けるまで使える。なければnull。 */
    get: (table: Ref, name: string): Ref => (is(table, types.table) ? find(table, key(name)) : null),
    /** 整数の入った表を作る。 */
    createTable(entries: Record<string, number>): Ref {
      const table = createTable(null, 0, cf.symbol('kCFTypeDictionaryKeyCallBacks', 'void *'), cf.symbol('kCFTypeDictionaryValueCallBacks', 'void *')) as Ref
      for (const [name, value] of Object.entries(entries)) {
        const data = Buffer.alloc(8)
        data.writeBigInt64LE(BigInt(value))
        const made = createNumber(null, INT64, data) as Ref
        setValue(table, key(name), made)
        free(made)
      }
      return table
    },
    release: (value: Ref): void => void (value !== null && free(value))
  }
}

let opened: ReturnType<typeof open> | null = null
export const coreFoundation = (): ReturnType<typeof open> => (opened ??= open())

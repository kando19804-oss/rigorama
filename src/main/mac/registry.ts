import koffi from 'koffi'
import { coreFoundation, framework, type Ref } from './core-foundation'

const PLANE = 'IOService'
/** 自分と、上につながるものを、順に調べる。 */
const SEARCH_ABOVE = 0x1 | 0x2

/** 機器の一覧(I/O Registry)に載っている、1つのもの。 */
export type Entry = number

/** 機器の一覧を読む口。許可は要らず、載っている値を読むだけなので、休止しているディスクも起きない。 */
function open() {
  const kit = koffi.load(framework('IOKit'))
  const cf = coreFoundation()
  const matching = kit.func('void *IOServiceMatching(const char *kind)')
  const findAll = kit.func('int IOServiceGetMatchingServices(uint32 port, void *matching, _Out_ uint32 *iterator)')
  const findChildren = kit.func('int IORegistryEntryGetChildIterator(uint32 entry, const char *plane, _Out_ uint32 *iterator)')
  const next = kit.func('uint32 IOIteratorNext(uint32 iterator)')
  const free = kit.func('int IOObjectRelease(uint32 object)')
  const hold = kit.func('int IOObjectRetain(uint32 object)')
  const copy = kit.func('void *IORegistryEntryCreateCFProperty(uint32 entry, void *key, void *allocator, uint32 options)')
  const search = kit.func(
    'void *IORegistryEntrySearchCFProperty(uint32 entry, const char *plane, void *key, void *allocator, uint32 options)'
  )
  const parentOf = kit.func('int IORegistryEntryGetParentEntry(uint32 entry, const char *plane, _Out_ uint32 *parent)')
  const readId = kit.func('int IORegistryEntryGetRegistryEntryID(uint32 entry, _Out_ uint64 *id)')
  const conforms = kit.func('bool IOObjectConformsTo(uint32 entry, const char *kind)')

  const using = <T>(value: Ref, read: (value: Ref) => T): T => {
    try {
      return read(value)
    } finally {
      cf.release(value)
    }
  }
  /** 見つけたものを、1つずつ読んで片付ける。 */
  const readAll = <T>(iterator: number, read: (entry: Entry) => T): T[] => {
    const results: T[] = []
    try {
      for (let entry = next(iterator) as Entry; entry; entry = next(iterator) as Entry) {
        try {
          results.push(read(entry))
        } finally {
          free(entry)
        }
      }
    } finally {
      free(iterator)
    }
    return results
  }
  return {
    /** その種類のものを、1つずつ読む。渡したものは、読み終わると使えない。 */
    each<T>(kind: string, read: (entry: Entry) => T): T[] {
      const iterator = [0]
      // matchingは、呼んだ先が片付ける
      return findAll(0, matching(kind), iterator) === 0 ? readAll(iterator[0]!, read) : []
    },
    /** すぐ下につながるものを、1つずつ読む。 */
    eachBelow<T>(entry: Entry, read: (child: Entry) => T): T[] {
      const iterator = [0]
      return findChildren(entry, PLANE, iterator) === 0 ? readAll(iterator[0]!, read) : []
    },
    /** 値を読む。なければ、readにnullが渡る。 */
    read: <T>(entry: Entry, name: string, read: (value: Ref) => T): T => using(copy(entry, cf.key(name), null, 0), read),
    /** 自分になければ、上につながるものから探して読む。 */
    readAbove: <T>(entry: Entry, name: string, read: (value: Ref) => T): T =>
      using(search(entry, PLANE, cf.key(name), null, SEARCH_ABOVE), read),
    /** 見分けるための番号。つないでいる間は変わらず、使い回されない。 */
    idOf(entry: Entry): number {
      const id = [0]
      readId(entry, id)
      return Number(id[0])
    },
    /** 渡されたものを、読み終わった後も使えるようにする。使い終わったら、返した関数を呼ぶ。 */
    keep(entry: Entry): () => void {
      hold(entry)
      return () => void free(entry)
    },
    isKind: (entry: Entry, kind: string): boolean => conforms(entry, kind) as boolean,
    /** 自分から上へ順に渡し、null以外が返ったところで終わる。 */
    climb<T>(entry: Entry, look: (entry: Entry) => T | null): T | null {
      let at = entry
      try {
        for (;;) {
          const found = look(at)
          if (found !== null) return found
          const parent = [0]
          if (parentOf(at, PLANE, parent) !== 0 || !parent[0]) return null
          if (at !== entry) free(at)
          at = parent[0]
        }
      } finally {
        if (at !== entry) free(at)
      }
    }
  }
}

let opened: ReturnType<typeof open> | null = null
export const registry = (): ReturnType<typeof open> => (opened ??= open())

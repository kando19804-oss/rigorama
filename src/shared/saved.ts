import { DEVICE_KINDS, LAYERS, type DeviceKind, type Layer } from './network'
import { fail, finite, list, oneOf, record, text } from './validate'

/** 本人が直した内容。直していない項目は持たない。 */
export interface DeviceEdit {
  name?: string
  kind?: DeviceKind
  layer?: Layer
  /** 確定した接続先の機器のid。 */
  parent?: string
  position?: { x: number; z: number }
}

/** ネットワーク1つ分の、保存する内容。機器のidで引く。 */
export interface SavedNetwork {
  edits: Record<string, DeviceEdit>
  /** 手で追加した機器のid。名前や種類はeditsに入る。 */
  added: string[]
  /** 「知っている」にした機器のid。 */
  known: string[]
  /** 自動で決めた席。次も同じ場所に出すために覚えておく。 */
  seats: Record<string, Seat>
  /** IPアドレスで見分けている機器が、前に名乗ったホスト名。MACアドレスが分かるOSでは、ない。 */
  clues?: Record<string, string[]>
}

export interface Seat {
  layer: Layer
  seat: number
}

export const emptySaved = (): SavedNetwork => ({ edits: {}, added: [], known: [], seats: {} })

/** 有線と無線を切り替えても同じ家と分かるように、つながっている範囲とルーターのIPで見分ける。 */
export const networkKey = (n: { subnet: string; gateway: string | null }): string =>
  `${n.subnet} ${n.gateway ?? '-'}`

/** 機器のidを付け替える。新しいidで直した項目があれば、そちらを残す。 */
export function renameDevice(saved: SavedNetwork, from: string, to: string): SavedNetwork {
  const { [from]: edit, ...edits } = saved.edits
  const { [from]: seat, ...seats } = saved.seats
  if (edit) edits[to] = { ...edit, ...edits[to] }
  if (seat) seats[to] ??= seat
  const newId = (id: string): string => (id === from ? to : id)
  return {
    edits: Object.fromEntries(
      Object.entries(edits).map(([id, e]) => [
        id,
        e.parent === undefined ? e : { ...e, parent: newId(e.parent) }
      ])
    ),
    added: saved.added,
    known: [...new Set(saved.known.map(newId))],
    seats,
    ...(saved.clues && { clues: saved.clues })
  }
}

const MAX_ENTRIES = 5000

export function parseSaved(input: unknown, at = 'saved'): SavedNetwork {
  const root = record(input, at)
  return {
    edits: mapRecord(root.edits, `${at}.edits`, parseEdit),
    added: ids(root.added, `${at}.added`),
    known: ids(root.known, `${at}.known`),
    seats: mapRecord(root.seats, `${at}.seats`, (v, where) => {
      const s = record(v, where)
      const seat = finite(s.seat, `${where}.seat`)
      if (!Number.isInteger(seat) || seat < 0 || seat > MAX_ENTRIES) fail(where, '席の番号が不正')
      return { layer: oneOf(s.layer, LAYERS, `${where}.layer`), seat }
    }),
    ...(root.clues !== undefined && {
      clues: mapRecord(root.clues, `${at}.clues`, (v, where) => ids(v, where))
    })
  }
}

function parseEdit(input: unknown, at: string): DeviceEdit {
  const e = record(input, at)
  const edit: DeviceEdit = {}
  if (e.name !== undefined) edit.name = text(e.name, `${at}.name`)
  if (e.kind !== undefined) edit.kind = oneOf(e.kind, DEVICE_KINDS, `${at}.kind`)
  if (e.layer !== undefined) edit.layer = oneOf(e.layer, LAYERS, `${at}.layer`)
  if (e.parent !== undefined) edit.parent = text(e.parent, `${at}.parent`)
  if (e.position !== undefined) {
    const p = record(e.position, `${at}.position`)
    edit.position = { x: finite(p.x, `${at}.position.x`), z: finite(p.z, `${at}.position.z`) }
  }
  return edit
}

function ids(input: unknown, at: string): string[] {
  const values = list(input, at)
  if (values.length > MAX_ENTRIES) fail(at, '多すぎる')
  return [...new Set(values.map((v, i) => text(v, `${at}[${i}]`)))]
}

function mapRecord<T>(
  input: unknown,
  at: string,
  parse: (value: unknown, at: string) => T
): Record<string, T> {
  const entries = Object.entries(record(input, at))
  if (entries.length > MAX_ENTRIES) fail(at, '多すぎる')
  return Object.fromEntries(
    entries.map(([key, value]) => [text(key, at), parse(value, `${at}.${key}`)])
  )
}

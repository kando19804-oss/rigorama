import { renameDevice, type SavedNetwork } from './saved'
import type { ScannedDevice } from './scan-result'

/** MACアドレスが分からず、IPアドレスで見分けている機器のid。 */
const isByAddress = (id: string): boolean => id.startsWith('ip:')
/** 今はどのIPにいるか分からない機器を、また見つかるまで覚えておくid。 */
const awayId = (name: string): string => `away:${name}`
/** どの機器も名乗りうるので、手がかりにならない名前。 */
const COMMON = /^(localhost|android|unknown|espressif)(\.|$)/i

type Seen = Pick<ScannedDevice, 'id' | 'hostnames'>
/** idを付け替えた記録。図の席も、同じ順に付け替える。 */
export type Move = readonly [from: string, to: string]

/**
 * IPアドレスで見分けている機器の、直した内容と印を、機器が名乗ったホスト名を手がかりに、正しい機器へ付け直す。
 * ルーターがアドレスを配り直すと、同じIPに別の機器が来ることがあり、そのままだと、別の機器に名前が付いてしまう。
 * 名乗らない機器は、IPが同じなら同じ機器と見なす。
 */
export function followDevices(saved: SavedNetwork, devices: readonly Seen[]): { saved: SavedNetwork; moves: Move[] } {
  const counts = new Map<string, number>()
  for (const name of devices.flatMap((d) => d.hostnames)) counts.set(name, (counts.get(name) ?? 0) + 1)
  // いくつもの機器が同じ名前を名乗っていたら、見分けられない
  const named = devices
    .filter(({ id }) => isByAddress(id))
    .map(({ id, hostnames }) => ({ id, names: hostnames.filter((n) => !COMMON.test(n) && counts.get(n) === 1) }))
    .filter(({ names }) => names.length > 0)

  let next = saved
  let clues = { ...saved.clues }
  const moves: Move[] = []
  const move = (from: string, to: string): void => {
    next = renameDevice(next, from, to)
    const { [from]: names, ...rest } = clues
    clues = names ? { ...rest, [to]: names } : rest
    moves.push([from, to])
  }
  const shares = (a: readonly string[] = [], b: readonly string[]): boolean => a.some((name) => b.includes(name))

  // 先に、別の機器が来た所を空ける。2台が入れ替わっていることもある
  for (const { id, names } of named) {
    const before = clues[id]
    if (before && !shares(before, names)) move(id, awayId(before[0]!))
  }
  for (const { id, names } of named) {
    const old = Object.keys(clues).find((key) => key !== id && shares(clues[key], names))
    if (old) move(old, id)
    clues[id] = names
  }
  // 今いる機器と、直したか「知っている」にした機器の分だけを残す。来客の端末などで、増え続けないようにする
  const kept = new Set([...devices.map(({ id }) => id), ...Object.keys(next.edits), ...next.known])
  clues = Object.fromEntries(Object.entries(clues).filter(([id]) => kept.has(id)))
  return { saved: { ...next, clues }, moves }
}

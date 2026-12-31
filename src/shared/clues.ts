import { renameDevice, type SavedNetwork } from './saved'
import type { ScannedDevice } from './scan-result'

/** MACアドレスが分からず、IPアドレスで見分けている機器のid。 */
const isByAddress = (id: string): boolean => id.startsWith('ip:')
/** 今はどのIPにいるか分からない機器を、また見つかるまで覚えておくid。 */
const awayId = (name: string): string => `away:${name}`
/** 初めから付いている、ほかの機器も名乗りうる名前。手がかりにしない。後ろの番号は、重なったときに付くもの。 */
const COMMON =
  /^(localhost|unknown|android.*|espressif|iphone|ipad|ipod|macbook(-?(air|pro|neo))?|imac|mac(-?(mini|studio|pro))?|apple-?tv|homepod|watch|printer|router|openwrt|raspberrypi|ubuntu|debian)(-\d+)?$/

/** 1台について覚えておく名前の数。 */
const MAX_NAMES = 8

type Seen = Pick<ScannedDevice, 'id' | 'hostnames'>
/** idを付け替えた記録。図の席も、同じ順に付け替える。 */
export type Move = readonly [from: string, to: string]

/**
 * IPアドレスで見分けている機器の、直した内容と印を、機器が名乗ったホスト名を手がかりに、正しい機器へ付け直す。
 * ルーターがアドレスを配り直すと、同じIPに別の機器が来ることがあり、そのままだと、別の機器に名前が付いてしまう。
 * 名乗らない機器は、IPが同じなら同じ機器と見なす。
 * 途中の一覧では、同じ名前の機器がほかにいるかが分からないので、調べ終わってから呼ぶ。
 */
export function followDevices(saved: SavedNetwork, devices: readonly Seen[]): { saved: SavedNetwork; moves: Move[] } {
  // 同じ機器でも、名乗る仕組みによって、「NAS」「nas.local」「nas.lan」のように書き方が違う
  const namesOf = ({ hostnames }: Seen): string[] => [...new Set(hostnames.map((name) => name.toLowerCase().split('.')[0]!))]
  const counts = new Map<string, number>()
  for (const name of devices.flatMap(namesOf)) counts.set(name, (counts.get(name) ?? 0) + 1)
  // allは名乗った名前のすべてで、同じIPにいるのが前と同じ機器かを確かめるのに使う。
  // ownは、ほかの機器が名乗らない名前で、別のIPに移った機器を追いかけるのに使う
  const present = devices
    .filter(({ id }) => isByAddress(id))
    .map((device) => ({ id: device.id, all: namesOf(device) }))
    .map(({ id, all }) => ({ id, all, own: all.filter((name) => !COMMON.test(name) && counts.get(name) === 1) }))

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
  const isSaved = (id: string): boolean => id in next.edits || next.known.includes(id)

  // 先に、別の機器が来た所を空ける。2台が入れ替わっていることもある
  for (const { id, all } of present) {
    const before = clues[id]
    if (before && all.length && !shares(before, all)) move(id, awayId(before.find((name) => !COMMON.test(name)) ?? id))
  }
  for (const { id, all, own } of present) {
    const old = own.length ? Object.keys(clues).find((key) => key !== id && shares(clues[key], own)) : undefined
    if (old) {
      // 名乗らない機器の分が残っていれば、混ざらないように分けておく
      if (!clues[id] && isSaved(id)) move(id, awayId(id))
      move(old, id)
    } else if (!own.length && !isSaved(id) && isSaved(awayId(id))) {
      move(awayId(id), id) // 名乗る機器が使っていたIPに、前の機器が戻った
    }
    // 今回は一部の名前しか届いていないこともあるので、前の分も残す
    if (all.length) clues[id] = [...new Set([...all, ...(clues[id] ?? [])])].slice(0, MAX_NAMES)
  }
  // 今いる機器と、本人が決めたことに関わる機器の分だけを残す。来客の端末などで、増え続けないようにする
  const parents = Object.values(next.edits).flatMap(({ parent }) => parent ?? [])
  const kept = new Set([...devices.map(({ id }) => id), ...Object.keys(next.edits), ...next.known, ...parents])
  clues = Object.fromEntries(Object.entries(clues).filter(([id]) => kept.has(id)))
  return { saved: { ...next, clues }, moves }
}

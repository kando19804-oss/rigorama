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
  // いくつもの機器が同じ名前を名乗っていたら、見分けられない
  const named = devices
    .filter(({ id }) => isByAddress(id))
    .map((device) => ({ id: device.id, names: namesOf(device).filter((n) => !COMMON.test(n) && counts.get(n) === 1) }))
    .filter(({ names }) => names.length > 0)
  const silent = devices.filter((device) => isByAddress(device.id) && !namesOf(device).length)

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
  for (const { id, names } of named) {
    const before = clues[id]
    if (before && !shares(before, names)) move(id, awayId(before[0]!))
  }
  for (const { id, names } of named) {
    const old = Object.keys(clues).find((key) => key !== id && shares(clues[key], names))
    if (old) {
      // 名乗らない機器の分が残っていれば、混ざらないように分けておく
      if (!clues[id] && isSaved(id)) move(id, awayId(id))
      move(old, id)
    }
    // 今回は一部の名前しか届いていないこともあるので、前の分も残す
    clues[id] = [...new Set([...names, ...(clues[id] ?? [])])].slice(0, MAX_NAMES)
  }
  // 名乗る機器が使っていたIPに、名乗らない機器が戻ったら、分けておいた分も戻す
  for (const { id } of silent) if (!clues[id] && !isSaved(id) && isSaved(awayId(id))) move(awayId(id), id)
  // 今いる機器と、本人が決めたことに関わる機器の分だけを残す。来客の端末などで、増え続けないようにする
  const parents = Object.values(next.edits).flatMap(({ parent }) => parent ?? [])
  const kept = new Set([...devices.map(({ id }) => id), ...Object.keys(next.edits), ...next.known, ...parents])
  clues = Object.fromEntries(Object.entries(clues).filter(([id]) => kept.has(id)))
  return { saved: { ...next, clues }, moves }
}

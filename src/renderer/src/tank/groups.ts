import type { ProcessStatus } from '../../../shared/processes'

/** 泳ぐ魚の数の目安。 */
export const MAX_FISH = 100

export const appKey = ({ kind, name }: ProcessStatus): string => `${kind} ${name.toLowerCase()}`

/**
 * どのプロセスを1匹にするか。ふつうは1つを1匹とし、エビはアプリごとに1匹にする。
 * 泳ぐ魚が多すぎたら、メモリの少ないものから順に、同じアプリの1匹にまとめる。1つしかないアプリは残る。
 * メモリは増え減りするので、見つけたときの大きさ(firstMemory)で決め、まとめ方がころころ変わらないようにする。
 */
export function groupProcesses(
  processes: readonly ProcessStatus[],
  firstMemory: (process: ProcessStatus) => number,
  limit = MAX_FISH
): Map<string, ProcessStatus[]> {
  const swimmers = processes.filter((p) => p.kind !== 'shrimp')
  const counts = new Map<string, number>()
  for (const p of swimmers) counts.set(appKey(p), (counts.get(appKey(p)) ?? 0) + 1)

  const bundled = new Map<string, Set<number>>()
  let over = swimmers.length - limit
  for (const p of swimmers.sort((a, b) => firstMemory(a) - firstMemory(b) || a.id - b.id)) {
    if (over <= 0) break
    const app = appKey(p)
    if (counts.get(app)! < 2) continue
    const bundle = bundled.get(app) ?? new Set()
    bundled.set(app, bundle.add(p.id))
    if (bundle.size > 1) over--
  }

  const groups = new Map<string, ProcessStatus[]>()
  for (const p of processes) {
    const app = appKey(p)
    const bundle = bundled.get(app)
    const together = p.kind === 'shrimp' || (bundle !== undefined && bundle.size > 1 && bundle.has(p.id))
    const key = together ? `=${app}` : `#${p.id}`
    const group = groups.get(key)
    if (group) group.push(p)
    else groups.set(key, [p])
  }
  return groups
}

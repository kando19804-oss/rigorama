import { onMac } from './os'

/**
 * 壁紙で描く、裏方(エビやキノコ)の数の上限。macOSの裏方は600種類ほどもあり、すべて描くと、
 * ずっと映しておく壁紙には重い。壁紙では押して選べないので、減らしても困らない。
 */
const WALL_LIMIT = 150
export const backLimit = (isWall: boolean): number => (onMac && isWall ? WALL_LIMIT : Infinity)

interface Dweller {
  key: string
  /** 知らせることがあるときの、目立たせる強さ。 */
  alarm: number
}

/**
 * 裏方が多すぎるときに、描くものを選ぶ。大きいものから選び、一度選んだら、いなくなるまで替えない。
 * 知らせることのあるものは、上限を超えても描く。
 */
export class Crowd<T extends Dweller> {
  private chosen = new Set<string>()

  constructor(
    private readonly most: number,
    private readonly sizeOf: (item: T) => number
  ) {}

  pick(items: ReadonlyMap<string, T>): T[] {
    const all = [...items.values()]
    if (all.length <= this.most) return all
    const kept = new Set([...this.chosen].filter((key) => items.has(key)))
    if (kept.size < this.most) {
      const rest = all.filter(({ key }) => !kept.has(key)).sort((a, b) => this.sizeOf(b) - this.sizeOf(a))
      for (const { key } of rest.slice(0, this.most - kept.size)) kept.add(key)
    }
    this.chosen = kept
    return all.filter(({ key, alarm }) => kept.has(key) || alarm > 0)
  }
}

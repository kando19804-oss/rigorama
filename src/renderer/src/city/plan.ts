import type { CityBlock } from '../../../shared/city'

/** 島の中心から端までの長さ。どのドライブでも同じ。 */
export const ISLAND_HALF = 4.2
/** 街区の間の道路の幅。街区が小さいときは狭くする。 */
export const ROAD = 0.3
const MAX_ROAD_SHARE = 0.35
/** 空のドライブでも、街の広さを0にしない。 */
const MIN_CITY_SHARE = 0.01

/** x、zは中心。 */
export interface Area {
  x: number
  z: number
  width: number
  depth: number
}

/** ビルを1棟建てる敷地。 */
export interface Plot extends Area {
  /** 建っているビルの番号。空いていればnull。 */
  building: number | null
}

export interface PlacedBlock extends Area {
  block: CityBlock
  plots: Plot[]
}

/** 街の一辺の長さ。使用量の割合に合わせ、残りの周りを空き地にする。 */
export const citySide = (usedShare: number): number =>
  ISLAND_HALF * 2 * Math.sqrt(Math.max(MIN_CITY_SHARE, Math.min(1, usedShare)))

/** 敷地を分け合うときに、高いビルの敷地をどれだけ残すか。 */
const HEIGHT_WEIGHT = 4

/** 敷地の数。Usersは、中のフォルダーが少なくても大きくなりやすいので、多めに取る。 */
function plotCount({ name, folders, root }: CityBlock): number {
  const extra = root ? 2 : name.toLowerCase() === 'users' ? 16 : 0
  return Math.max(1, Math.round(2.4 * Math.sqrt(folders)) + extra)
}

/** 街区の場所と広さを決める。後から動かさないので、大きさが分かる前に、フォルダーの数だけで決める。 */
export function planBlocks(blocks: readonly CityBlock[], side: number): PlacedBlock[] {
  const placed: PlacedBlock[] = []
  const wanted = blocks
    .map((block) => ({ block, share: plotCount(block) }))
    .sort((a, b) => b.share - a.share)
  pave(wanted, { x: 0, z: 0, width: side, depth: side }, ({ block, share }, area) => {
    const inner = {
      ...area,
      width: area.width - Math.min(ROAD, area.width * MAX_ROAD_SHARE),
      depth: area.depth - Math.min(ROAD, area.depth * MAX_ROAD_SHARE)
    }
    placed.push({ ...inner, block, plots: dividePlots(inner, share) })
  })
  return placed
}

/** 面積の割合に合わせた四角形を、なるべく正方形に近い形で敷き詰める。大きい順に渡すこと。 */
function pave<T extends { share: number }>(
  items: readonly T[],
  area: Area,
  place: (item: T, area: Area) => void
): void {
  let rest = items
  let [left, top, width, depth] = [
    area.x - area.width / 2,
    area.z - area.depth / 2,
    area.width,
    area.depth
  ]
  while (rest.length) {
    const scale = (width * depth) / rest.reduce((sum, i) => sum + i.share, 0)
    const short = Math.min(width, depth)
    // 短い辺に沿って並べる。縦横比が悪くなる手前まで、同じ列に足していく
    let count = 0
    let sum = 0
    let best = Infinity
    let thickness = 0
    for (const { share } of rest) {
      const nextSum = sum + share
      const across = (nextSum * scale) / short
      const longest = (rest[0]!.share * scale) / across
      const shortest = (share * scale) / across
      const worst = Math.max(longest / across, across / longest, shortest / across, across / shortest)
      if (worst > best) break
      count++
      sum = nextSum
      best = worst
      thickness = across
    }
    let along = 0
    for (const item of rest.slice(0, count)) {
      const length = (item.share * scale) / thickness
      const [w, d] = width >= depth ? [thickness, length] : [length, thickness]
      const [x, z] = width >= depth ? [left, top + along] : [left + along, top]
      place(item, { x: x + w / 2, z: z + d / 2, width: w, depth: d })
      along += length
    }
    if (width >= depth) {
      left += thickness
      width -= thickness
    } else {
      top += thickness
      depth -= thickness
    }
    rest = rest.slice(count)
  }
}

function dividePlots(area: Area, count: number): Plot[] {
  const columns = Math.max(1, Math.round(Math.sqrt((count * area.width) / area.depth)))
  const rows = Math.max(1, Math.ceil(count / columns))
  const [width, depth] = [area.width / columns, area.depth / rows]
  return Array.from({ length: columns * rows }, (_, i) => ({
    x: area.x - area.width / 2 + ((i % columns) + 0.5) * width,
    z: area.z - area.depth / 2 + (Math.floor(i / columns) + 0.5) * depth,
    width,
    depth,
    building: null
  }))
}

/**
 * ビルを建てる敷地を取る。nearに近い空き地を使い、farなら遠い所から使う。
 * 空き地がなければ、低いビルの広い敷地を、半分ずつ分け合う。
 */
export function takePlot(
  block: PlacedBlock,
  building: number,
  near: Area | null,
  far: boolean,
  heightOf: (building: number) => number
): Plot {
  const from = near ?? block
  const distance = (p: Plot): number => Math.hypot(p.x - from.x, p.z - from.z)
  let plot: Plot | null = null
  for (const p of block.plots) {
    if (p.building !== null) continue
    if (!plot || (far ? distance(p) > distance(plot) : distance(p) < distance(plot))) plot = p
  }
  plot ??= sharePlot(block, heightOf)
  plot.building = building
  return plot
}

function sharePlot(block: PlacedBlock, heightOf: (building: number) => number): Plot {
  // 低さだけで選ぶと、同じ敷地ばかりが細くなり、見えなくなる。広さも合わせて比べる
  const room = (p: Plot): number =>
    (p.width * p.depth) / (1 + HEIGHT_WEIGHT * heightOf(p.building!))
  const low = block.plots.reduce((a, b) => (room(b) > room(a) ? b : a))
  const half = { ...low }
  if (low.width >= low.depth) {
    low.width = half.width = low.width / 2
    half.x += low.width / 2
    low.x -= low.width / 2
  } else {
    low.depth = half.depth = low.depth / 2
    half.z += low.depth / 2
    low.z -= low.depth / 2
  }
  block.plots.push(half)
  return half
}

import { afterEach, describe, expect, it, vi } from 'vitest'
import { CityModel } from '../src/renderer/src/city/model'
import { CityNames } from '../src/renderer/src/city/names'
import { citySide, ISLAND_HALF, planBlocks, takePlot, type Area } from '../src/renderer/src/city/plan'
import { genreTotals } from '../src/renderer/src/city/genres'
import { SampleWalk } from '../src/renderer/src/city/sample'
import { CityView } from '../src/renderer/src/city/view'
import type { CityBlock, CityBuilding, CityUpdate } from '../src/shared/city'
import { GENRES } from '../src/shared/city-genre'

const GB = 2 ** 30
const block = (id: number, folders: number, name = `block ${id}`): CityBlock => ({ id, name, root: false, folders, locked: false })
const building = (id: number, size: number, extra: Partial<CityBuilding> = {}): CityBuilding => ({
  id,
  block: 0,
  kind: 'folder',
  name: `folder ${id}`,
  size,
  files: 1,
  newest: 0,
  largest: [],
  near: null,
  genre: null,
  ...extra
})
const update = (buildings: CityBuilding[], extra: Partial<CityUpdate> = {}): CityUpdate => ({
  run: 1,
  state: 'scanning',
  size: buildings.reduce((sum, b) => sum + b.size, 0),
  files: buildings.length,
  blocks: [block(0, 40), block(1, 9)],
  buildings,
  ...extra
})

const edges = ({ x, z, width, depth }: Area): number[] => [x - width / 2, z - depth / 2, x + width / 2, z + depth / 2]
function expectApart(areas: readonly Area[], half: number): void {
  const E = 1e-9
  const all = areas.map(edges) as [number, number, number, number][]
  for (const [left, top, right, bottom] of all) {
    expect(right).toBeGreaterThan(left)
    expect(bottom).toBeGreaterThan(top)
    expect(Math.min(left, top)).toBeGreaterThanOrEqual(-half - E)
    expect(Math.max(right, bottom)).toBeLessThanOrEqual(half + E)
  }
  const sorted = all.sort((a, b) => a[0] - b[0])
  let overlaps = 0
  sorted.forEach((a, i) => {
    for (let j = i + 1; j < sorted.length && sorted[j]![0] < a[2] - E; j++) {
      const b = sorted[j]!
      if (b[1] < a[3] - E && b[3] > a[1] + E) overlaps++
    }
  })
  expect(overlaps).toBe(0)
}

describe('街の配置', () => {
  it.each([
    ['空のドライブ', []],
    ['フォルダー1つだけ', [0]],
    ['ふつうのドライブ', [84, 51, 37, 4, 58, 2, 0, 0, 6, 3]],
    ['偏ったドライブ', [5000, 1, 0, 0]],
    ['数千のフォルダー', Array.from({ length: 3000 }, (_, i) => (i * 7) % 50)]
  ])('%sでも、街区と敷地が重ならず、街からはみ出さない', (_, folders) => {
    for (const share of [0, 0.03, 0.5, 1]) {
      const side = citySide(share)
      expect(side).toBeLessThanOrEqual(ISLAND_HALF * 2)
      const placed = planBlocks(folders.map((n, i) => block(i, n)), side)
      expect(placed).toHaveLength(folders.length)
      expectApart(placed, side / 2)
      for (const p of placed.slice(0, 20)) expectApart(p.plots, side / 2)
    }
  })

  it('Usersは、フォルダーが少なくても広くする', () => {
    const placed = planBlocks([block(0, 4, 'Users'), block(1, 4)], 8)
    const size = (id: number): number => {
      const { width, depth } = placed.find((p) => p.block.id === id)!
      return width * depth
    }
    expect(size(0)).toBeGreaterThan(size(1) * 3)
  })

  it('敷地が足りなくなっても、重ならないように分け合う。背の高いビルの敷地は狭くしない', () => {
    const [placed] = planBlocks([block(0, 4)], 4)
    const tall = takePlot(placed!, 0, null, false, () => 0)
    const before = { ...tall }
    for (let id = 1; id < 30; id++) takePlot(placed!, id, null, false, (other) => (other === 0 ? 5 : 0.1))
    expect(new Set(placed!.plots.map((p) => p.building)).size).toBe(placed!.plots.length)
    expectApart(placed!.plots, 2)
    expect(tall).toEqual(before)
  })

  it('敷地を分け合い続けても、一部だけが見えないほど細くならない', () => {
    for (const heights of [() => 0.5, (id: number) => (id % 5 ? 0.5 : 0.05)]) {
      const [placed] = planBlocks([block(0, 4)], 4)
      for (let id = 0; id < 80; id++) takePlot(placed!, id, null, false, heights)
      const areas = placed!.plots.map((p) => p.width * p.depth)
      expect(Math.max(...areas) / Math.min(...areas)).toBeLessThanOrEqual(8)
    }
  })
})

describe('街の動き', () => {
  const drive = { name: 'C:', used: 100 * GB, total: 200 * GB }
  const run = (model: CityModel, seconds: number): void => {
    for (let i = 0; i < seconds * 60; i++) model.step(1 / 60)
  }

  it('たくさん見つかっても1棟ずつ生やし、6秒ほどで出しきる', () => {
    const model = new CityModel(drive)
    model.receive(update(Array.from({ length: 300 }, (_, i) => building(i, GB / 4))))
    run(model, 1.5)
    expect(model.towers.length).toBeGreaterThan(0)
    expect(model.towers.length).toBeLessThan(20)
    run(model, 6.2)
    expect(model.towers).toHaveLength(300)
    expect(model.waiting).toBe(0)
  })

  it('見つかり続けている間も、たまった分を遅らせない', () => {
    const model = new CityModel(drive)
    const found = Array.from({ length: 300 }, (_, i) => building(i, GB / 4))
    for (let i = 0; i < 9 * 7; i++) {
      model.receive(update([...found, ...Array.from({ length: i }, (_, j) => building(1000 + j, GB / 4))]))
      run(model, 0.15)
    }
    expect(model.waiting).toBeLessThan(5)
  })

  it('長い走査の終わりごろに、動きを減らす設定に変えても、できあがった高さになる', () => {
    const model = new CityModel(drive)
    model.receive(update([building(1, GB)]))
    run(model, 90)
    model.receive(update([building(1, GB), building(2, GB)], { state: 'done' }))
    run(model, 0.2)
    model.stepStill()
    for (const t of model.towers) expect(model.shownHeight(t)).toBeCloseTo(model.heightOf(GB))
  })

  it('柵と「その他」は、ビルの後に出す', () => {
    const model = new CityModel(drive)
    const kinds = ['rest', 'locked', 'folder', 'locked', 'file'] as const
    model.receive(update(kinds.map((kind, i) => building(i, GB, { kind }))))
    run(model, 3)
    expect(model.towers.map((t) => t.building.kind)).toEqual(['folder', 'file', 'locked', 'locked', 'rest'])
  })

  it('1棟目は、街区が決まってから1秒以内に生える', () => {
    const model = new CityModel(drive)
    run(model, 2)
    expect(model.towers).toHaveLength(0)
    model.receive(update([building(1, GB)]))
    run(model, 1)
    expect(model.towers).toHaveLength(1)
  })

  it('大きくなっても、分かれても、生えたビルは動かない', () => {
    const model = new CityModel(drive)
    model.receive(update(Array.from({ length: 12 }, (_, i) => building(i, GB)), { blocks: [block(0, 100)] }))
    run(model, 4)
    const places = model.towers.map((t) => ({ ...t.plot }))
    const more = Array.from({ length: 10 }, (_, i) => building(100 + i, 2 * GB, { near: 3 }))
    model.receive(update([...Array.from({ length: 12 }, (_, i) => building(i, (i + 1) * GB)), ...more]))
    run(model, 4)
    expect(model.towers).toHaveLength(22)
    expect(model.towers.slice(0, 12).map((t) => ({ ...t.plot }))).toEqual(places)
    expect(model.towers.find((t) => t.building.id === 3)!.splitAt).not.toBeNull()
  })

  it('敷地が足りなくなると、低いビルがなめらかに半分になる', () => {
    const model = new CityModel(drive)
    const found = (n: number): CityBuilding[] => Array.from({ length: n }, (_, i) => building(i, (i + 1) * GB))
    const small = { blocks: [block(0, 1)] }
    model.receive(update(found(1), small))
    run(model, 3)
    const [first] = model.towers
    const width = first!.area.width
    model.receive(update(found(2), small))
    while (model.towers.length < 2) model.step(1 / 60)
    expect(first!.area.width).toBeGreaterThan(width * 0.8)
    run(model, 2)
    expectApart(model.towers.map((t) => t.area), ISLAND_HALF)
  })

  it('高さは容量の平方根に比例し、終わると使用量に対する割合で決まる', () => {
    const model = new CityModel(drive)
    model.receive(update([building(1, 4 * GB), building(2, GB)], { state: 'done' }))
    run(model, 8)
    const [a, b] = [1, 2].map((id) => model.towers.find((t) => t.building.id === id)!.height)
    expect(a! / b!).toBeCloseTo(2, 2)
    expect(model.settledAt).not.toBeNull()
    expect(model.size).toBe(5 * GB)
  })

  it('やめたら、見つかっている分をすぐに出し、その後に届いたものは使わない', () => {
    const model = new CityModel(drive)
    const found = Array.from({ length: 80 }, (_, i) => building(i, GB))
    model.receive(update(found))
    run(model, 2)
    model.stop()
    model.receive(update([...found, building(999, 50 * GB)], { state: 'done' }))
    run(model, 1.2)
    expect(model.waiting).toBe(0)
    run(model, 2)
    expect(model.state).toBe('stopped')
    expect(model.towers).toHaveLength(80)
    expect(model.settledAt).not.toBeNull()
  })

  it('街区が決まる前にやめても、終われる', () => {
    const model = new CityModel(drive)
    model.stop()
    run(model, 2)
    expect(model.settledAt).not.toBeNull()
  })

  it('動きを減らす設定では、走査の間は街を出さず、終わったらできあがった街を出す', () => {
    const model = new CityModel(drive)
    const found = Array.from({ length: 50 }, (_, i) => building(i, GB))
    model.receive(update(found))
    model.stepStill()
    expect(model.towers).toHaveLength(0)
    expect(model.size).toBe(50 * GB)
    model.receive(update(found, { state: 'done' }))
    model.stepStill()
    expect(model.towers).toHaveLength(50)
    for (const t of model.towers) expect(model.shownHeight(t)).toBeCloseTo(model.heightOf(GB))
    expect(model.settledAt).not.toBeNull()
  })
})

describe('ビルの種類', () => {
  const kind = (name: (typeof GENRES)[number]) => ({ genre: { name, share: 0.8 } })

  it('途中で種類が変わったら、屋上を光らせる', () => {
    const model = new CityModel({ name: 'C:', used: 100 * GB, total: 200 * GB })
    model.receive(update([building(1, 30 * GB)]))
    for (let i = 0; i < 600; i++) model.step(1 / 60)
    expect(model.towers[0]!.heat).toBeLessThan(0.01)
    model.receive(update([building(1, 30 * GB, kind('music'))]))
    expect(model.towers[0]!.heat).toBe(1)
    for (let i = 0; i < 600; i++) model.step(1 / 60)
    model.receive(update([building(1, 30 * GB, kind('music'))]))
    expect(model.towers[0]!.heat).toBeLessThan(0.01)
  })

  it('建っているビルの容量を、種類ごとに大きい順で合計する', () => {
    const model = new CityModel({ name: 'C:', used: 100 * GB, total: 200 * GB })
    const all = [building(1, GB, kind('music')), building(2, 3 * GB, kind('game')), building(3, 4 * GB, kind('music')), building(4, 9 * GB)]
    model.receive(update(all, { state: 'done' }))
    expect(genreTotals(model.towers)).toEqual([])
    model.stepStill()
    expect(genreTotals(model.towers)).toEqual([{ genre: 'music', size: 5 * GB }, { genre: 'game', size: 3 * GB }])
  })
})

describe('見本の街', () => {
  it.each([['C:', 518], ['D:', 622], ['E:', 1714], ['F:', 957]])('%sは、使用量のほとんどを数えて終わる', (name, used) => {
    const walk = new SampleWalk(name, used * GB, 7)
    let last: CityUpdate | null = null
    for (let i = 0; i < 40 * 60 && last?.state !== 'done'; i++) last = walk.step(1 / 60) ?? last
    expect(last).toMatchObject({ run: 7, state: 'done' })
    expect(last!.size).toBeLessThan(used * GB)
    expect(last!.size).toBeGreaterThan(used * GB * 0.9)
    expect(last!.buildings.reduce((sum, b) => sum + b.size, 0)).toBe(last!.size)
    expect(walk.step(1)).toBeNull()
    expect(new SampleWalk(name, used * GB, 7).step(0, true)!.size).toBe(last!.size)
  })
})

describe('名前を隠す', () => {
  it('どのPCにもある名前だけを残し、ほかは番号に変える', () => {
    const names = new CityNames()
    names.masked = true
    expect(names.block(block(0, 1, 'Windows'))).toBe('Windows')
    expect(names.block(block(1, 1, 'Smith Family'))).toBe('街区 1')
    expect(names.building(building(5, 1, { name: 'smith' }))).toBe('フォルダー 1')
    expect(names.building(building(6, 1, { name: 'invoice', kind: 'files' }))).toBe('フォルダー 2の直下')
    expect(names.building(building(5, 1, { name: 'smith' }))).toBe('フォルダー 1')
    expect(names.building(building(5, 1, { name: 'photos' }))).toBe('フォルダー 3') // 分かれて、中身が変わった
    expect(names.building(building(7, 1, { name: 'secret.vhdx', kind: 'file' }))).toBe('ファイル 1')
    expect(names.building(building(8, 1, { name: 'hiberfil.sys', kind: 'file' }))).toBe('hiberfil.sys')
    expect(names.item('smith.mp4', 1)).toBe('中のもの 2')
  })
})

describe('街の図', () => {
  afterEach(() => vi.unstubAllGlobals())

  /** 書いた文字と、描いた面の数を記録する、にせのcanvas。 */
  function fakeView(names: CityNames) {
    const texts: string[] = []
    let fills = 0
    const gradient = { addColorStop: (at: number) => expect(Number.isFinite(at)).toBe(true) }
    const finite = (...values: number[]): void => values.forEach((v) => expect(Number.isFinite(v)).toBe(true))
    const g = new Proxy({ globalAlpha: 1 } as Record<string, unknown>, {
      get: (target, key: string) => {
        if (key in target) return target[key]
        if (key === 'measureText') return (text: string) => ({ width: text.length * 8 })
        if (key === 'fillText') return (text: string) => texts.push(text)
        if (key.startsWith('create')) return (...values: number[]) => (finite(...values), gradient)
        if (key === 'fill') return () => fills++
        if (key === 'moveTo' || key === 'lineTo') return finite
        return () => {}
      }
    })
    const canvas = { getContext: () => g }
    vi.stubGlobal('document', { createElement: () => canvas })
    return { view: new CityView(canvas as unknown as HTMLCanvasElement, names), texts, fills: () => fills }
  }

  it('どの向きからでも描け、隠している間は、隠すべき名前をどこにも書かない', () => {
    const names = new CityNames()
    const { view, texts, fills } = fakeView(names)
    const model = new CityModel({ name: 'C:', used: 518 * GB, total: 930 * GB })
    const walk = new SampleWalk('C:', 518 * GB, 1)
    view.resize(1280, 800, 1)
    for (let i = 0; i < 26 * 30; i++) {
      const next = walk.step(1 / 30)
      if (next) model.receive(next)
      model.step(1 / 30)
      if (i % 40) continue
      view.camera.yaw = i / 60
      view.draw(model, 1, false)
    }
    expect(model.settledAt).not.toBeNull()
    expect(fills()).toBeGreaterThan(1000)
    expect(texts).toContain('星海オデッセイ')
    expect(texts).toContain('Users')

    texts.length = 0
    names.masked = true
    for (let yaw = 0; yaw < 6.3; yaw += 0.3) {
      view.camera.yaw = yaw
      view.draw(model, 1, true)
    }
    expect(texts).toContain('Users')
    const allowed = /^(Users|Windows|Program Files( \(x86\))?|ProgramData|ドライブ直下|\$Recycle\.Bin|PerfLogs|System Volume Information|Recovery|System32|WinSxS|Installer|SoftwareDistribution|AppData|Common Files|Microsoft|WindowsApps|Package Cache|hiberfil\.sys|pagefile\.sys|(フォルダー|街区) \d+|空き .+|[\d.]+ (KB|MB|GB))$/
    expect([...new Set(texts)].filter((text) => !allowed.test(text))).toEqual([])
  })

  it('どの種類のビルも、低くても高くても、どの向きからでも描ける', () => {
    const { view, fills } = fakeView(new CityNames())
    view.resize(1280, 800, 1)
    const model = new CityModel({ name: 'C:', used: 100 * GB, total: 200 * GB })
    const all = GENRES.flatMap((name, i) =>
      [0.001, 0.05, 2, 30].map((gb, j) => building(i * 4 + j, gb * GB, { block: j % 2, genre: { name, share: 1 } }))
    )
    model.receive(update(all, { state: 'done' }))
    for (let i = 0; i < 400; i++) {
      model.step(1 / 30)
      if (i % 5) continue
      view.camera.yaw = i / 60
      view.selectedId = i % 3 ? null : i % all.length
      view.draw(model, 1, false)
    }
    model.stepStill()
    view.draw(model, 1, true)
    expect(model.towers).toHaveLength(all.length)
    expect(fills()).toBeGreaterThan(1000)
  })

  it('カジノは、ビルより広い看板を押しても選べる', () => {
    const { view } = fakeView(new CityNames())
    const model = new CityModel({ name: 'C:', used: 10 * GB, total: 11 * GB })
    model.receive(update([building(1, 5 * GB, { genre: { name: 'game', share: 1 } })], { state: 'done' }))
    model.stepStill()
    view.resize(1280, 800, 1)
    view.draw(model, 1, true)
    const [tower] = model.towers
    const [x, y] = view.camera.project([tower!.area.x, tower!.height, tower!.area.z])
    const half = tower!.area.width * 0.38 * view.camera.scale
    const reach = [...Array(400).keys()].filter((dx) => view.buildingAt(x + dx, y - 40) === 1).length
    expect(reach).toBeGreaterThan(half * 1.2)
  })

  it('ビルを押すと、手前のビルを選ぶ。何もない場所では選ばない', () => {
    const { view } = fakeView(new CityNames())
    const model = new CityModel({ name: 'C:', used: 10 * GB, total: 20 * GB })
    model.receive(update([building(1, 5 * GB)], { state: 'done' }))
    model.stepStill()
    view.resize(1280, 800, 1)
    view.draw(model, 1, true)
    const { plot } = model.towers[0]!
    const [x, y] = view.camera.project([plot.x, 1, plot.z])
    expect(view.buildingAt(x, y)).toBe(1)
    expect(view.buildingAt(5, 5)).toBeNull()
  })
})

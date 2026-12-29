import { afterEach, describe, expect, it, vi } from 'vitest'
import { SamplePc } from '../src/renderer/src/pc/model'
import { PcView } from '../src/renderer/src/pc/view'
import { DEFAULT_CASE, type CaseConfig } from '../src/shared/pc'

/** 線を引いたいちばん上の位置が、ケースの上の面から、画面の上でどれだけ離れているか(ピクセル)。 */
function reachAboveCase(config: CaseConfig): number {
  const ys: number[] = []
  const g = new Proxy({ globalAlpha: 1 } as Record<string, unknown>, {
    get: (target, key: string) => {
      if (key in target) return target[key]
      if (key === 'measureText') return () => ({ width: 40 })
      if (key.startsWith('create')) return () => ({ addColorStop() {} })
      if (key === 'moveTo' || key === 'lineTo') return (_x: number, y: number) => ys.push(y)
      return () => {}
    }
  })
  const canvas = { getContext: () => g }
  vi.stubGlobal('document', { createElement: () => canvas })
  const view = new PcView(canvas as unknown as HTMLCanvasElement, config)
  view.resize(1280, 800, 1, { top: 84, bottom: 131, right: 310 })
  const pc = new SamplePc()
  for (let i = 0; i < 400; i++) {
    pc.step(0.05, true)
    if (i % 10 === 0) view.draw(pc, 1, true)
  }
  const corners = [-2.2, 2.2].flatMap((x) => [-1.05, 1.05].map((z) => view.camera.project(x, 2.2, z)[1]))
  return Math.min(...corners) - Math.min(...ys)
}

describe('風の流れ', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('上のファンがあれば、上へ抜ける', () => {
    expect(reachAboveCase(DEFAULT_CASE)).toBeGreaterThan(50)
  })

  it.each([
    ['前のラジエーター', { cooler: 'aio-front', topFans: 0, rearFans: 2 }],
    ['空冷', { cooler: 'air', topFans: 0 }],
    ['空冷で、後ろのファンもない', { cooler: 'air', topFans: 0, rearFans: 0 }]
  ] as const)('上のファンがなければ、上へは抜けない(%s)', (_, change) => {
    expect(reachAboveCase({ ...DEFAULT_CASE, ...change })).toBeLessThan(2)
  })
})

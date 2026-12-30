import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { HomeExport } from '../src/renderer/src/export-home'
import { Camera } from '../src/renderer/src/scene/camera'
import { HomeSession } from '../src/renderer/src/session'
import { COPYRIGHT } from '../src/shared/app'
import { KIND_LABELS } from '../src/shared/network'
import { emptySaved, type SavedNetwork } from '../src/shared/saved'
import type { ScannedDevice } from '../src/shared/scan-result'
import { scannedDevice } from './fixtures-scan'

/** 描画命令をすべて記録する、にせのキャンバス。 */
function recordingCanvas() {
  const calls: string[] = []
  const texts: string[] = []
  const context = new Proxy({} as Record<string, unknown>, {
    get: (_target, name) => {
      if (name === 'measureText') return (text: string) => ({ width: text.length * 8 })
      return (...args: unknown[]) => {
        calls.push(`${String(name)}(${args.map((a) => (typeof a === 'object' ? '' : a)).join()})`)
        if (name === 'fillText') texts.push(String(args[0]))
        return { addColorStop: () => {} }
      }
    },
    set: (_target, name, value) => {
      calls.push(`${String(name)}=${typeof value === 'object' ? '' : value}`)
      return true
    }
  })
  const canvas = { width: 0, height: 0, getContext: () => context } as unknown as HTMLCanvasElement
  return { canvas, calls, texts }
}

beforeAll(() => {
  vi.stubGlobal('document', { createElement: () => recordingCanvas().canvas })
})
afterAll(() => {
  vi.unstubAllGlobals()
})

/** 種類や並びは同じで、本人や機器が特定できる情報だけが違う、2つの家。 */
function home(tag: string, subnet: string): { devices: ScannedDevice[]; saved: SavedNetwork } {
  const secret = (n: number, overrides: Partial<ScannedDevice>): ScannedDevice =>
    scannedDevice(n, {
      id: `${tag}-id-${n}`,
      ips: [`${subnet}.${n}`],
      mac: `${tag}-mac-${n}`,
      vendor: `${tag}-vendor-${n}`,
      name: `${tag}-name-${n}`,
      hostnames: [`${tag}-host-${n}`],
      manufacturer: `${tag}-maker-${n}`,
      model: `${tag}-model-${n}`,
      evidence: [`${tag}-evidence-${n}`],
      ...overrides
    })
  return {
    devices: [
      secret(1, { kind: 'router', isGateway: true, confidence: 'high' }),
      secret(2, { kind: 'pc', isSelf: true, confidence: 'high' }),
      secret(3, { kind: 'phone', randomMac: true, vendor: null }),
      secret(4, { kind: 'unknown', name: null }),
      secret(5, { kind: 'printer', confidence: 'medium' })
    ],
    saved: {
      ...emptySaved(),
      added: [`${tag}-added`],
      edits: {
        [`${tag}-id-4`]: { name: `${tag}-長い長い名前`.repeat(3), kind: 'tv' },
        [`${tag}-added`]: { name: `${tag}-switch` }
      }
    }
  }
}

function drawHome(tag: string, subnet: string, masked: boolean) {
  const { devices, saved } = home(tag, subnet)
  const target = { id: '', interfaceName: 'LAN', subnet: '', range: '', narrowed: false, gateway: null }
  const session = new HomeSession(target, saved, () => {}, () => 1)
  session.finish(devices)
  const { canvas, calls, texts } = recordingCanvas()
  const state = {
    model: session.model,
    camera: new Camera(),
    sample: false,
    selfColor: [98, 214, 240] as const
  }
  const still = (time: number, selectedId: string | null): void =>
    new HomeExport({ ...state, time, selectedId }).drawStill(canvas, masked)
  for (const time of [0.5, 1.8, 2.4, 3, 5, 30]) still(time, null)
  still(30, `${tag}-id-3`)
  const drawFrame = new HomeExport({ ...state, time: 0, selectedId: null }).startVideo(canvas, masked)
  for (const time of [0, 2, 4, 9.9]) drawFrame(time)
  return { calls, texts }
}

describe('隠した状態の書き出し', () => {
  it('名前、IP、MAC、メーカー、型番が違っても、描く内容はまったく同じ', () => {
    const [mine, theirs] = [drawHome('佐藤', '192.168.50', true), drawHome('x', '10.0.0', true)]
    expect(mine.calls.length).toBeGreaterThan(1000)
    expect(mine.calls).toEqual(theirs.calls)
  })

  it('決まった言葉だけを書く', () => {
    const kinds = Object.values(KIND_LABELS).join('|')
    const allowed = new RegExp(
      `^(出入口|有線|無線|インターネット|家のつながり|を検出|Rigorama|© 2026 結進舎 — YUISHIN IT Systems & Development|\\d+台|•••\\.•••\\.•\\.•••|(${kinds}) \\d+)$`
    )
    const { texts } = drawHome('佐藤', '192.168.50', true)
    expect(texts.filter((t) => !allowed.test(t))).toEqual([])
    expect(texts).toContain('テレビ 1')
    expect(texts).toEqual(expect.arrayContaining(['Rigorama', COPYRIGHT]))
  })

  it('隠さなければ名前とIPが出る(この確かめ方が効いていることの確認)', () => {
    const { texts } = drawHome('佐藤', '192.168.50', false)
    expect(texts).toContain('佐藤-name-2')
    expect(texts).toContain('192.168.50.2')
  })
})

describe('動画用の時刻', () => {
  it.each([1, 5, 200])('%i台でも、順番を変えずに7秒までに出し終える', (count) => {
    const target = { id: '', interfaceName: 'LAN', subnet: '', range: '', narrowed: false, gateway: null }
    const session = new HomeSession(target, emptySaved(), () => {}, () => 9)
    session.finish(Array.from({ length: count }, (_, i) => scannedDevice(i + 2)))
    const video = session.model.forVideo()
    const byTime = (model: typeof video) =>
      [...model.nodes].sort((a, b) => a.appearAt - b.appearAt).map((n) => n.device.id)
    expect(byTime(video)).toEqual(byTime(session.model))
    expect(Math.max(...video.nodes.map((n) => n.appearAt))).toBeLessThan(7)
    expect(video.isBuilding(9.5)).toBe(false)
  })
})

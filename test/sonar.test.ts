import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CityModel } from '../src/renderer/src/city/model'
import { RingWatch } from '../src/renderer/src/ring-watch'
import { SceneModel } from '../src/renderer/src/scene/model'
import { Sonar } from '../src/renderer/src/sonar'
import type { CityUpdate } from '../src/shared/city'
import { parseViewSettings } from '../src/shared/view'

const calls: string[] = []

/** 鳴らした音と、音の出口の開け閉めを記録する、にせのAudioContext。 */
class FakeAudio {
  currentTime = 0
  sampleRate = 100
  destination = {}
  constructor() {
    calls.push('open')
  }
  private node = (): unknown => {
    const value = { value: 0, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} }
    const node = { gain: value, frequency: value, buffer: null, connect: (to: unknown) => to, start: () => calls.push('start'), stop() {} }
    return node
  }
  createGain = this.node
  createDynamicsCompressor = this.node
  createConvolver = this.node
  createOscillator = this.node
  createBuffer = (_: number, length: number): unknown => ({ getChannelData: () => new Float32Array(length) })
  resume = async (): Promise<void> => void calls.push('resume')
  suspend = async (): Promise<void> => void calls.push('suspend')
  close = async (): Promise<void> => void calls.push('close')
}

describe('ソナーの音', () => {
  beforeEach(() => {
    calls.length = 0
    vi.useFakeTimers()
    vi.stubGlobal('AudioContext', FakeAudio)
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('鳴らし終わったら、音の出口を休ませ、次に鳴らすときに使い直す', () => {
    const sonar = new Sonar(true)
    sonar.ping()
    expect(calls).toEqual(['open', 'resume', 'start', 'start'])
    vi.advanceTimersByTime(3000)
    sonar.ping()
    vi.advanceTimersByTime(3000)
    expect(calls).not.toContain('suspend')
    vi.advanceTimersByTime(1100)
    expect(calls.filter((c) => c === 'suspend')).toHaveLength(1)
    expect(calls.filter((c) => c === 'open')).toHaveLength(1)
  })

  it('先に準備しておくと、鳴らすときに開き直さない。鳴らさないままなら休ませる', () => {
    const sonar = new Sonar(true)
    sonar.prepare()
    expect(calls).toEqual(['open', 'resume'])
    sonar.ping()
    expect(calls.filter((c) => c === 'open')).toHaveLength(1)
    const idle = new Sonar(true)
    idle.prepare()
    vi.advanceTimersByTime(5000)
    expect(calls.filter((c) => c === 'suspend')).toHaveLength(2)
  })

  it('切ってあれば、音の出口を開きもしない。途中で切れば、すぐに止める', () => {
    const sonar = new Sonar(false)
    sonar.ping()
    expect(calls).toEqual([])
    sonar.setOn(true)
    expect(calls).toEqual(['open', 'resume']) // 輪が出る前に、開いておく
    sonar.ping()
    sonar.setOn(false)
    expect(calls.at(-1)).toBe('close')
    sonar.ping()
    expect(calls.at(-1)).toBe('close')
  })

  it('音を出せないPCでも、エラーを投げない', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.stubGlobal('AudioContext', class {
      constructor() {
        throw new Error('no device')
      }
    })
    expect(() => new Sonar(true).ping()).not.toThrow()
  })
})

/** 1コマずつ進めて、輪が出たと見なした時刻を集める。 */
function heard(startedAt: (time: number) => number | null, seconds: number, skip = (_: number): boolean => false): number[] {
  const watch = new RingWatch()
  const times: number[] = []
  for (let time = 0; time < seconds; time += 1 / 60) {
    if (!skip(time) && watch.saw(startedAt(time), time)) times.push(Math.round(time * 10) / 10)
  }
  return times
}

describe('輪が出た瞬間', () => {
  it('家の図のスキャンでは、3つの階の輪が1周するごとに1回', () => {
    const model = SceneModel.forScan()
    expect(heard((time) => model.ringStartedAt(time), 10)).toEqual([1, 3.8, 6.6, 9.4])
  })

  it('ほかの画面を見ている間に出た輪では、戻ったときに鳴らさない', () => {
    const model = SceneModel.forScan()
    expect(heard((time) => model.ringStartedAt(time), 10, (time) => time > 3 && time < 5)).toEqual([1, 6.6, 9.4])
  })

  it('街では、始まりと、結果が決まったときの2回。やめたときは鳴らさない', () => {
    const done: CityUpdate = { run: 1, state: 'done', size: 0, files: 0, blocks: [], buildings: [] }
    for (const [finish, times] of [[true, 2], [false, 1]] as const) {
      const model = new CityModel({ name: 'C:', used: 1, total: 2 })
      const watch = new RingWatch()
      let count = 0
      for (let i = 0; i < 600; i++) {
        if (i === 200) {
          if (finish) model.receive(done)
          else model.stop()
        }
        model.step(1 / 60)
        if (watch.saw(model.rings.at(-1) ?? null, model.time)) count++
      }
      expect(model.settledAt).not.toBeNull()
      expect(count).toBe(times)
    }
  })
})

describe('画面の設定', () => {
  it('音のなかった前の版の内容は、音をオンとして読む', () => {
    expect(parseViewSettings({ menuOpen: false })).toEqual({ menuOpen: false, sound: true })
    expect(parseViewSettings({ menuOpen: true, sound: false })).toEqual({ menuOpen: true, sound: false })
  })

  it('おかしな値は断る', () => {
    expect(() => parseViewSettings({ menuOpen: 'yes' })).toThrow('view.menuOpen')
    expect(() => parseViewSettings({ menuOpen: true, sound: 1 })).toThrow('view.sound')
    expect(() => parseViewSettings(null)).toThrow()
  })
})

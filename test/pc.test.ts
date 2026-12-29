import { describe, expect, it } from 'vitest'
import { PcCamera } from '../src/renderer/src/pc/camera'
import { heatColor, heatLevel } from '../src/renderer/src/pc/heat'
import { LivePc, powerText, readouts, SamplePc, WAITING } from '../src/renderer/src/pc/model'
import { Transition } from '../src/renderer/src/transition'
import { UNAVAILABLE, type PcMetrics } from '../src/shared/pc'

const metrics = (overrides: Partial<PcMetrics> = {}): PcMetrics => ({
  cpu: 50,
  cores: [40, 60],
  memory: { used: 8 * 1024 ** 3, total: 32 * 1024 ** 3 },
  disk: 10,
  gpu: 20,
  cpuTemperature: null,
  gpuTemperature: 60,
  gpuFan: 0,
  gpuPower: 45,
  fans: null,
  ...overrides
})
const nothing: PcMetrics = {
  cpu: null,
  cores: null,
  memory: null,
  disk: null,
  gpu: null,
  cpuTemperature: null,
  gpuTemperature: null,
  gpuFan: null,
  gpuPower: null,
  fans: null
}

function live(m: PcMetrics, seconds = 5): LivePc {
  const pc = new LivePc()
  pc.receive(m)
  for (let i = 0; i < seconds * 60; i++) pc.step(1 / 60)
  return pc
}

describe('色の強さ', () => {
  it('温度を優先し、なければ使用率、どちらもなければnull', () => {
    expect(heatLevel(70, 10)).toBe(70)
    expect(heatLevel(null, 100)).toBeGreaterThan(heatLevel(null, 0)!)
    expect(heatLevel(null, null)).toBeNull()
  })

  it('範囲の外でも色が決まる', () => {
    expect(heatColor(-10)).toEqual(heatColor(30))
    expect(heatColor(200)).toEqual([255, 48, 40])
  })
})

describe('実際の稼働状況', () => {
  it('届いた値へ、行き過ぎずになめらかに近づく', () => {
    const pc = live(metrics({ cpu: 0 }))
    pc.receive(metrics({ cpu: 100 }))
    let before = 0
    for (let i = 0; i < 120; i++) {
      pc.step(1 / 60)
      expect(pc.values.cpu!).toBeGreaterThan(before)
      expect(pc.values.cpu!).toBeLessThanOrEqual(100)
      before = pc.values.cpu!
    }
    expect(before).toBeGreaterThan(95)
  })

  it('取れない温度は「取得できません」と出し、使用率から作った数字を出さない', () => {
    const [cpu, gpu, memory] = readouts(live(metrics()))
    expect(cpu).toMatchObject({ value: '50', unit: '%', note: `温度: ${UNAVAILABLE}` })
    expect(gpu).toMatchObject({ value: '20', note: '60℃　ファン 0%' })
    expect(memory).toMatchObject({ value: '8.0', unit: 'GB', note: '32GB中' })
  })

  it('何も取れなくても動き、すべて「取得できません」になる', () => {
    const pc = live(nothing)
    expect(pc.cpuLevel).toBeNull()
    expect(readouts(pc).every((r) => r.value === '—' && r.note === UNAVAILABLE)).toBe(true)
    expect(powerText(pc)).toBe('')
  })

  it('最初の値が届くまでは「読み取り中」とし、「取得できません」と分ける', () => {
    const pc = new LivePc()
    pc.step(1)
    expect(readouts(pc).every((r) => r.value === '—' && r.note === WAITING)).toBe(true)
    pc.receive(nothing)
    expect(readouts(pc)[0]!.note).toBe(UNAVAILABLE)
  })

  it('温度とファンが読めたら、数字を出す', () => {
    const items = readouts(live(metrics({ cpuTemperature: 48, fans: [746, 2744, 1218].map((rpm, i) => ({ id: `${i}`, name: '', rpm })) })))
    expect(items[0]!.note).toBe('48℃')
    expect(items[4]).toMatchObject({ label: 'ファン', value: '2740', unit: 'rpm', note: '3個のうち最速' })
    expect(readouts(live(metrics()))).toHaveLength(4)
  })

  it('GPUだけの消費電力を、PC全体のものとして出さない', () => {
    expect(powerText(live(metrics()))).toBe('GPUの消費電力 45W')
  })

  it('止まっているGPUのファンは回さない', () => {
    expect(live(metrics({ gpuFan: 0 })).gpuFanAngle).toBe(0)
    expect(live(metrics({ gpuFan: 50 })).gpuFanAngle).toBeGreaterThan(1)
  })

  it('瞬間の写しは、画面が動き続けても変わらない', () => {
    const sample = new SamplePc()
    sample.setMode('game')
    for (const pc of [live(metrics()), sample]) {
      pc.step(1, true)
      const shot = pc.snapshot()
      const before = [shot.clock, shot.spin, { ...shot.values }]
      if (pc instanceof LivePc) pc.receive(metrics({ cpu: 100 }))
      for (let i = 0; i < 60; i++) pc.step(1 / 60, true)
      expect([shot.clock, shot.spin, { ...shot.values }]).toEqual(before)
      expect({ ...pc.values }).not.toEqual({ ...shot.values })
    }
  })

  it('動画用の写しを動かしても、画面の値は変わらない', () => {
    const pc = live(metrics())
    const before = { ...pc.values }
    const copy = pc.forVideo()
    copy.receive(metrics({ cpu: 100 }))
    copy.step(1)
    expect(pc.values).toEqual(before)
  })
})

describe('見本の稼働状況', () => {
  it('中に入ってしばらくすると、待機からゲームに変わる', () => {
    const pc = new SamplePc()
    for (let i = 0; i < 600; i++) pc.step(1 / 60, false)
    expect(pc.mode).toBe('idle')
    for (let i = 0; i < 180; i++) pc.step(1 / 60, true)
    expect(pc.mode).toBe('game')
  })
})

describe('見本の動画', () => {
  const play = (pc: SamplePc, seconds: number): void => {
    for (let i = 0; i < seconds * 60; i++) pc.step(1 / 60, true)
  }

  it('ふつうは、待機から始まる演出を写す', () => {
    const pc = new SamplePc()
    play(pc, 5)
    expect(pc.mode).toBe('game')
    expect(pc.forVideo().mode).toBe('idle')
  })

  it('状態を選んでいれば、その状態のまま写す', () => {
    const pc = new SamplePc()
    pc.setMode('render')
    play(pc, 5)
    const video = pc.forVideo()
    expect(video.values).toEqual(pc.values)
    play(video, 5)
    expect(video.mode).toBe('render')
    pc.restart()
    expect(pc.forVideo().mode).toBe('idle')
  })
})

describe('PCの模型の位置', () => {
  it.each([
    [1280, 800, 0],
    [1280, 800, 208],
    [900, 1000, 208],
    [1080, 1920, 0],
    [1920, 1040, 208]
  ])('%d×%dの窓で左に%d空けても、右の欄に重ならず、左も切れない', (width, height, left) => {
    const camera = new PcCamera()
    camera.resize(width, height, { top: 84, bottom: 131, right: 310 })
    camera.setLeft(left)
    for (const yaw of [-1.1, 0, 0.78, 1.1]) {
      camera.yaw = yaw
      camera.update(0, 1, true)
      for (const x of [-2.2, 2.2]) {
        for (const z of [-1.05, 1.05]) {
          const [screenX] = camera.project(x, 0, z)
          expect(screenX).toBeGreaterThan(left)
          expect(screenX).toBeLessThan(width - 310)
        }
      }
    }
  })
})

describe('模型の揺れ', () => {
  /** 60コマ/秒で進め、コマごとの向きを返す。 */
  function play(camera: PcCamera, from: number, seconds: number): number[] {
    return Array.from({ length: Math.round(seconds * 60) }, (_, i) => {
      camera.update(from + (i + 1) / 60, 1, false)
      return camera.yaw
    })
  }

  it('向きを決めると3秒止まり、その後は選んだ向きを中心に、なめらかに揺れる', () => {
    const camera = new PcCamera()
    play(camera, 0, 5)
    camera.yaw = -0.4
    expect(new Set(play(camera, 5, 2.9))).toEqual(new Set([-0.4]))
    const yaws = play(camera, 7.9, 60)
    expect(Math.min(...yaws)).toBeCloseTo(-0.68, 2)
    expect(Math.max(...yaws)).toBeCloseTo(-0.12, 2)
    const steps = yaws.slice(1).map((y, i) => y - yaws[i]!)
    expect(Math.max(...steps.map(Math.abs))).toBeLessThan(0.0014) // いちばん速くても、触る前の揺れと同じ
    expect(Math.abs(steps[12]!)).toBeLessThan(0.0003) // 急に動き出さない
  })

  it.each([1.1, -1.1])('端(%d)まで動かしても、飛ばず、行き過ぎない', (edge) => {
    const camera = new PcCamera()
    camera.yaw = edge * 2
    const yaws = play(camera, 0, 60)
    expect(yaws[0]).toBe(edge)
    expect(Math.max(...yaws.map(Math.abs))).toBeLessThanOrEqual(1.1 + 1e-9)
    expect(yaws.every((y, i) => i === 0 || Math.abs(y - yaws[i - 1]!) < 0.0014)).toBe(true)
    expect(Math.abs(yaws.at(-1)! - edge)).toBeGreaterThan(0.01)
  })

  it('押している間は止まったままで、離すと待ち直す', () => {
    const camera = new PcCamera()
    camera.yaw = 0.2
    play(camera, 0, 10)
    const held = camera.yaw
    expect(held).not.toBe(0.2)
    for (let i = 0; i < 600; i++) {
      camera.hold()
      camera.update(10 + i / 60, 1, false)
    }
    expect(camera.yaw).toBe(held)
    expect(new Set(play(camera, 20, 2.9))).toEqual(new Set([held]))
  })

  it('時刻が飛んでも、向きは飛ばない', () => {
    const camera = new PcCamera()
    camera.yaw = 0.2
    const before = play(camera, 0, 10).at(-1)
    camera.update(0, 1, false)
    expect(camera.yaw).toBe(before)
    camera.update(500, 1, false)
    expect(camera.yaw).toBe(before)
  })

  it('写しは、画面が揺れ続けても変わらず、動画ではすぐに揺れ始める', () => {
    const camera = new PcCamera()
    camera.yaw = 0.2
    play(camera, 0, 5)
    const shot = camera.snapshot()
    const angle = camera.yaw
    play(camera, 5, 5)
    shot.update(99, 1, false)
    expect(shot.yaw).toBe(angle)
    expect(camera.yaw).not.toBe(angle)

    const video = new PcCamera()
    video.yaw = 0.2
    video.swayNow()
    expect(play(video, 0, 2).at(-1)).toBeGreaterThan(0.2)
  })
})

describe('画面の切り替え', () => {
  it('引いて戻り、着いたときに1回だけ知らせる', () => {
    const log: string[] = []
    const t = new Transition((to) => log.push(`→${to}`), (at) => log.push(`着${at}`))
    expect([t.target, t.dive, t.show]).toEqual(['pc', 1, 1]) // PCの中から始まる
    t.go('pc') // すでに居る場所
    t.go('home')
    for (let i = 0; i < 200; i++) t.step(1 / 60, false)
    expect([t.dive, t.show]).toEqual([0, 0])
    t.go('pc')
    for (let i = 0; i < 200; i++) t.step(1 / 60, false)
    expect([t.dive, t.show]).toEqual([1, 1])
    expect(log).toEqual(['→home', '着home', '→pc', '着pc'])
  })

  it('動く前に引き返しても、着いたと知らせる', () => {
    const log: string[] = []
    const t = new Transition((to) => log.push(`→${to}`), (at) => log.push(`着${at}`))
    t.go('home')
    t.go('pc')
    t.step(1 / 60, false)
    expect(t.moving).toBe(false)
    expect(log).toEqual(['→home', '→pc', '着pc'])
    t.step(1 / 60, false)
    expect(log).toHaveLength(3)
  })

  it('動きを減らす設定では、すぐに切り替わる', () => {
    const t = new Transition(() => {}, () => {})
    t.go('home')
    t.step(1 / 60, true)
    expect([t.dive, t.show, t.moving]).toEqual([0, 0, false])
  })
})

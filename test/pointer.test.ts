import { describe, expect, it, vi } from 'vitest'
import { PointerControl } from '../src/renderer/src/pointer'

function setUp() {
  const canvas = Object.assign(new EventTarget(), { setPointerCapture: () => {} })
  const camera = { yaw: 0, zoomBy: vi.fn(), tiltBy: vi.fn() }
  const onTap = vi.fn()
  const control = new PointerControl(canvas as unknown as HTMLCanvasElement, camera, onTap)
  const send = (type: string, x: number, y = 0, pointerId = 1): void => {
    canvas.dispatchEvent(
      Object.assign(new Event(type), { clientX: x, clientY: y, pointerId })
    )
  }
  return { camera, control, onTap, send }
}

describe('図の操作', () => {
  it('動かさずに離したらタップ、動かしたら回転', () => {
    const { camera, onTap, send } = setUp()
    send('pointerdown', 10)
    send('pointerup', 10)
    expect(onTap).toHaveBeenCalledExactlyOnceWith(10, 0)
    send('pointerdown', 10)
    send('pointermove', 60)
    send('pointerup', 60)
    expect(onTap).toHaveBeenCalledOnce()
    expect(camera.yaw).not.toBe(0)
  })

  it('止めている間に、ドラッグの勢いを忘れる', () => {
    const { camera, control, send } = setUp()
    send('pointerdown', 10)
    send('pointermove', 200)
    send('pointerup', 200)
    control.paused = true
    control.autoRotate(1 / 60)
    control.paused = false
    const before = camera.yaw
    control.autoRotate(1 / 60)
    expect(camera.yaw - before).toBeCloseTo(0.11 / 60)
  })

  it('図の外で押し始めて、図の上で離しても、タップにしない', () => {
    const { onTap, send } = setUp()
    send('pointerup', 10)
    expect(onTap).not.toHaveBeenCalled()
  })
})

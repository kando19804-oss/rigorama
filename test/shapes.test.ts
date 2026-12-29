import { describe, expect, it, vi } from 'vitest'
import { Camera } from '../src/renderer/src/scene/camera'
import { Painter } from '../src/renderer/src/scene/painter'
import { drawShape } from '../src/renderer/src/scene/shapes'
import { DEVICE_KINDS } from '../src/shared/network'

/** 描いた線、面、光の数と、そのときの濃さを記録する、にせのcanvas。 */
function fakeCanvas() {
  const drawn: { what: string; alpha: number }[] = []
  const record = (what: string) =>
    function (this: { globalAlpha: number }) {
      drawn.push({ what, alpha: this.globalAlpha })
    }
  const g = {
    globalAlpha: 1,
    beginPath() {},
    moveTo() {},
    lineTo() {},
    closePath() {},
    createRadialGradient: () => ({ addColorStop() {} }),
    fillRect() {},
    fill: record('面'),
    stroke: record('線'),
    drawImage: record('光')
  }
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => g }) })
  return { g, drawn }
}

const volume = { x: 1, y: 0, z: -1, width: 0.9, height: 0.7, depth: 0.7 }

describe('機器の形', () => {
  it.each(DEVICE_KINDS)('%sを、どの向きからでも、決めた濃さのまま描く', (kind) => {
    for (let yaw = 0; yaw < 6.3; yaw += 0.7) {
      const { g, drawn } = fakeCanvas()
      const camera = new Camera()
      camera.resize(1280, 800)
      camera.yaw = yaw
      camera.update(1)
      g.globalAlpha = 0.28 // ほかの機器を選んでいる間は、薄くする
      drawShape(new Painter(g as unknown as CanvasRenderingContext2D, camera), kind, volume, [98, 222, 240], 1)
      expect(drawn.filter((d) => d.what === '面').length).toBeGreaterThanOrEqual(2)
      expect(new Set(drawn.map((d) => d.alpha))).toEqual(new Set([0.28]))
      expect(g.globalAlpha).toBe(0.28)
    }
  })
})

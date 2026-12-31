import { describe, expect, it } from 'vitest'
import { LivePc, readouts } from '../src/renderer/src/pc/model'
import { LIST_TOP, pcMargins, rowsFor } from '../src/renderer/src/wall/fit'
import type { PcMetrics } from '../src/shared/pc'

const TASKBAR = { top: 0, right: 0, bottom: 48, left: 0 }

describe('壁紙の一覧に並べる数', () => {
  it('ふつうの画面では15個', () => {
    for (const height of [1080, 1440, 864, 768]) expect(rowsFor(height, TASKBAR, 0)).toBe(15)
  })

  it('低い画面と、「気になるもの」がある間は、収まる数に減らす', () => {
    expect(rowsFor(600, TASKBAR, 0)).toBe(10)
    expect(rowsFor(768, TASKBAR, 1)).toBe(13)
    expect(rowsFor(768, TASKBAR, 3)).toBe(10)
    expect(rowsFor(200, TASKBAR, 3)).toBe(1)
  })

  it('どの高さでも、作った人の表示とタスクバーに重ならない', () => {
    for (let height = 560; height <= 1600; height += 7) {
      for (const worries of [0, 1, 2, 3]) {
        const care = worries ? 34 + worries * 44 : 0
        const end = LIST_TOP + 42 + 46 + care + rowsFor(height, TASKBAR, worries) * 32
        expect(end).toBeLessThanOrEqual(height - TASKBAR.bottom - 40)
      }
    }
  })

  it('タスクバーが上にあっても、その分を空ける', () => {
    expect(rowsFor(600, { ...TASKBAR, top: 48, bottom: 0 }, 0)).toBe(10)
    expect(pcMargins({ ...TASKBAR, top: 48, bottom: 0 })).toEqual({ top: 84, bottom: 149, right: 0 })
  })
})

describe('壁紙の数字', () => {
  const metrics: PcMetrics = {
    ...{ cpu: 12, cores: null, memory: null, disk: 3, gpu: 20 },
    ...{ cpuTemperature: null, gpuTemperature: null, gpuFan: null, gpuPower: null, fans: null }
  }
  const cpuNote = (temperature: number | null, measuredOnly: boolean): string => {
    const pc = new LivePc()
    pc.receive({ ...metrics, cpuTemperature: temperature })
    pc.settle()
    return readouts(pc, measuredOnly).find((r) => r.label === 'CPU')!.note
  }

  it('CPUの温度は、測っている間だけ出す', () => {
    expect(cpuNote(null, true)).toBe('')
    expect(cpuNote(null, false)).toBe('温度: 取得できません')
    expect(cpuNote(51.6, true)).toBe('52℃')
  })
})

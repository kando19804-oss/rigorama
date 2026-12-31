import type { PcMetrics } from '../../../shared/pc'
import type { WallScene } from '../../../shared/wallpaper'
import { element, refresh, watchSize } from '../dom'
import { openFigure, type Figure } from '../pc/figure'
import { LivePc } from '../pc/model'
import { readoutNodes } from '../pc/readout'
import { pcMargins } from './fit'

/** 数字を書き換える間隔(秒)。 */
const TEXT_INTERVAL = 0.5

/** 壁紙の、PCの中身。 */
export class WallPc {
  private readonly live = new LivePc()
  private readonly view: Figure
  private readonly checkRatio: () => void
  private size: [width: number, height: number, ratio: number] = [1, 1, 1]
  private textAge = Infinity

  constructor(private scene: WallScene) {
    const canvas = element<HTMLCanvasElement>('pc-scene')
    this.view = openFigure(canvas, scene.config)
    this.checkRatio = watchSize(canvas, (...size) => {
      this.size = size
      this.fit()
    })
    this.update(scene)
  }

  update(scene: WallScene): void {
    this.scene = scene
    const { config } = scene
    this.view.setConfig(config)
    this.live.choosePump(config.cooler === 'air' ? null : (config.pump?.id ?? null))
    this.textAge = Infinity
    this.fit()
  }

  receive(metrics: PcMetrics): void {
    this.live.receive(metrics)
  }

  frame(seconds: number, still: boolean): void {
    if (still) this.live.settle()
    else this.live.step(seconds)
    this.checkRatio()
    this.view.draw(this.live, 1, still)
    this.textAge += seconds
    if (this.textAge < TEXT_INTERVAL && !still) return
    this.textAge = 0
    refresh(element('readouts'), readoutNodes(this.live, true))
  }

  private fit(): void {
    this.view.resize(...this.size, pcMargins(this.scene.insets))
  }
}

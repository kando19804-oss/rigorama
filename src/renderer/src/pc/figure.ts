import type { CaseConfig } from '../../../shared/pc'
import { onMac } from '../os'
import type { PcCamera, PcMargins } from './camera'
import { LaptopView } from './laptop'
import type { PcModel } from './model'
import { PcView } from './view'

/** PCの中が見える模型。 */
export interface Figure {
  readonly camera: PcCamera
  resize(width: number, height: number, ratio: number, margins: PcMargins): void
  draw(pc: PcModel, show: number, still: boolean): void
  /** ケースの中の構成を変える。ノート型の模型は、1つの形しかないので、何もしない。 */
  setConfig(config: CaseConfig): void
}

export function openFigure(canvas: HTMLCanvasElement, config: CaseConfig): Figure {
  if (onMac) return Object.assign(new LaptopView(canvas), { setConfig: () => {} })
  const view = new PcView(canvas, config)
  return Object.assign(view, { setConfig: (next: CaseConfig) => void (view.config = next) })
}

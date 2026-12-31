import type { CaseConfig } from '../../../shared/pc'
import { rgba } from '../color'
import {
  drawCredit,
  drawHeading,
  EXPORT_FONT,
  EXPORT_HEIGHT,
  EXPORT_RATIO,
  EXPORT_WIDTH,
  FRAME_RATE,
  type ExportScene
} from '../export'
import { words } from '../os'
import type { PcCamera, PcMargins } from './camera'
import { openFigure, type Figure } from './figure'
import { powerText, readouts, type PcModel } from './model'

/** 数字を並べる幅。 */
const READOUT_WIDTH = 760
/** ディスクの欄は写さないので、右は空けない。 */
const MARGINS: PcMargins = { top: 84, bottom: 136, right: 0 }

export class PcExport implements ExportScene {
  /** 使用率などの数字だけで、名前やIPは出てこない。 */
  readonly hasNames = false

  constructor(
    private readonly pc: PcModel,
    private readonly camera: PcCamera,
    private readonly config: CaseConfig,
    private readonly sample: boolean
  ) {}

  get text(): string {
    const values = readouts(this.pc).flatMap((r) => [r.label, r.unit, r.note, r.extra?.text ?? ''])
    return `${words.insideTitle}GPUの消費電力W　架空のデータですSSD電源電池°—.0123456789${values.join('')}`
  }

  drawStill(canvas: HTMLCanvasElement): void {
    this.drawFrame(canvas, this.createView(canvas), this.pc)
  }

  startVideo(canvas: HTMLCanvasElement): (time: number) => void {
    const view = this.createView(canvas)
    view.camera.swayNow()
    const pc = this.pc.forVideo()
    return () => {
      pc.step(1 / FRAME_RATE, true)
      this.drawFrame(canvas, view, pc)
    }
  }

  private createView(canvas: HTMLCanvasElement): Figure {
    const view = openFigure(canvas, this.config)
    view.resize(EXPORT_WIDTH, EXPORT_HEIGHT, EXPORT_RATIO, MARGINS)
    view.camera.copyAngle(this.camera)
    return view
  }

  private drawFrame(canvas: HTMLCanvasElement, view: Figure, pc: PcModel): void {
    view.draw(pc, 1, false)
    const power = powerText(pc)
    drawHeading(canvas, words.insideTitle, power, this.sample ? `${power && '　'}架空のデータです` : '')
    this.drawReadouts(canvas.getContext('2d')!, pc)
    drawCredit(canvas)
  }

  private drawReadouts(g: CanvasRenderingContext2D, pc: PcModel): void {
    const items = readouts(pc)
    const left = (EXPORT_WIDTH - READOUT_WIDTH) / 2
    const step = READOUT_WIDTH / items.length
    const top = EXPORT_HEIGHT - 114
    g.textAlign = 'left'
    items.forEach((r, i) => {
      const x = left + i * step
      g.fillStyle = '#9dbbc0'
      g.font = `400 13px ${EXPORT_FONT}`
      g.fillText(r.label, x, top)
      g.fillText(r.note, x, top + 66)
      if (r.extra) {
        const noteWidth = g.measureText(`${r.note}　`).width
        g.fillStyle = r.extra.alert ? '#ff8573' : '#9dbbc0'
        g.font = `${r.extra.alert ? 600 : 400} 13px ${EXPORT_FONT}`
        // 温度が取れないときは注記が長いので、隣の欄に重ならないように次の行に書く
        const fits = noteWidth + g.measureText(r.extra.text).width < step
        g.fillText(r.extra.text, fits ? x + noteWidth : x, top + (fits ? 66 : 84))
      }
      g.fillStyle = '#eefaf9'
      g.font = `600 32px ${EXPORT_FONT}`
      g.fillText(r.value, x, top + 34)
      const width = g.measureText(r.value).width
      g.fillStyle = '#9dbbc0'
      g.font = `400 13px ${EXPORT_FONT}`
      g.fillText(r.unit, x + width + 3, top + 34)
      const barWidth = step - 12
      g.fillStyle = '#17343c'
      g.fillRect(x, top + 43, barWidth, 4)
      g.fillStyle = rgba(r.color, 1)
      g.fillRect(x, top + 43, (barWidth * r.ratio) / 100, 4)
    })
  }
}

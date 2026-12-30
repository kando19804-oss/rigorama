import type { Rgb } from './color'
import {
  drawCredit,
  drawHeading,
  EXPORT_HEIGHT,
  EXPORT_RATIO,
  EXPORT_WIDTH,
  VIDEO_SECONDS,
  type ExportScene
} from './export'
import type { Camera, Margins } from './scene/camera'
import type { SceneModel } from './scene/model'
import { SceneView } from './scene/view'

/** 操作部がないので、下の余白は画面より狭くてよい。 */
const MARGINS: Margins = { top: 84, bottom: 50, labelTop: 76, labelBottom: 34 }
/** 1秒あたりに回す角度。画面の自動回転と同じ速さ。 */
const SPIN = 0.11
export const HOME_TITLE = '家のつながり'

/** 書き出す瞬間の、家全体の図の状態。 */
export interface HomeState {
  model: SceneModel
  /** 画面で見ている角度と拡大率を引き継ぐ。 */
  camera: Camera
  sample: boolean
  time: number
  selectedId: string | null
  selfColor: Rgb
}

export class HomeExport implements ExportScene {
  readonly hasNames = true

  constructor(private readonly state: HomeState) {}

  get text(): string {
    const names = this.state.model.nodes.flatMap((n) => [n.alias, n.device.name, n.device.ip])
    return `${HOME_TITLE}を検出　架空のデータです出入口有線無線台0123456789•.${names.join('')}`
  }

  drawStill(canvas: HTMLCanvasElement, masked: boolean): void {
    const view = this.createView(canvas, masked, this.state.model)
    view.selectedId = this.state.selectedId
    this.drawFrame(canvas, view, this.state.time)
  }

  /** 図が組み上がっていき、プレビューで選んだ角度で終わる。 */
  startVideo(canvas: HTMLCanvasElement, masked: boolean): (time: number) => void {
    const view = this.createView(canvas, masked, this.state.model.forVideo())
    const startYaw = view.camera.yaw - VIDEO_SECONDS * SPIN
    return (time) => {
      view.camera.yaw = startYaw + time * SPIN
      this.drawFrame(canvas, view, time)
    }
  }

  private createView(canvas: HTMLCanvasElement, masked: boolean, model: SceneModel): SceneView {
    const { camera, selfColor } = this.state
    const view = new SceneView(canvas, model)
    view.masked = masked
    view.showMarks = false // 操作のための印は、人に見せる図には要らない
    view.selfColor = selfColor
    view.resize(EXPORT_WIDTH, EXPORT_HEIGHT, EXPORT_RATIO, MARGINS)
    view.camera.yaw = camera.yaw
    view.camera.pitch = camera.pitch
    view.camera.zoom = camera.zoom
    return view
  }

  private drawFrame(canvas: HTMLCanvasElement, view: SceneView, time: number): void {
    view.draw(time, true)
    const rest = this.state.sample ? 'を検出　架空のデータです' : 'を検出'
    drawHeading(canvas, HOME_TITLE, `${view.foundCount(time)}台`, rest)
    drawCredit(canvas)
  }
}

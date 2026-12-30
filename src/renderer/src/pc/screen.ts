import type { MarkedVolume } from '../../../shared/disk'
import type { RigoramaApi } from '../../../shared/ipc'
import type { CaseConfig } from '../../../shared/pc'
import { CaseDialog } from '../case-dialog'
import { rgba, type Rgb } from '../color'
import { create, element, watchSize } from '../dom'
import type { ExportScene } from '../export'
import { PointerControl } from '../pointer'
import { DiskPanel } from './disk-panel'
import type { PcMargins } from './camera'
import { PcExport } from './export'
import {
  LivePc,
  powerText,
  readouts,
  SAMPLE_MODES,
  SamplePc,
  type PcModel,
  type Readout
} from './model'
import { SensorSwitch } from './sensor-switch'
import { PcView } from './view'

/** 数字を書き換える間隔(秒)。毎コマ変えると、かえって読みにくい。 */
const TEXT_INTERVAL = 0.13

/** ディスクの欄を畳む、窓の幅。style.cssと合わせる。 */
const NARROW = '(width < 900px)'
/** 狭いと、畳んだディスクの欄が上に、「プロセスの水槽を見る」が数字の上に来る。広いと、開いた欄が右に来る。 */
const NARROW_MARGINS: PcMargins = { top: 136, bottom: 189, right: 0 }
const WIDE_MARGINS: PcMargins = { top: 84, bottom: 131, right: 310 }

/** 自分のPCの中の画面。 */
export class PcScreen {
  private readonly canvas = element<HTMLCanvasElement>('pc-scene')
  private readonly view: PcView
  private readonly pointer: PointerControl
  private readonly live = new LivePc()
  private readonly samplePc = new SamplePc()
  /** 見本の図を見ている間は、PCの中も架空のデータにする。 */
  private sample = false
  private textAge = Infinity
  private still = false
  private readonly sensors: SensorSwitch
  private readonly disks: DiskPanel
  private readonly checkRatio: () => void

  constructor(
    api: RigoramaApi,
    config: CaseConfig,
    /** ディスクの欄で、「ディスクの街を見る」が押された。 */
    onVisit: (volume: MarkedVolume, asleep: boolean) => void,
    /** 模型の画面を押した。押して選べるものは、ここにはない。 */
    onBlank: () => void
  ) {
    this.view = new PcView(this.canvas, config)
    this.pointer = new PointerControl(this.canvas, this.view.camera, onBlank)
    this.applyPump()
    const caseDialog = new CaseDialog(api, (next) => {
      this.view.config = next
      this.applyPump()
    })
    element('case-open').addEventListener('click', () => {
      caseDialog.open(this.view.config, this.live.ports)
    })
    for (const mode of SAMPLE_MODES) {
      element(`mode-${mode}`).addEventListener('click', () => {
        this.samplePc.setMode(mode)
        this.settleIfStill()
      })
    }
    this.sensors = new SensorSwitch(api)
    api.onPcMetrics((metrics) => this.live.receive(metrics))
    const narrow = matchMedia(NARROW)
    this.disks = new DiskPanel(narrow, onVisit)
    api.onDisks((disks) => this.disks.receive(disks))

    this.checkRatio = watchSize(this.canvas, (width, height, ratio) =>
      this.view.resize(width, height, ratio, narrow.matches ? NARROW_MARGINS : WIDE_MARGINS)
    )
    this.setSample(false)
  }

  private get pc(): PcModel {
    return this.sample ? this.samplePc : this.live
  }

  /** 家全体の図で、自分のPCに付ける色。 */
  get color(): Rgb {
    return this.pc.color
  }

  setSample(sample: boolean): void {
    // 見本に入るたびに、待機からゲームに変わる演出を最初から見せる
    if (sample && !this.sample) this.samplePc.restart()
    this.sample = sample
    this.textAge = Infinity
    this.settleIfStill()
    this.disks.setSample(sample)
    element('pc-sample').hidden = !sample
    element('pc-sample-menu').hidden = !sample
    this.sensors.setVisible(!sample)
  }

  /** プレビューで確かめたとおりに書き出せるように、開いた瞬間の値を渡す。 */
  exportScene(): ExportScene {
    const { camera, config } = this.view
    return new PcExport(this.pc.snapshot(), camera.snapshot(), config, this.sample)
  }

  /**
   * showは見え具合(0〜1)。見えていない間も、家の図の色のために値は進める。
   * leftは、メニューの分として左に空ける幅。
   */
  frame(seconds: number, show: number, inside: boolean, left: number, still: boolean): void {
    if (still !== this.still) {
      this.still = still
      this.settleIfStill()
    }
    if (!still) this.pc.step(seconds, inside)
    else if (!this.sample) this.live.settle()
    this.canvas.style.opacity = String(Math.min(1, show * 1.6))
    if (show <= 0) return
    this.checkRatio()
    this.view.camera.setLeft(left)
    if (this.pointer.dragging) this.view.camera.hold()
    this.view.draw(this.pc, show, still)
    this.textAge += seconds
    if (this.textAge < TEXT_INTERVAL) return
    this.textAge = 0
    this.showText()
  }

  /** 空冷にしている間は、選んである端子もファンとして数える。 */
  private applyPump(): void {
    const { cooler, pump } = this.view.config
    this.live.choosePump(cooler === 'air' ? null : (pump?.id ?? null))
    this.textAge = Infinity
  }

  private settleIfStill(): void {
    if (this.still) this.pc.settle()
  }

  private showText(): void {
    element('pc-power').textContent = powerText(this.pc)
    element('readouts').replaceChildren(
      ...readouts(this.pc).map((r) => {
        const bar = create('b', '')
        bar.style.width = `${r.ratio}%`
        bar.style.background = rgba(r.color, 1)
        return create(
          'div',
          '',
          create('dt', '', r.label),
          create('dd', '', r.value, create('small', '', r.unit)),
          create('i', '', bar),
          create('p', '', r.note, ...extraNote(r))
        )
      })
    )
    for (const mode of SAMPLE_MODES) {
      element(`mode-${mode}`).setAttribute('aria-pressed', String(this.samplePc.mode === mode))
    }
  }
}

function extraNote({ extra }: Readout): (string | Node)[] {
  return extra ? ['　', create('span', extra.alert ? 'alert' : '', extra.text)] : []
}

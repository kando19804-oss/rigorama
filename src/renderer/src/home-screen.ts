import type { RigoramaApi, TargetSummary } from '../../shared/ipc'
import type { Network } from '../../shared/network'
import { networkKey, type SavedNetwork } from '../../shared/saved'
import type { ScannedDevice } from '../../shared/scan-result'
import { AloneDialog } from './alone-dialog'
import type { Rgb } from './color'
import { renderDetails } from './details'
import { DeviceDrag } from './device-drag'
import { create, element, watchSize } from './dom'
import { editHint, EditPanel } from './edit-panel'
import type { ExportScene } from './export'
import { HomeExport } from './export-home'
import { onMac, words } from './os'
import { PointerControl, type Grab } from './pointer'
import { RingWatch } from './ring-watch'
import { SceneModel } from './scene/model'
import { SceneView, type Description } from './scene/view'
import { HomeSession } from './session'
import type { RingSound } from './sonar'
import { StartDialog } from './start-dialog'

/** 今、図に出しているもの。 */
interface Shown {
  model: SceneModel
  /** スキャンした結果。なければnull。 */
  session: HomeSession | null
  sample: boolean
  warnings: string[]
}

interface Hooks {
  /** 自分のPCが押されたか、見せる図がなくなった。 */
  onEnterPc(): void
  /** スキャンか見本が始まり、家の図を見せるとき。 */
  onShowHome(): void
  /** 見本に入ったか、見本から出た。 */
  onSampleChange(sample: boolean): void
  /** 編集を始めたか、終えた。 */
  onEditingChange(editing: boolean): void
  /** 何も選んでいないときに、何もない所を押した。 */
  onBlank(): void
  /** 走査の輪に合わせて鳴らす音。 */
  sound: RingSound
}

/** 窓の幅がこれより狭いと、編集中のボタンが下に並ぶ。その幅と高さは、style.cssと合わせる。 */
const EDIT_ROW_WIDTH = 900
const EDIT_ROW_HEIGHT = 54
/** PCへの寄り具合がこれより小さければ、走査の輪が見えている。 */
const RING_VISIBLE = 0.7

/** 家全体のネットワーク図の画面。 */
export class HomeScreen {
  private readonly canvas = element<HTMLCanvasElement>('scene')
  private readonly count = element('count')
  private readonly scanButton = element<HTMLButtonElement>('scan')
  private readonly networkButton = element<HTMLButtonElement>('network')
  private readonly editButton = element<HTMLButtonElement>('edit-start')
  private readonly maskButton = element<HTMLButtonElement>('mask')
  private readonly exportButton = element<HTMLButtonElement>('export-start')
  private readonly view: SceneView
  private readonly pointer: PointerControl
  private readonly editPanel: EditPanel
  private readonly dialog: StartDialog
  private readonly alone: AloneDialog
  private shown: Shown
  private scanning = false
  /** 「ネットワークを調べる」が押されてから、スキャンか開始画面が始まるまでの間か。 */
  private starting = false
  private readonly moveButton = element<HTMLButtonElement>('move')
  private editing = false
  private readonly checkRatio: () => void
  private readonly rings = new RingWatch()
  private startedAt = performance.now()
  private still = false

  constructor(
    private readonly api: RigoramaApi,
    private readonly sample: Network,
    private readonly hooks: Hooks
  ) {
    this.shown = { model: SceneModel.forScan(), session: null, sample: false, warnings: [] }
    this.view = new SceneView(this.canvas, this.shown.model)
    this.pointer = new PointerControl(
      this.canvas,
      this.view.camera,
      (x, y) => this.tap(x, y),
      (x, y) => (this.editing ? this.grab(x, y) : null)
    )
    this.editPanel = new EditPanel({
      onEdit: (id, patch) => this.shown.session?.edit(id, patch),
      onReset: (id) => this.shown.session?.reset(id),
      onRemove: (id) => this.shown.session?.remove(id)
    })
    this.dialog = new StartDialog(
      api,
      (target, choices) => void this.scan(target, choices),
      () => this.startSample()
    )
    this.alone = new AloneDialog(() => {
      const target = this.shown.session?.target
      if (target) void this.scan(target)
    })
    api.onScanUpdate((found) => {
      if (this.scanning) this.shown.session?.progress(found)
    })
    this.listen()

    this.checkRatio = watchSize(this.canvas, (width, height, ratio) =>
      this.view.resize(width, height, ratio)
    )
    this.refreshButtons()
  }

  /** 見せられる図があるか。なければ、先に「ネットワークを調べる」。 */
  get hasDiagram(): boolean {
    return this.shown.session !== null || this.shown.sample
  }

  /** ネットワークを調べ始める。同意か選択が要るときだけ、先に開始画面を出す。 */
  begin(): void {
    if (this.isBusy) return
    this.starting = true
    this.refreshButtons()
    this.dialog
      .request(this.dialogOptions())
      .catch((error: unknown) => console.error(error))
      .finally(() => {
        this.starting = false
        this.refreshButtons()
      })
  }

  private openStart(message?: string): void {
    void this.dialog.open({ message, ...this.dialogOptions() })
  }

  /** 見本を見ると今の図を失うので、図がないときだけ勧める。 */
  private dialogOptions(): { masked: boolean; offerSample: boolean } {
    return { masked: this.view.masked, offerSample: !this.hasDiagram }
  }

  private startSample(): void {
    if (this.scanning) return
    const model = SceneModel.forSample(this.sample)
    this.show({ model, session: null, sample: true, warnings: [] })
    this.refreshButtons()
    this.hooks.onShowHome()
  }

  endSample(): void {
    if (!this.shown.sample) return
    this.discard()
    this.refreshButtons()
  }

  /** 図をやめて、PCの画面に戻る。戻る途中はまだ見えているので、描くものは残しておく。 */
  private discard(): void {
    this.shown = { ...this.shown, session: null, sample: false, warnings: [] }
    this.hooks.onSampleChange(false)
    this.hooks.onEnterPc()
  }

  /** スキャンの間か、始めようとしているところか。 */
  get isBusy(): boolean {
    return this.scanning || this.starting
  }

  /** PCの中へ入る前に、選んだ状態や編集を終える。 */
  leave(): void {
    this.setEditing(false)
    this.view.selectedId = null
  }

  get isEditing(): boolean {
    return this.editing
  }

  setPaused(paused: boolean): void {
    this.pointer.paused = paused || this.editing
  }

  setEditing(on: boolean): void {
    if (!on) this.editPanel.commit()
    this.editing = on
    this.pointer.paused = on
    document.body.classList.toggle('editing', on)
    this.hooks.onEditingChange(on)
  }

  exportScene(selfColor: Rgb): ExportScene {
    return new HomeExport({
      model: this.shown.model,
      camera: this.view.camera,
      sample: this.shown.sample,
      time: this.time,
      selectedId: this.view.selectedId,
      selfColor
    })
  }

  /** diveは、自分のPCの中へ寄っていく進み具合(0〜1)。leftは、メニューの分として左に空ける幅。 */
  frame(seconds: number, dive: number, selfColor: Rgb, left: number, still: boolean): void {
    this.still = still
    this.checkRatio()
    const { view, shown, time } = this
    const { camera } = view
    camera.setInsets(left, this.editing && camera.width < EDIT_ROW_WIDTH ? EDIT_ROW_HEIGHT : 0)
    if (!still && !dive) this.pointer.autoRotate(seconds)
    view.selfColor = selfColor
    view.draw(time, !still, dive)
    const ring = !still && this.rings.saw(shown.model.ringStartedAt(time), time)
    if (ring && dive < RING_VISIBLE) this.hooks.sound.ping()

    updateInfo(view.describe(time), this.hint(), this.editing, view.dropTargetName())
    this.updatePanel()
    // スキャンの途中は種類や台数が変わり続けるので、終わってから知らせる
    updateNews(this.scanning ? 0 : (shown.session?.newDevices().length ?? 0))
    const found = `${view.foundCount(time)}台`
    if (this.count.textContent !== found) this.count.textContent = found
  }

  private get elapsed(): number {
    return (performance.now() - this.startedAt) / 1000
  }

  private get time(): number {
    return this.still ? this.shown.model.settledTime : this.elapsed
  }

  /** 図を差し替え、演出を最初から始める。 */
  private show(next: Shown): void {
    if (!this.still) this.hooks.sound.prepare()
    this.shown = next
    this.view.show(next.model)
    this.view.camera.reset()
    this.startedAt = performance.now()
    this.rings.reset()
    this.hooks.onSampleChange(next.sample)
  }

  private async scan(target: TargetSummary, choices?: number): Promise<void> {
    if (this.scanning) return
    this.scanning = true
    const previous = this.shown
    try {
      const saved = await this.api.loadSaved(networkKey(target))
      const store = (key: string, data: SavedNetwork): void => this.store(key, data)
      const session = new HomeSession(target, saved, store, () => this.elapsed)
      this.show({ model: session.model, session, sample: false, warnings: [] })
      this.refreshButtons(choices)
      this.hooks.onShowHome()
      const { devices, warnings } = await this.api.startScan(target.id)
      session.finish(devices)
      // macOSの許可がないと、失敗にはならず、何も見つからない
      if (onMac && isAlone(devices)) this.alone.open()
      this.shown.warnings.push(...warnings)
      void this.countNetworks()
    } catch (error) {
      console.error(error)
      if (previous.session || previous.sample) {
        previous.model.rewind()
        this.show(previous)
      } else this.discard()
      this.openStart('調べられませんでした。ネットワークの状態を確認してください。')
    } finally {
      this.scanning = false
      this.refreshButtons()
    }
  }

  /** スキャンの後でつながったネットワークも選べるように、数え直す。 */
  private async countNetworks(): Promise<void> {
    try {
      this.networkButton.hidden = (await this.api.listTargets()).length < 2
    } catch (error) {
      console.error(error)
    }
  }

  private store(key: string, saved: SavedNetwork): void {
    this.api.save(key, saved).catch((error: unknown) => {
      console.error(error)
      const warning = '直した内容を保存できませんでした'
      if (!this.shown.warnings.includes(warning)) this.shown.warnings.push(warning)
    })
  }

  private tap(x: number, y: number): void {
    // 編集中は、自分のPCもほかの機器と同じように選ぶ
    const node = this.view.nodeAt(x, y)
    if (!this.editing && node?.device.isSelf) this.hooks.onEnterPc()
    else if (!node && !this.view.selected()) this.hooks.onBlank()
    else this.view.selectAt(x, y)
  }

  private grab(x: number, y: number): Grab | null {
    this.editPanel.commit() // 指で触れたときは、欄から自動では離れない
    const drag = DeviceDrag.start(this.view, x, y)
    if (!drag) return null
    return {
      move: (toX, toY) => {
        this.view.selectedId = null // 経路の強調を消して、つなぐ相手を見やすくする
        drag.move(toX, toY)
      },
      drop: () => {
        const edit = drag.drop()
        if (edit) this.shown.session?.edit(drag.id, edit)
        this.view.selectedId = drag.id
      },
      cancel: () => drag.cancel()
    }
  }

  private listen(): void {
    const session = (): HomeSession | null => this.shown.session
    this.scanButton.addEventListener('click', () => {
      const current = session()
      if (current) void this.scan(current.target)
      else this.begin()
    })
    this.networkButton.addEventListener('click', () => this.openStart())
    this.editButton.addEventListener('click', () => this.setEditing(true))
    addEventListener('beforeunload', () => this.editPanel.commit())
    for (const id of ['sample-end', 'pc-sample-end']) {
      element(id).addEventListener('click', () => this.endSample())
    }
    element('edit-end').addEventListener('click', () => this.setEditing(false))
    element('edit-add').addEventListener('click', () => {
      this.view.selectedId = session()?.add() ?? null
      this.updatePanel()
      this.editPanel.focusName()
    })
    element('know').addEventListener('click', () => {
      if (this.view.selectedId !== null) session()?.markKnown([this.view.selectedId])
    })
    element('know-all').addEventListener('click', () => {
      session()?.markKnown(session()!.newDevices())
    })
    this.maskButton.addEventListener('click', () => {
      this.view.masked = !this.view.masked
      this.maskButton.setAttribute('aria-pressed', String(this.view.masked))
      this.refreshButtons()
    })
  }

  private refreshButtons(choices?: number): void {
    const { scanning, view, scanButton, networkButton, editButton, exportButton } = this
    const { session, sample } = this.shown
    element('sample').hidden = element('sample-menu').hidden = !sample
    scanButton.disabled = networkButton.disabled = exportButton.disabled = scanning
    this.moveButton.disabled = this.starting
    scanButton.textContent = scanning ? '調べています…' : session ? 'もう一度調べる' : '調べる'
    if (choices !== undefined) networkButton.hidden = choices < 2
    editButton.hidden = session === null
    // 編集の欄には本当の名前が出るので、隠している間は開かせない
    editButton.disabled = scanning || view.masked
    editButton.title = view.masked ? '名前とIPを隠している間は、編集できません' : ''
  }

  private updatePanel(): void {
    const { view, shown } = this
    const node = view.selected()
    updateDetails(view)
    const edited = node !== null && (shown.session?.isEdited(node.device.id) ?? false)
    this.editPanel.update(this.editing ? node : null, shown.model, edited)
  }

  private hint(): string {
    const { session, warnings } = this.shown
    const lines = [`光の輪が出ている${words.own}をタップすると、中へ入れます`]
    if (session) lines.push('点線は推測、実線は確定した接続です')
    return [...lines, ...warnings].join('　')
  }
}

/** 返事をした機器が、自分のほかに1台もないか。前に見えた記録(ARP)だけの機器は、返事をしたことにならない。 */
export const isAlone = (devices: readonly Pick<ScannedDevice, 'isSelf' | 'foundBy'>[]): boolean =>
  devices.every(({ isSelf, foundBy }) => isSelf || foundBy.every((by) => by === 'arp'))

/** 読み上げが毎コマ走らないように、内容が変わったときだけ書き換える関数にする。 */
function onChange<A extends unknown[]>(
  key: (...args: A) => string,
  render: (...args: A) => void
): (...args: A) => void {
  let last: string | null = null
  return (...args) => {
    const next = key(...args)
    if (next === last) return
    last = next
    render(...args)
  }
}

const updateInfo = onChange(
  (
    description: Description | null,
    hintText: string,
    editing: boolean,
    dropTarget: string | null
  ) => JSON.stringify([description, hintText, editing, dropTarget]),
  (description, hintText, editing, dropTarget) => {
    const info = element('info')
    if (!description) {
      info.replaceChildren(...(editing ? editHint(dropTarget) : [create('span', '', hintText)]))
      return
    }
    const { title, detail, route } = description
    // 機器の名前の途中では折り返さない
    const hops = route.map((name, i) =>
      create('span', 'hop', i < route.length - 1 ? `${name} →` : name)
    )
    info.replaceChildren(
      create('b', '', title),
      ...(detail ? [create('span', '', detail)] : []),
      ...(hops.length ? [create('div', 'route', ...hops)] : [])
    )
  }
)

const updateNews = onChange(String, (found: number) => {
  element('news').hidden = found === 0
  element('news-count').textContent = `新しい機器 ${found}台`
})

const updateDetails = onChange(
  (view: SceneView) => JSON.stringify([view.selected()?.device, view.masked]),
  (view) => {
    const device = view.selected()?.device
    const known = device?.scanned || device?.added ? device : null
    element('details').hidden = !known
    element('know').hidden = !known?.isNew
    element('facts').replaceChildren(...(known ? renderDetails(known, view.masked) : []))
  }
)

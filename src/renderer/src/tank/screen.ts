import type { RigoramaApi } from '../../../shared/ipc'
import { UNAVAILABLE, type MemoryUse } from '../../../shared/pc'
import { NO_DETAIL, type Creature, type ProcessDetail, type ProcessStatus, type ProcessUpdate } from '../../../shared/processes'
import type { WallSettings } from '../../../shared/wallpaper'
import { formatBytes } from '../bytes'
import { create, element, refresh, watchSize } from '../dom'
import { WAITING } from '../pc/model'
import type { Dweller } from './creature'
import { MemoryGauge } from './gauge'
import { AppList, PANEL_ROOM } from './list'
import { MISSED, TankModel } from './model'
import { TankNames } from './names'
import { QuietTimer } from './quiet'
import { cpuShare } from './rows'
import { sampleDetail, SampleProcesses, TANK_SCENES } from './sample'
import { TankSpace } from './space'
import { TankView, type ClearRange } from './view'
import { adviceFor } from './worry'

export const TANK_TITLE = 'プロセスの水槽'

/** PCの画面に重ねて出すのにかける時間(秒)。 */
const COVER_TIME = 0.7
/** 右の欄が水槽の横に並ぶ、窓の幅の下限。style.cssと合わせる。 */
const NARROW = '(width < 900px)'
/** 見本の値を変える間隔(秒)。実際の読み取りと同じ。 */
const SAMPLE_INTERVAL = 1

/** 名前を隠すかと、一覧の並べ方。壁紙と同じものを使い、次に始めたときも引き継ぐ。 */
export type TankLook = Pick<WallSettings, 'masked' | 'order'>

const smooth = (x: number): number => x * x * (3 - 2 * x)

const KIND_LABELS: Record<Creature, string> = {
  small: 'ブラウザー',
  big: 'ゲーム',
  fish: 'そのほかのアプリ',
  shrimp: 'Windowsの裏方や、常駐するもの'
}
const FAILED = 'プロセスを読めませんでした'

/** 動いているプロセスを、水槽の生き物にして見せる画面。PCの画面に重ねて出し、開いている間だけ読む。 */
export class TankScreen {
  isOpen = false
  /** 画面の見え具合(0〜1)。1なら、PCの画面は完全に隠れている。 */
  cover = 0
  private readonly canvas = element<HTMLCanvasElement>('tank-scene')
  private readonly opener = element<HTMLButtonElement>('tank-open')
  private readonly closer = element<HTMLButtonElement>('tank-close')
  private readonly maskButton = element<HTMLButtonElement>('tank-mask')
  private readonly panel = element('tank-detail')
  private readonly names = new TankNames()
  private readonly space = new TankSpace()
  private readonly view: TankView
  private readonly list: AppList
  private readonly gauge = new MemoryGauge()
  private readonly narrow = matchMedia(NARROW)
  private readonly checkRatio: () => void
  private readonly timer = new QuietTimer()

  /** 壁紙と同じ設定。見本の間に変えた分は、入れない。 */
  private look: TankLook = { masked: false, order: 'memory' }
  private model: TankModel | null = null
  private cores = 1
  private memory: MemoryUse | null = null
  private sample = false
  private sampleProcesses: SampleProcesses | null = null
  private sampleAge = 0
  /** 受け取る読み取りの番号。始まるのを待っている間や、閉じた後はnull。 */
  private run: number | null = null
  /** 読み始める依頼の番号。返事を待つ間に閉じたことに気づくために使う。 */
  private request = 0
  /** 選んだ魚の、説明文など。 */
  private detail: ProcessDetail = NO_DETAIL
  private detailRequest = 0
  private failed = false
  /** 最後に描いた時刻と、値が届いた時刻(ミリ秒)。まだなら-Infinity。 */
  private drawnAt = -Infinity
  private receivedAt = -Infinity
  private menuRoom = 0
  /** 消えていた文字と操作部を戻すために、押したところか。 */
  private pressedToWake = false

  constructor(
    private readonly api: RigoramaApi,
    /** 開いたか、閉じた。 */
    private readonly onToggle: () => void,
    /** 何も選んでいないときに、何もない所を押した。 */
    onBlank: () => void,
    /** 名前を隠すか、並べ方を変えた。 */
    onLook: (change: Partial<TankLook>) => void
  ) {
    this.view = new TankView(this.canvas, this.space, this.names)
    this.checkRatio = watchSize(this.canvas, (width, height, ratio) => this.view.resize(width, height, ratio))
    this.list = new AppList(this.narrow, this.names, {
      onHover: (key) => (this.view.hovered = (key && this.model?.apps.get(key)) || null),
      onPick: (key) => this.pick(key, null),
      onCare: (key) => this.pick(key, this.model?.carriers.get(key) ?? null),
      onOrder: (order) => onLook({ order })
    })
    api.onProcessUpdate((update) => {
      if (update.run === this.run) this.receive(update)
    })
    this.opener.addEventListener('click', () => this.open())
    this.canvas.addEventListener('click', ({ clientX, clientY }) => {
      const dweller = this.view.dwellerAt(clientX, clientY)
      if (!dweller && !this.view.chosen) {
        if (!this.pressedToWake) onBlank()
        return
      }
      this.choose(dweller === this.view.chosen ? null : dweller)
    })
    this.closer.addEventListener('click', () => {
      const key = this.view.chosen?.app.key
      this.choose(null)
      if (!key || !this.list.focusRow(key)) this.canvas.focus()
    })
    this.maskButton.addEventListener('click', () => {
      const masked = !this.names.masked
      this.setMasked(masked)
      if (this.sample) return // 架空の名前を出すつもりで、壁紙に本当の名前を出してしまわないようにする
      this.look = { ...this.look, masked }
      onLook({ masked })
    })
    for (const scene of TANK_SCENES) {
      element(`tank-${scene}`).addEventListener('click', () => {
        this.sampleProcesses?.setScene(scene)
        this.showScene()
      })
    }
    addEventListener('pointerdown', () => (this.pressedToWake = this.timer.quiet)) // 下のwakeより先に見る
    for (const type of ['pointermove', 'pointerdown', 'keydown', 'wheel'] as const) {
      addEventListener(type, () => this.wake(), { passive: true })
    }
  }

  /** 保存してあったものか、壁紙を選ぶときに変えたもの。 */
  setLook({ masked, order }: TankLook): void {
    this.look = { masked, order }
    if (!this.sample && masked !== this.names.masked) this.setMasked(masked)
    this.list.setOrder(order)
  }

  private setMasked(masked: boolean): void {
    this.names.masked = masked
    this.maskButton.setAttribute('aria-pressed', String(masked))
    this.list.rename()
    this.showDetail()
  }

  /** 見本と実際のプロセスを切り替える。 */
  setSample(sample: boolean): void {
    if (sample === this.sample) return
    this.leave()
    this.sample = sample
    this.setMasked(this.look.masked)
    element('tank-sample').hidden = element('tank-scenes').hidden = !sample
  }

  /** PCの画面に戻る。読み取りも止める。 */
  leave(): void {
    if (!this.isOpen) return
    this.request++
    this.run = this.sampleProcesses = null
    if (!this.sample) {
      this.api.stopProcesses().catch((error: unknown) => console.error('読み取りを止められない:', error))
    }
    this.choose(null)
    this.view.hovered = null
    this.isOpen = false
    this.wake()
    this.onToggle()
    this.opener.focus()
  }

  /** leftは、メニューの分として左に重なる幅。 */
  frame(seconds: number, left: number, still: boolean): void {
    const change = still ? 1 : seconds / COVER_TIME
    this.cover = this.isOpen ? Math.min(1, this.cover + change) : Math.max(0, this.cover - change)
    this.canvas.style.opacity = String(smooth(this.cover))
    const { model } = this
    if (!model) return
    if (!this.cover && !this.isOpen) {
      this.model = null // 閉じたら、値を捨てる
      this.list.reset()
      return
    }
    this.menuRoom = left
    this.stepSample(seconds)
    if (still) model.arrange()
    else model.step(seconds)
    this.checkRatio()
    this.view.draw(model, still, this.clearRange())
    this.drawnAt = performance.now()
    if (this.isOpen) this.rest(seconds)
  }

  private open(): void {
    if (this.isOpen) return
    this.names.forget()
    this.list.reset()
    this.model = new TankModel(this.space)
    this.failed = false
    this.gauge.show((this.memory = null)) // 前に開いたときの値を見せない
    this.receivedAt = this.drawnAt = -Infinity // 初めの1回は、必ず静かに置く
    this.isOpen = true
    this.onToggle()
    this.canvas.focus()
    this.choose(null)
    this.showText()
    if (this.sample) {
      this.sampleProcesses = new SampleProcesses()
      this.sampleAge = 0
      this.receive(this.sampleProcesses.next())
      this.showScene()
      return
    }
    void this.begin()
  }

  private async begin(): Promise<void> {
    const request = ++this.request
    try {
      const first = await this.api.startProcesses()
      if (request !== this.request) return
      this.run = first.run
      this.receive(first)
    } catch (error) {
      console.error('プロセスを読み始められない:', error)
      if (request !== this.request) return
      this.failed = true
      this.showText()
    }
  }

  private receive({ cores, memory, processes }: ProcessUpdate): void {
    const { model } = this
    if (!model) return
    this.failed = processes === null
    this.cores = cores
    this.memory = memory
    if (processes) this.update(model, processes)
    else if (!this.timer.quiet) this.gauge.show(memory)
    this.showText()
  }

  private update(model: TankModel, processes: readonly ProcessStatus[]): void {
    const now = performance.now()
    const focused = document.activeElement
    // 開いたとき、窓が隠れていた間、PCがスリープしていた間のことは、飛び込みも泡も見せない
    const isLong = (since: number): boolean => now - since > MISSED * 1000
    const missed = isLong(this.receivedAt)
    this.receivedAt = now
    model.receive(processes, missed || isLong(this.drawnAt), missed)
    const { hovered, chosen } = this.view
    if (hovered) this.view.hovered = model.apps.get(hovered.key) ?? null
    if (chosen) {
      const next = model.find(chosen)
      if (next !== chosen) this.choose(next)
    }
    if (!this.timer.quiet) this.showList()
    this.showDetail()
    this.keepFocus(focused)
  }

  private showList(): void {
    this.gauge.show(this.memory)
    if (this.model) this.list.show(this.model.apps, this.cores, this.model.allWorries)
  }

  /** 選んでいた魚や一覧の行が消えたら、キーだけでも続けられるように、焦点を水槽に戻す。 */
  private keepFocus(focused: Element | null): void {
    if (focused && (!focused.isConnected || focused.closest('[hidden]'))) this.canvas.focus()
  }

  private stepSample(seconds: number): void {
    if (!this.sampleProcesses) return
    this.sampleAge += seconds
    if (this.sampleAge < SAMPLE_INTERVAL) return
    this.sampleAge -= SAMPLE_INTERVAL
    this.receive(this.sampleProcesses.next())
  }

  /** メニューと右の欄に隠れていない、左右の範囲。 */
  private clearRange(): ClearRange {
    const { width } = this.space
    if (this.timer.quiet) return [0, width]
    return [this.menuRoom, width - (this.narrow.matches ? 0 : PANEL_ROOM)]
  }

  /** 一覧から選ぶ。whoがなければ、そのアプリの、いちばん働いている1匹にする。 */
  private pick(key: string, who: Dweller | null): void {
    const dweller = who ?? (this.model && this.view.chiefOf(this.model, key, this.clearRange()))
    if (!dweller) return
    this.choose(dweller)
    this.closer.focus()
  }

  private choose(dweller: Dweller | null): void {
    this.view.chosen = dweller
    this.panel.hidden = dweller === null
    this.list.setHidden(dweller !== null)
    element('tank-info').hidden = dweller !== null
    if (dweller) {
      this.view.hovered = null
      void this.describe(dweller)
    } else this.showList()
    this.showDetail()
  }

  /** 説明文などは、選んだときにその分だけを調べる。届くまでは、名前と値だけを出しておく。 */
  private async describe(dweller: Dweller): Promise<void> {
    const request = ++this.detailRequest
    this.detail = NO_DETAIL
    if (this.sample) {
      this.detail = sampleDetail(dweller.app.name, dweller.members.length)
      return
    }
    try {
      const detail = await this.api.describeProcesses(dweller.members.map((p) => p.id))
      if (request !== this.detailRequest || this.view.chosen !== dweller) return
      this.detail = detail
      this.showDetail()
    } catch (error) {
      console.warn('説明文を読めない:', error) // 選ぶ直前に終わった。名前だけを出す
    }
  }

  /** 触らない間、文字と操作部を消す。 */
  private rest(seconds: number): void {
    const focused = document.activeElement
    const keep =
      this.view.chosen !== null ||
      document.querySelector('dialog[open]') !== null ||
      (focused !== null && focused !== document.body && focused !== this.canvas && focused.matches(':focus-visible'))
    if (keep) return this.wake()
    if (!this.timer.step(seconds, this.list.reading)) return
    this.view.hovered = null
    document.body.classList.add('quiet')
  }

  private wake(): void {
    if (!this.timer.wake()) return
    document.body.classList.remove('quiet')
    const focused = document.activeElement
    this.showList() // 消えていた間は、書き換えていない
    if (this.isOpen) this.keepFocus(focused)
  }

  private showText(): void {
    const waiting = !this.failed && this.receivedAt === -Infinity
    const count = (this.model?.count ?? 0).toLocaleString('ja-JP')
    element('tank-note').textContent = this.failed ? FAILED : waiting ? WAITING : '動いているプロセス '
    element('tank-count').textContent = this.failed || waiting ? '' : `${count}個`
  }

  private showScene(): void {
    for (const scene of TANK_SCENES) {
      element(`tank-${scene}`).setAttribute('aria-pressed', String(this.sampleProcesses?.scene === scene))
    }
  }

  private showDetail(): void {
    const { chosen } = this.view
    if (!chosen) return
    const { app, members, memory, cpu } = chosen
    // 説明文から何のアプリかが分かるので、名前と一緒に隠す
    const detail = this.names.hides(app.name) ? NO_DETAIL : this.detail
    const line = (text: string | null, className = ''): HTMLElement[] => (text ? [create('p', className, text)] : [])
    const value = (label: string, text: string): HTMLElement =>
      create('div', '', create('dt', '', label), create('dd', text === UNAVAILABLE ? 'missing' : '', text))
    const together = members.length > 1
    const others = app.count > members.length
    const worry = this.model?.worryOf(chosen)
    refresh(element('tank-facts'), [
      create('h2', '', this.names.app(app)),
      ...line(detail.description, 'description'),
      ...line(detail.company),
      ...(worry ? [create('p', 'worry', create('b', '', worry.reason), adviceFor(worry))] : []),
      create(
        'dl',
        '',
        value('メモリ', formatBytes(memory)),
        value('CPU', cpu === null ? UNAVAILABLE : cpuShare(cpu, this.cores))
      ),
      ...line(KIND_LABELS[app.kind]),
      ...line(together ? `${members.length}個のプロセスを、1匹にまとめています` : null),
      ...line(others ? `同じアプリのプロセス ${app.count}個　合計 ${formatBytes(app.memory)}` : null),
      ...(detail.services.length ? [create('h3', '', 'サービス')] : []),
      ...detail.services.map((service) => create('p', '', service)),
      ...line(detail.moreServices ? `ほか ${detail.moreServices}個` : null)
    ])
  }
}

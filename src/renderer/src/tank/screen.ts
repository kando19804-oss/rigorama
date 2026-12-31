import type { RigoramaApi } from '../../../shared/ipc'
import { UNAVAILABLE, type MemoryUse } from '../../../shared/pc'
import {
  APP_PLACES,
  NO_DETAIL,
  type AppPlace,
  type Creature,
  type ProcessDetail,
  type ProcessStatus,
  type ProcessUpdate
} from '../../../shared/processes'
import type { WallSettings } from '../../../shared/wallpaper'
import { formatBytes } from '../bytes'
import { words } from '../os'
import { create, element, refresh, watchSize } from '../dom'
import { WAITING } from '../pc/model'
import { openPlace } from '../places'
import { MISSED, UNKNOWN_PC, type Census, type PcContext, type Resident } from './census'
import { MemoryGauge } from './gauge'
import type { ClearRange, Habitat } from './habitat'
import { AppList, PANEL_ROOM } from './list'
import { TankNames } from './names'
import { QuietTimer } from './quiet'
import { oldest } from './roster'
import { cpuShare } from './rows'
import { sampleDetail, SampleProcesses, TANK_SCENES } from './sample'
import { spanText, startText } from './since'
import { adviceFor } from './worry'

/** PCの画面に重ねて出すのにかける時間(秒)。 */
const COVER_TIME = 0.7
/** 右の欄が絵の横に並ぶ、窓の幅の下限。style.cssと合わせる。 */
const NARROW = '(width < 900px)'
/** 見本の値を変える間隔(秒)。実際の読み取りと同じ。 */
const SAMPLE_INTERVAL = 1

/** 名前を隠すかと、一覧の並べ方。壁紙と同じものを使い、次に始めたときも引き継ぐ。 */
export type AppsLook = Pick<WallSettings, 'masked' | 'order'>

const smooth = (x: number): number => x * x * (3 - 2 * x)

const KIND_LABELS: Record<Creature, string> = {
  small: 'ブラウザー',
  big: 'ゲーム',
  fish: 'そのほかのアプリ',
  shrimp: `${words.backstage}や、常駐するもの`
}
const FAILED = 'プロセスを読めませんでした'

/**
 * 動いているプロセスを、水槽の生き物、森の木、夜空の星座のどれかにして見せる画面。PCの画面に重ねて出し、開いている間だけ読む。
 * どれも、絵のほかは同じで、同時には開かない。
 */
export class AppsScreen {
  isOpen = false
  /** 画面の見え具合(0〜1)。1なら、PCの画面は完全に隠れている。 */
  cover = 0
  private readonly canvas = element<HTMLCanvasElement>('tank-scene')
  private readonly closer = element<HTMLButtonElement>('tank-close')
  private readonly maskButton = element<HTMLButtonElement>('tank-mask')
  private readonly panel = element('tank-detail')
  private readonly guide = element('tank-info')
  /** 早送りを始めて、戻すボタンと、その間の時計。 */
  private readonly replayButton = element<HTMLButtonElement>('replay')
  private readonly clock = element('replay-clock')
  private readonly names = new TankNames()
  private readonly habitats = Object.fromEntries(
    APP_PLACES.map((place) => [place, openPlace(place, this.canvas, this.names)])
  ) as Record<AppPlace, Habitat>
  /** 今開いているか、最後に開いた場所。 */
  place: AppPlace = 'tank'
  /** 絵の大きさ。 */
  private size: [width: number, height: number, ratio: number] = [1, 1, 1]
  private readonly list: AppList
  private readonly gauge = new MemoryGauge()
  private readonly narrow = matchMedia(NARROW)
  private readonly checkRatio: () => void
  private readonly timer = new QuietTimer()

  /** 壁紙と同じ設定。見本の間に変えた分は、入れない。 */
  private look: AppsLook = { masked: false, order: 'memory' }
  private model: Census | null = null
  private pc: PcContext = UNKNOWN_PC
  private memory: MemoryUse | null = null
  private sample = false
  private sampleProcesses: SampleProcesses | null = null
  private sampleAge = 0
  /** 受け取る読み取りの番号。始まるのを待っている間や、閉じた後はnull。 */
  private run: number | null = null
  /** 読み始める依頼の番号。返事を待つ間に閉じたことに気づくために使う。 */
  private request = 0
  /** 選んだものの、説明文など。 */
  private detail: ProcessDetail = NO_DETAIL
  private detailRequest = 0
  private failed = false
  /** 動きを減らす設定か。 */
  private still = false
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
    onLook: (change: Partial<AppsLook>) => void
  ) {
    this.checkRatio = watchSize(this.canvas, (...size) => {
      this.size = size
      this.view.resize(...size)
    })
    this.list = new AppList(this.narrow, this.habitat.icons, this.names, {
      onHover: (key) => (this.view.hovered = (key && this.model?.apps.get(key)) || null),
      onPick: (key) => this.pick(key, null),
      onCare: (key) => this.pick(key, this.model?.carriers.get(key) ?? null),
      onOrder: (order) => onLook({ order })
    })
    api.onProcessUpdate((update) => {
      if (update.run === this.run) this.receive(update)
    })
    for (const place of APP_PLACES) element(`${place}-open`).addEventListener('click', () => this.open(place))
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
    this.replayButton.addEventListener('click', () => {
      const { replay } = this.habitat
      if (!this.model || !replay) return
      this.choose(null)
      if (replay.isOn) replay.stop()
      else replay.start(this.model, this.still)
    })
    for (const scene of TANK_SCENES) {
      element(`tank-${scene}`).addEventListener('click', () => {
        this.endReplay()
        this.sampleProcesses?.setScene(scene)
        this.showScene()
      })
    }
    addEventListener('pointerdown', () => (this.pressedToWake = this.timer.quiet)) // 下のwakeより先に見る
    for (const type of ['pointermove', 'pointerdown', 'keydown', 'wheel'] as const) {
      addEventListener(type, () => this.wake(), { passive: true })
    }
  }

  get title(): string {
    return this.habitat.title
  }

  private get habitat(): Habitat {
    return this.habitats[this.place]
  }

  private get view(): Habitat['view'] {
    return this.habitat.view
  }

  /** 保存してあったものか、壁紙を選ぶときに変えたもの。 */
  setLook({ masked, order }: AppsLook): void {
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

  /** 早送りか、その後の絵を見せていたら、ふだんの絵に戻して、trueを返す。 */
  endReplay(): boolean {
    const { replay } = this.habitat
    if (!this.isOpen || !replay?.isOn) return false
    this.choose(null)
    replay.stop()
    return true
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
    element(`${this.place}-open`).focus()
  }

  /** leftは、メニューの分として左に重なる幅。 */
  frame(seconds: number, left: number, still: boolean): void {
    this.still = still
    const change = still ? 1 : seconds / COVER_TIME
    this.cover = this.isOpen ? Math.min(1, this.cover + change) : Math.max(0, this.cover - change)
    this.canvas.style.opacity = String(smooth(this.cover))
    const { model } = this
    if (!model) return
    if (!this.cover && !this.isOpen) {
      this.discard()
      return
    }
    this.menuRoom = left
    this.stepSample(seconds)
    if (still) model.arrange()
    else model.step(seconds)
    this.checkRatio()
    if (this.isOpen) this.habitat.replay?.step(seconds, still) // 閉じた後は、消えていく絵を止めておく
    this.showReplay()
    this.view.draw(model, still, this.clearRange())
    this.drawnAt = performance.now()
    if (this.isOpen) this.rest(seconds)
  }

  /** 閉じたら、値と、ためた絵を捨てる。 */
  private discard(): void {
    this.model = null
    this.habitat.replay?.stop(true)
    this.list.reset(this.habitat.icons)
    this.view.release()
  }

  private open(place: AppPlace): void {
    if (this.isOpen) return
    if (this.model) this.discard() // 閉じた絵が消えきる前に、もう片方を開いた
    this.place = place
    const { habitat } = this
    this.view.resize(...this.size)
    this.canvas.setAttribute('aria-label', habitat.label)
    this.names.forget()
    this.list.reset(habitat.icons)
    this.model = habitat.newModel()
    this.failed = false
    this.gauge.show((this.memory = null)) // 前に開いたときの値を見せない
    this.receivedAt = this.drawnAt = -Infinity // 初めの1回は、必ず静かに置く
    this.isOpen = true
    this.showReplay()
    this.onToggle()
    this.canvas.focus()
    this.choose(null)
    this.showText()
    if (this.sample) {
      this.sampleProcesses = new SampleProcesses(Math.random, this.place === 'forest')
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
      const first = await this.api.startProcesses(this.place)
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

  private receive({ cores, memory, signedIn, gpu, processes }: ProcessUpdate): void {
    const { model } = this
    if (!model) return
    this.failed = processes === null
    this.pc = { cores, signedIn, gpu }
    this.memory = memory
    if (processes) this.update(model, processes)
    else if (!this.timer.quiet) this.gauge.show(memory)
    this.showText()
  }

  private update(model: Census, processes: readonly ProcessStatus[]): void {
    const now = performance.now()
    const focused = document.activeElement
    // 開いたとき、窓が隠れていた間、PCがスリープしていた間のことは、出入りの様子を見せない
    const isLong = (since: number): boolean => now - since > MISSED * 1000
    const missed = isLong(this.receivedAt)
    this.receivedAt = now
    model.receive(processes, missed || isLong(this.drawnAt), missed, this.pc)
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
    if (this.model) this.list.show(this.model.apps, this.pc.cores, this.model.allWorries)
  }

  /** 選んでいたものや一覧の行が消えたら、キーだけでも続けられるように、焦点を絵に戻す。 */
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
    const [width] = this.size
    if (this.timer.quiet) return [0, width]
    return [this.menuRoom, width - (this.narrow.matches ? 0 : PANEL_ROOM)]
  }

  /** 一覧から選ぶ。whoがなければ、そのアプリの、いちばん働いているものにする。 */
  private pick(key: string, who: Resident | null): void {
    if (this.habitat.replay?.isOn && !this.habitat.replay.shows(key)) this.endReplay() // その絵には出ていない
    const dweller = who ?? (this.model && this.view.chiefOf(this.model, key, this.clearRange()))
    if (!dweller) return
    this.choose(dweller)
    this.closer.focus()
  }

  private choose(dweller: Resident | null): void {
    this.view.chosen = dweller
    if (this.model) this.model.pinned = dweller?.app.key ?? null
    this.panel.hidden = dweller === null
    this.list.setHidden(dweller !== null)
    this.guide.hidden = dweller !== null
    if (dweller) {
      this.view.hovered = null
      void this.describe(dweller)
    } else this.showList()
    this.showDetail()
  }

  /** 説明文などは、選んだときにその分だけを調べる。届くまでは、名前と値だけを出しておく。 */
  private async describe(dweller: Resident): Promise<void> {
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
    this.view.quiet = true
    document.body.classList.add('quiet')
  }

  private wake(): void {
    if (!this.timer.wake()) return
    this.view.quiet = false
    document.body.classList.remove('quiet')
    const focused = document.activeElement
    this.showList() // 消えていた間は、書き換えていない
    if (this.isOpen) this.keepFocus(focused)
  }

  private showText(): void {
    const waiting = !this.failed && this.receivedAt === -Infinity
    const count = (this.model?.count ?? 0).toLocaleString('ja-JP')
    element('tank-note').textContent = this.failed ? FAILED : waiting ? WAITING : words.running
    element('tank-count').textContent = this.failed || waiting ? '' : `${count}個`
  }

  /** 早送りのボタンと時計と、下の案内。毎コマ呼ばれるので、変わったところだけを書き換える。 */
  private showReplay(): void {
    const { replay, guide } = this.habitat
    const write = (target: HTMLElement, text: string): void => {
      if (target.textContent !== text) target.textContent = text
    }
    const caption = replay?.caption ?? null
    this.clock.classList.toggle('on', caption !== null)
    write(this.guide, caption?.guide ?? guide)
    if (caption) {
      write(element('replay-time'), caption.time)
      write(element('replay-note'), caption.note)
    }
    if (!replay) return
    write(this.replayButton, replay.labels[replay.isOn ? 1 : 0])
    this.replayButton.disabled = !this.model?.apps.size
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
    const age = oldest(members)
    refresh(element('tank-facts'), [
      create('h2', '', this.names.app(app)),
      ...line(detail.description, 'description'),
      ...line(detail.company),
      ...(worry ? [create('p', 'worry', create('b', '', worry.reason), adviceFor(worry))] : []),
      create(
        'dl',
        '',
        value('メモリ', formatBytes(memory)),
        value('CPU', cpu === null ? UNAVAILABLE : cpuShare(cpu, this.pc.cores)),
        ...(this.habitat.tellsAge
          ? [
              value('始めた時刻', age === null ? UNAVAILABLE : startText(new Date(), age / 3600)),
              value('動いている長さ', age === null ? UNAVAILABLE : spanText(age / 3600))
            ]
          : [])
      ),
      ...line(KIND_LABELS[app.kind]),
      ...line(together ? this.habitat.bundleNote(members.length, app.kind) : null),
      ...line(others ? `同じアプリのプロセス ${app.count}個　合計 ${formatBytes(app.memory)}` : null),
      ...(detail.services.length ? [create('h3', '', 'サービス')] : []),
      ...detail.services.map((service) => create('p', '', service)),
      ...line(detail.moreServices ? `ほか ${detail.moreServices}個` : null)
    ])
  }
}

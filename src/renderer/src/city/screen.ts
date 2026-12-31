import type { CityBuilding, CityUpdate } from '../../../shared/city'
import type { MarkedVolume } from '../../../shared/disk'
import type { RigoramaApi } from '../../../shared/ipc'
import { formatStorage } from '../bytes'
import { create, element, watchSize } from '../dom'
import { clamp } from '../color'
import { PointerControl } from '../pointer'
import { RingWatch } from '../ring-watch'
import type { RingSound } from '../sonar'
import { GENRE_LABELS, genreIcon, genreRow, genreTotals } from './genres'
import { CityModel } from './model'
import { CityNames } from './names'
import { SampleWalk } from './sample'
import { CityView } from './view'

export const CITY_TITLE = 'ディスクの街'

/** PCの画面に重ねて出すのにかける時間(秒)。 */
const COVER_TIME = 0.7
/** 数字を書き換える間隔(秒)。 */
const TEXT_INTERVAL = 0.07
/** 調べているフォルダーの名前を替える速さ(1秒あたり)。 */
const NAMES_PER_SECOND = 2.2
/** マウスを止めてから、また回り始めるまでと、ふつうの速さになるまでの時間(秒)。 */
const TURN_WAIT = 4
const TURN_EASE = 2
/** 回る速さ。家の図の何倍か。 */
const TURN_SPEED = 0.5
/** 右の欄が図の横に並ぶ、窓の幅の下限と、その分の幅。style.cssと合わせる。 */
const WIDE = '(width >= 900px)'
const PANEL_ROOM = 310
/** 狭い窓で、下に出す欄の高さの割合。style.cssと合わせる。 */
const SHEET_SHARE = 0.38

const STOP_LABEL = '調べるのをやめる'
const AGAIN_LABEL = 'もう一度調べる'

const smooth = (x: number): number => x * x * (3 - 2 * x)

const KIND_NOTES: Partial<Record<CityBuilding['kind'], string>> = {
  files: 'フォルダーにまとめずに置かれたファイル',
  file: 'ドライブの直下にあるファイル',
  rest: '小さいフォルダーと、小さいファイル',
  locked: '許可がないか、傷んでいて、中を読めませんでした'
}

const count = (n: number): string => Math.round(n).toLocaleString('ja-JP')

const genreNote = ({ name, share }: NonNullable<CityBuilding['genre']>): HTMLElement =>
  create('p', 'genre', genreIcon(name), `${GENRE_LABELS[name]}（容量の${Math.floor(share * 100 + 1e-6)}%）`)

/** ドライブの中身を街にして見せる画面。PCの画面に重ねて出し、閉じたら結果を捨てる。 */
export class CityScreen {
  isOpen = false
  /** 画面の見え具合(0〜1)。1なら、PCの画面は完全に隠れている。 */
  cover = 0
  private readonly canvas = element<HTMLCanvasElement>('city-scene')
  private readonly again = element<HTMLButtonElement>('city-again')
  private readonly maskButton = element<HTMLButtonElement>('city-mask')
  private readonly wakeDialog = element<HTMLDialogElement>('wake')
  private readonly counter = element('city-count')
  private readonly note = element('city-note')
  private readonly info = element('city-info')
  private readonly panel = element('city-detail')
  private readonly names = new CityNames()
  private readonly view: CityView
  private readonly pointer: PointerControl
  private readonly checkRatio: () => void
  private readonly wide = matchMedia(WIDE)

  private volume: MarkedVolume | null = null
  private model: CityModel | null = null
  private sample = false
  private sampleWalk: SampleWalk | null = null
  /** 受け取る走査の番号。始まるのを待っている間や、やめた後はnull。 */
  private run: number | null = null
  /** 実際のドライブの走査を頼んであるか。返事を待っている間も含む。 */
  private requested = false
  /** 走査が始まったと知らされる前に届いた、いちばん新しい途中経過。 */
  private early: CityUpdate | null = null
  /** 走査を始める依頼の番号。返事を待つ間に、別の街へ移ったことに気づくために使う。 */
  private request = 0
  /** 走査を始められなかったか。 */
  private hasFailed = false
  private readonly rings = new RingWatch()
  /** 動きを減らす設定か。輪が出ないので、音も鳴らさない。 */
  private still = false
  /** 街の上でマウスを動かすか、触るかしてからの時間(秒)。 */
  private idle = Infinity
  private right = 0
  /** 見出しの下の端。狭い窓では、行が増えることがある。 */
  private headBottom = 0
  private textAge = Infinity
  private shownDetail = ''
  private shownGenres = ''

  constructor(
    private readonly api: RigoramaApi,
    /** 開いたか、閉じた。 */
    private readonly onToggle: () => void,
    /** 何も選んでいないときに、何もない所を押した。 */
    onBlank: () => void,
    /** 光の輪に合わせて鳴らす音。 */
    private readonly sound: RingSound
  ) {
    this.view = new CityView(this.canvas, this.names)
    this.pointer = new PointerControl(this.canvas, this.view.camera, (x, y) => {
      const id = this.view.buildingAt(x, y)
      if (id === null && this.view.selectedId === null) onBlank()
      else this.select(id === this.view.selectedId ? null : id)
    })
    // ビルを選びやすいように、触っている間は回さない
    for (const type of ['pointermove', 'pointerdown', 'pointerup', 'wheel'] as const) {
      this.canvas.addEventListener(type, () => (this.idle = 0), { passive: true })
    }
    this.checkRatio = watchSize(this.canvas, (width, height, ratio) =>
      this.view.resize(width, height, ratio)
    )
    api.onCityUpdate((update) => {
      if (update.run === this.run) this.receive(update)
      else if (this.run === null) this.early = update
    })
    this.again.addEventListener('click', ({ detail }) => {
      // 二度押しで、やめてすぐ始めたり、始めてすぐやめたりしない
      if (detail > 1) return
      // 押す直前に走査が終わることがあるので、見えていた文字のとおりに動く
      if (this.again.textContent === STOP_LABEL) this.stop()
      else if (this.volume) void this.begin(this.volume, false)
    })
    this.maskButton.addEventListener('click', () => {
      this.names.masked = !this.names.masked
      this.maskButton.setAttribute('aria-pressed', String(this.names.masked))
      this.textAge = Infinity
    })
    element('city-close').addEventListener('click', () => {
      this.select(null)
      this.canvas.focus()
    })
    element('wake-start').addEventListener('click', () => {
      this.wakeDialog.close()
      if (this.volume) void this.begin(this.volume, true)
    })
    element('wake-close').addEventListener('click', () => this.wakeDialog.close())
  }

  /** ドライブの街を見る。休止しているなら、起こしてよいかを先に聞く。 */
  visit(volume: MarkedVolume, asleep: boolean): void {
    this.volume = volume
    if (asleep) this.wakeDialog.showModal()
    else void this.begin(volume, false)
  }

  /** 見本と実際のドライブを切り替える。前の街は閉じる。 */
  setSample(sample: boolean): void {
    if (sample === this.sample) return
    this.leave()
    this.sample = sample
    element('city-sample').hidden = !sample
  }

  /** PCの画面に戻る。走査も止める。 */
  leave(): void {
    if (this.wakeDialog.open) this.wakeDialog.close()
    this.stop() // 開く前に、始まるのを待っていることもある
    if (!this.isOpen) return
    this.select(null)
    this.isOpen = false
    this.onToggle()
    // 焦点を、押したボタンに戻す
    const buttons = [...document.querySelectorAll<HTMLElement>('[data-volume]')]
    buttons.find((b) => b.dataset.volume === this.volume?.id)?.focus()
  }

  private receive(update: CityUpdate): void {
    this.model?.receive(update)
    if (update.state !== 'scanning') this.requested = false
  }

  /** leftは、メニューの分として左に空ける幅。 */
  frame(seconds: number, left: number, still: boolean): void {
    this.still = still
    const change = still ? 1 : seconds / COVER_TIME
    this.cover = this.isOpen ? Math.min(1, this.cover + change) : Math.max(0, this.cover - change)
    this.canvas.style.opacity = String(smooth(this.cover))
    const { model } = this
    if (!model) return
    if (!this.cover && !this.isOpen) {
      this.model = null // 閉じたら、結果を捨てる
      return
    }
    const update = this.sampleWalk?.step(seconds, still)
    if (update) model.receive(update)
    if (still) model.stepStill()
    else model.step(seconds)

    this.checkRatio()
    const { camera } = this.view
    const selected = this.view.selectedId !== null
    const room = selected && this.wide.matches ? PANEL_ROOM : 0
    const rest = room - this.right
    this.right = still || Math.abs(rest) < 0.5 ? room : this.right + rest * (1 - Math.exp(-seconds * 10))
    const sheet = selected && !this.wide.matches ? camera.height * SHEET_SHARE : 0
    camera.setInsets(left, sheet, this.right)
    this.view.reserved = this.reservedAreas(left)
    if (!still) this.turn(seconds, selected)
    this.view.draw(model, smooth(this.cover), still)
    // 閉じた後も、消えていく間は動いている
    const ring = !still && this.rings.saw(model.rings.at(-1) ?? null, model.time)
    if (ring && this.isOpen) this.sound.ping()

    this.textAge += seconds
    if (this.textAge < TEXT_INTERVAL) return
    this.textAge = 0
    this.showText(model)
  }

  /** 触っていない間だけ、ゆっくり回す。ビルを選んでいる間は止めておく。 */
  private turn(seconds: number, selected: boolean): void {
    this.idle += seconds
    const speed = selected ? 0 : clamp((this.idle - TURN_WAIT) / TURN_EASE)
    this.pointer.paused = speed === 0
    this.pointer.autoRotate(seconds * TURN_SPEED * speed)
  }

  /** 見出しと右上のボタン、右の欄に、名札を重ねない。 */
  private reservedAreas(left: number): [number, number, number, number][] {
    const { width, height, narrow } = this.view.camera
    const areas: [number, number, number, number][] = [
      [left, 0, narrow ? width : left + Math.min(520, width * 0.5), this.headBottom],
      [width - 190, 0, width, 72]
    ]
    if (this.right) areas.push([width - this.right - 8, 60, width, height])
    return areas
  }

  private async begin(volume: MarkedVolume, wake: boolean): Promise<void> {
    const request = ++this.request
    this.run = this.early = this.sampleWalk = null
    this.hasFailed = false
    const { drive: name } = volume
    const listed = { used: Math.max(1, volume.total - volume.free), total: volume.total }
    const open = ({ used, total } = listed): void => {
      if (!this.still) this.sound.prepare()
      this.model = new CityModel({ name, used, total })
      this.names.forget()
      this.view.camera.reset()
      this.rings.reset()
      this.select(null)
      this.idle = Infinity // 始めは回しておく
      this.counter.classList.remove('settled')
      this.textAge = Infinity
      if (this.isOpen) return
      this.isOpen = true
      this.onToggle()
      this.canvas.focus()
    }
    if (this.sample) {
      open()
      this.sampleWalk = new SampleWalk(name, listed.used, 0)
      return
    }
    this.requested = true
    try {
      const start = await this.api.startCity(volume.id, wake)
      if (request !== this.request) return
      if (start.status === 'asleep') {
        this.requested = false
        return this.wakeDialog.showModal()
      }
      open(start)
      this.run = start.run
      const early = this.early as CityUpdate | null
      if (early?.run === start.run) this.receive(early)
    } catch (error) {
      console.error('街を始められない:', error)
      if (request !== this.request) return
      this.requested = false
      open()
      this.model?.stop()
      this.hasFailed = true
    }
  }

  /** 走査をやめる。ここまでの街は残す。 */
  private stop(): void {
    this.request++
    this.run = this.sampleWalk = null
    this.model?.stop()
    this.textAge = Infinity
    if (!this.requested) return
    this.requested = false
    this.api.stopCity().catch((error: unknown) => console.error('走査を止められない:', error))
  }

  private select(id: number | null): void {
    this.view.selectedId = id
    this.idle = 0 // 欄を閉じた直後に、待たずに回り出さないようにする
    this.panel.hidden = id === null
    this.shownDetail = ''
    this.textAge = Infinity
  }

  private showText(model: CityModel): void {
    const { drive, state } = model
    const name = this.names.drive(drive.name)
    const finished = state === 'done' && model.settledAt !== null
    element('city-size').textContent = finished
      ? `使用 ${formatStorage(drive.used)}`
      : formatStorage(Math.floor(model.size))
    element('city-files').textContent = `ファイル ${count(model.files)} 個`
    this.counter.classList.toggle('settled', finished)

    const { size } = model.counted
    const missing = Math.max(0, drive.used - size)
    const notes = {
      scanning: `${name} を調べています`,
      done: finished
        ? `${name} ${formatStorage(drive.total)} のうち。${formatStorage(missing)} は、読めなかった分など`
        : `${name} を調べています`,
      stopped: `${name} 途中でやめました。ここまでに数えた分だけを出しています`,
      lost: `${name} が見つからなくなりました。ここまでに数えた分だけを出しています`,
      failed: `${name} の途中で、調べられなくなりました。ここまでに数えた分だけを出しています`
    }
    const note = this.hasFailed ? `${name} を調べられませんでした` : notes[state]
    if (this.note.textContent !== note) this.note.textContent = note // 読み上げを、変わったときだけにする

    if (this.isOpen) this.headBottom = this.note.parentElement!.getBoundingClientRect().bottom + 8
    const scanning = state === 'scanning'
    const again = scanning ? STOP_LABEL : AGAIN_LABEL
    if (this.again.textContent !== again) this.again.textContent = again
    this.info.textContent = this.infoText(model)
    this.showGenres(model)
    this.showDetail(model)
  }

  /** 左のメニューの、ビルの種類の一覧。大きい順に、容量の合計を添える。 */
  private showGenres({ towers }: CityModel): void {
    const totals = genreTotals(towers).map(({ genre, size }) => [genre, formatStorage(size)] as const)
    const key = totals.join()
    if (key === this.shownGenres) return
    this.shownGenres = key
    element('city-genres').hidden = !totals.length
    element('city-genre-list').replaceChildren(...totals.map((row) => genreRow(...row)))
  }

  /** いちばん下の1行。狭い窓では、選んだビルの欄と重なるので出さない。 */
  private infoText(model: CityModel): string {
    const selected = this.view.selectedId !== null
    if (selected && !this.wide.matches) return ''
    if (model.state === 'scanning') return this.growingName(model)
    return selected || !model.towers.length ? '' : 'ビルを押すと、中身が分かります'
  }

  /** 今、大きくなっているビルの1つ。 */
  private growingName({ growing, blocks, time }: CityModel): string {
    const building = growing[Math.floor(time * NAMES_PER_SECOND) % growing.length]
    const block = blocks.find((b) => b.block.id === building?.block)?.block
    return building && block ? `${this.names.block(block)} › ${this.names.building(building)}` : ''
  }

  private showDetail(model: CityModel): void {
    const tower = model.towers.find((t) => t.building.id === this.view.selectedId)
    if (!tower) return
    const { building: b, block } = tower
    const name = this.names.building(b)
    const largest = b.largest.map(({ name, size }, i) => ({ name: this.names.item(name, i), size }))
    const locked = b.kind === 'locked'
    const place = `${this.names.drive(model.drive.name)} › ${this.names.block(block.block)}`
    const key = JSON.stringify([name, place, b.size, b.files, largest, b.genre])
    if (key === this.shownDetail) return
    this.shownDetail = key
    const note = KIND_NOTES[b.kind]
    const most = largest[0]?.size || 1
    element('city-facts').replaceChildren(
      create('h2', '', name),
      create('p', '', place),
      create('p', 'amount', locked ? '不明' : formatStorage(b.size)),
      ...(locked || b.kind === 'file' || (b.size && !b.files) ? [] : [create('p', '', `ファイル ${count(b.files)} 個`)]),
      ...(note ? [create('p', '', note)] : []),
      ...(b.genre ? [genreNote(b.genre)] : []),
      ...(largest.length ? [create('h3', '', '中の大きいもの')] : []),
      ...largest.map((item) => {
        const bar = create('b', '')
        bar.style.width = `${(item.size / most) * 100}%`
        return create(
          'div',
          'volume',
          create('b', '', item.name),
          create('span', '', formatStorage(item.size)),
          create('i', '', bar)
        )
      })
    )
  }
}

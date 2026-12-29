/** 3本目のPV(ディスクの街)の絵。街も走査も、アプリの見本をそのまま動かす。写すのは架空のデータだけ。 */
import { formatBytes } from '../src/renderer/src/bytes'
import { GENRE_LABELS, genreColor } from '../src/renderer/src/city/genres'
import { CityModel, type Tower } from '../src/renderer/src/city/model'
import { CityNames } from '../src/renderer/src/city/names'
import { SampleWalk } from '../src/renderer/src/city/sample'
import { CityView } from '../src/renderer/src/city/view'
import { clamp, rgba, type Rgb } from '../src/renderer/src/color'
import { ICE } from '../src/renderer/src/pc/heat'
import { SamplePc } from '../src/renderer/src/pc/model'
import { PcView } from '../src/renderer/src/pc/view'
import type { Camera } from '../src/renderer/src/scene/camera'
import { easeInOut, easeOut, type Vec3 } from '../src/renderer/src/scene/geometry'
import { DEFAULT_CASE } from '../src/shared/pc'
import {
  CITY_AT,
  FIND_AT,
  FPS,
  GROW_SPEED,
  LOGO_AT,
  PC_AT,
  PICK_AT,
  PRESS_AT,
  SCAN_SPEED,
  SHOTS,
  TALL_AT,
  WHOLE_AT,
  type ShotName
} from './city-timeline'
import {
  along,
  DIM,
  drawArrow,
  drawEnding,
  drawGrain,
  drawIcon,
  drawLine,
  drawShade,
  FONT,
  HEIGHT,
  INK,
  LEFT,
  lerp,
  loadFonts,
  LOGO,
  ramp,
  RATIO,
  ring,
  SCENE,
  TEXT_ROOM,
  WIDTH,
  YELLOW,
  type Caption,
  type G,
  type Movie
} from './parts'

const GB = 2 ** 30
const HOT = '#ff6a55'
const LINE = '#24434b'
const PINK: Rgb = [255, 120, 196]
const DRIVES = {
  C: { name: 'C:', used: 518 * GB, total: 930 * GB },
  D: { name: 'D:', used: 622 * GB, total: 1862 * GB }
}
/** 街でいちばん高いカジノ。 */
const TALLEST = '星海オデッセイ'

const color = (name: ShotName): (() => Rgb) => () => (name === 'game' ? PINK : genreColor(name))
const SHOT_LINES: Record<ShotName, Pick<Caption, 'lines' | 'mark'>> = {
  game: { lines: ['ゲームは、', 'カジノ。'], mark: { text: 'カジノ', color: color('game') } },
  video: { lines: ['動画は、', '映画館。'], mark: { text: '映画館', color: color('video') } },
  music: { lines: ['音楽は、', '光るメーター。'], mark: { text: '光るメーター', color: color('music') } },
  tool: { lines: ['ツールは、', '工場。'], mark: { text: '工場', color: color('tool') } },
  store: { lines: ['圧縮ファイルは、', '倉庫。'], mark: { text: '倉庫', color: color('store') } }
}
/** 大写しで見せるビルと、向き、寄り具合。 */
const SHOT_VIEWS: Record<ShotName, { drive: 'C' | 'D'; tower: string; up: number; yaw: number; zoom: number }> = {
  game: { drive: 'C', tower: 'Dragon Vale', up: 0.75, yaw: 0.62, zoom: 3.1 },
  video: { drive: 'D', tower: '組み立て動画', up: 0.72, yaw: 3.86, zoom: 3.9 },
  music: { drive: 'D', tower: 'ライブラリ', up: 0.5, yaw: 5.5, zoom: 4.3 },
  tool: { drive: 'C', tower: 'RenderMill', up: 0.5, yaw: 3.8, zoom: 3.7 },
  store: { drive: 'D', tower: 'linux-lab', up: 0.55, yaw: 2.5, zoom: 3.6 }
}

const CAPTIONS: readonly Caption[] = [
  { from: -1, to: PC_AT - 0.3, lines: ['これ、', 'Cドライブの中身。'], mark: { text: 'Cドライブ', color: () => YELLOW } },
  { from: PC_AT, to: CITY_AT - 0.1, lines: ['「街を見る」を、', '押すと。'] },
  { from: CITY_AT + 0.35, to: TALL_AT - 0.3, lines: ['フォルダーが、', 'ビルになる。'] },
  { from: TALL_AT, to: SHOTS[0]!.at - 0.25, lines: ['大きいほど、', '高くなる。'] },
  ...SHOTS.map(({ at, name }, i): Caption => ({ from: at - 0.05, to: (SHOTS[i + 1]?.at ?? FIND_AT) - 0.12, ...SHOT_LINES[name] })),
  { from: FIND_AT, to: WHOLE_AT - 0.3, lines: ['場所を取ってる', '犯人も、分かる。'], mark: { text: '犯人', color: () => [255, 140, 115] } },
  { from: WHOLE_AT, to: LOGO_AT - 0.65, lines: ['あなたのPCは、', 'どんな街？'], mark: { text: 'どんな街', color: () => YELLOW } }
]

/** 視点を決めるために、外から触るところ。 */
interface Aim {
  update: Camera['update']
  centerX: number
  centerY: number
}

/** 決めた場所が、画面の決めたところに来るように写す。 */
class Lens {
  readonly canvas = document.createElement('canvas')
  readonly view: CityView
  private target: { at: Vec3; to: readonly [number, number]; pull: number } | null = null

  constructor() {
    this.view = new CityView(this.canvas, new CityNames())
    this.view.resize(SCENE.width, SCENE.height, SCENE.ratio)
    const { camera } = this.view
    const aim = camera as unknown as Aim
    const update = camera.update.bind(camera)
    aim.update = (...args) => {
      update(...args)
      if (!this.target) return
      const { at, to, pull } = this.target
      const [x, y] = camera.project(at)
      aim.centerX += (to[0] - x) * pull
      aim.centerY += (to[1] - y) * pull
    }
  }

  /** pullは、図の真ん中(0)から、その場所(1)へ寄る度合い。 */
  look(at: Vec3 | null, to: readonly [number, number] = [650, 280], pull = 1): void {
    this.target = at && { at, to, pull }
  }
}

function built(name: keyof typeof DRIVES): CityModel {
  const drive = DRIVES[name]
  const model = new CityModel(drive)
  model.receive(new SampleWalk(drive.name, drive.used, 1).step(0, true)!)
  // 生えきって、動きが落ち着くまで進めておく
  for (let i = 0; i < 40 * FPS; i++) model.step(1 / FPS)
  return model
}

export class CityFilm implements Movie {
  private readonly g: G
  private readonly pc = new SamplePc()
  private readonly pcCanvas = document.createElement('canvas')
  private readonly pcView = new PcView(this.pcCanvas, DEFAULT_CASE)
  private readonly lens = new Lens()
  /** できあがった街と、目の前で生えていく街。 */
  private readonly ready = { C: built('C'), D: built('D') }
  private readonly growing = new CityModel(DRIVES.C)
  private readonly walk = new SampleWalk('C:', DRIVES.C.used, 1)

  static async create(canvas: HTMLCanvasElement): Promise<CityFilm> {
    const words = [CAPTIONS, GENRE_LABELS]
    const others =
      'ディスク正常空き使用ファイル個残りの寿命容量中の大きいもの街を見るサンプル星海オデッセイ荒野の開拓者幻影街ロケットサッカー旅の記録組み立て動画運動会素材書き出し予告編仮想マシン写真ドキュメント音楽ダウンロードデスクトップ旧から録音サントラ練習ライブラリ仕事見積もり図面納品打ち合わせ年度開発直下その他映像のデータは架空です。時間は縮めていますWindowsアプリGitHubで公開中無料試作版 0123456789.,:/%()（）●ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz$'
    await loadFonts(JSON.stringify(words) + others)
    return new CityFilm(canvas)
  }

  private constructor(canvas: HTMLCanvasElement) {
    this.g = canvas.getContext('2d')!
    this.pc.setMode('idle')
    for (let i = 0; i < 8 * FPS; i++) this.pc.step(1 / FPS, true)
    this.pcView.resize(SCENE.width, SCENE.height, SCENE.ratio, { top: 20, bottom: 20, right: 0 })
    this.pcView.camera.setLeft(TEXT_ROOM)
  }

  step(i: number): void {
    const t = i / FPS
    if (i) {
      this.pc.step(1 / FPS, true)
      this.ready.C.step(1 / FPS)
      this.ready.D.step(1 / FPS)
    }
    if (t < CITY_AT) return
    const update = this.walk.step(SCAN_SPEED / FPS)
    if (update) this.growing.receive(update)
    this.growing.step(GROW_SPEED / FPS)
  }

  draw(t: number): void {
    const { g } = this
    g.setTransform(RATIO, 0, 0, RATIO, 0, 0)
    g.globalAlpha = 1
    g.textBaseline = 'alphabetic'
    if (t >= LOGO_AT) drawEnding(g, t, 'Windowsアプリ　無料の試作版をGitHubで公開中')
    else {
      this.drawScene(t)
      drawShade(g)
      this.drawDisk(t)
      this.drawCount(t)
      this.drawFacts(t)
      this.drawCaptions(t)
      this.drawNote(t)
      this.drawCursor(t)
      this.drawLeaving(t)
    }
    drawGrain(g, Math.round(t * FPS))
  }

  // ---- 図 ----

  private drawScene(t: number): void {
    if (t < PC_AT) this.drawHook(t)
    else if (t < CITY_AT) this.drawPc(t)
    else if (t < SHOTS[0]!.at) this.drawGrowing(t)
    else if (t < FIND_AT) this.drawShot(t)
    else this.drawFound(t)
    // 場面が切り替わった瞬間に、少しだけ光らせる
    const cut = [PC_AT, CITY_AT, ...SHOTS.map((s) => s.at), FIND_AT].filter((at) => at <= t).at(-1)
    const flash = cut === undefined ? 0 : 1 - (t - cut) / 0.22
    if (flash <= 0) return
    this.g.fillStyle = `rgba(190,240,250,${flash ** 2 * 0.2})`
    this.g.fillRect(0, 0, WIDTH, HEIGHT)
  }

  private show(model: CityModel): void {
    this.lens.view.draw(model, 1, false)
    this.g.drawImage(this.lens.canvas, 0, 0, WIDTH, HEIGHT)
  }

  private tower(model: CityModel, name: string): Tower {
    return model.towers.find((t) => t.building.name === name)!
  }

  private place(model: CityModel, name: string, up: number): Vec3 {
    const { area, height } = this.tower(model, name)
    return [area.x, height * up, area.z]
  }

  /** 始まり。いちばん高いカジノを、下から見上げるように寄せて写す。 */
  private drawHook(t: number): void {
    const { lens } = this
    const { camera } = lens.view
    lens.view.reserved = [[0, 0, 420, SCENE.height]]
    camera.setInsets(300, 0)
    camera.yaw = 0.5 + t * 0.09
    camera.pitch = 0.4
    camera.zoom = 2.35 - t * 0.12
    lens.look(this.place(this.ready.C, TALLEST, 0.68), [655, 270])
    this.show(this.ready.C)
  }

  private drawPc(t: number): void {
    const { g, pcView: view } = this
    view.camera.yaw = 0.7
    view.camera.update(this.pc.clock, 1, false)
    const [x, y] = view.camera.project(0, 0, 0)
    view.camera.centerX += 704 - x
    view.camera.centerY += 276 - y
    view.draw(this.pc, 1, false)
    const push = 1 + easeInOut(ramp(t, PRESS_AT, CITY_AT - PRESS_AT)) * 0.35
    g.save()
    g.translate(840, 360)
    g.scale(push, push)
    g.translate(-840, -360)
    g.drawImage(this.pcCanvas, 0, 0, WIDTH, HEIGHT)
    g.restore()
    g.fillStyle = `rgba(7,21,26,${easeInOut(ramp(t, PRESS_AT + 0.05, CITY_AT - PRESS_AT - 0.05))})`
    g.fillRect(0, 0, WIDTH, HEIGHT)
  }

  private drawGrowing(t: number): void {
    const { lens } = this
    const { camera } = lens.view
    const since = t - CITY_AT
    lens.view.reserved = [[0, 0, 400, SCENE.height]]
    camera.setInsets(300, 0)
    camera.yaw = 0.15 + since * 0.13
    camera.pitch = along(t, [[CITY_AT, 0.62], [SHOTS[0]!.at, 0.44]])
    camera.zoom = along(t, [[CITY_AT, 1.35], [TALL_AT, 1.5], [SHOTS[0]!.at, 1.42]])
    lens.look([0, 0.9, 0], [645, 300], 1)
    this.show(this.growing)
  }

  private drawShot(t: number): void {
    const { lens } = this
    const { camera } = lens.view
    const { at, name } = SHOTS.filter((s) => s.at <= t).at(-1)!
    const { drive, tower, up, yaw, zoom } = SHOT_VIEWS[name]
    const since = t - at
    const model = this.ready[drive]
    lens.view.reserved = [[0, 0, 430, SCENE.height]]
    camera.setInsets(300, 0)
    camera.yaw = yaw + since * 0.12
    camera.pitch = 0.42
    camera.zoom = zoom * (1 + since * 0.05 + Math.exp(-since * 9) * 0.06)
    lens.look(this.place(model, tower, up), [655, 285])
    this.show(model)
  }

  /** いちばん高いビルを押して、中身を見る。その後、全体まで引く。 */
  private drawFound(t: number): void {
    const { lens } = this
    const { view } = lens
    const { camera } = view
    const model = this.ready.C
    const pull = easeInOut(ramp(t, WHOLE_AT - 0.15, 1.5))
    view.reserved = [[0, 0, 420, SCENE.height]]
    view.selectedId = t >= PICK_AT && t < WHOLE_AT - 0.1 ? this.tower(model, TALLEST).building.id : null
    camera.setInsets(300, 0)
    camera.yaw = 0.95 - (t - FIND_AT) * 0.03 - pull * 0.22
    camera.pitch = lerp(0.42, 0.5, pull)
    camera.zoom = lerp(1.75, 1.32, pull)
    const near = this.place(model, TALLEST, 0.5)
    const far: Vec3 = [0, 1, 0]
    lens.look([0, 1, 2].map((i) => lerp(near[i]!, far[i]!, pull)) as Vec3, [lerp(660, 645, pull), lerp(290, 322, pull)])
    this.show(model)
    view.selectedId = null
  }

  // ---- 文字と欄 ----

  private drawCaptions(t: number): void {
    for (const c of CAPTIONS) {
      if (t < c.from || t > c.to + 0.3) continue
      const quick = SHOTS.some((s) => Math.abs(c.from + 0.05 - s.at) < 1e-6)
      const gone = easeInOut(ramp(t, c.to, quick ? 0.12 : 0.3))
      if (gone >= 1) continue
      c.lines.forEach((line, i) => drawLine(this.g, t, c, line, 156 + i * 72, i * 0.12, gone))
    }
  }

  private panel(x: number, y: number, width: number, height: number, alpha: number): void {
    const { g } = this
    g.globalAlpha = alpha
    g.beginPath()
    g.roundRect(x, y, width, height, 10)
    g.fillStyle = 'rgba(5,17,21,.86)'
    g.fill()
    g.strokeStyle = LINE
    g.lineWidth = 1.5
    g.stroke()
  }

  private write(text: string, x: number, y: number, font: string, fill: string, align: CanvasTextAlign = 'left'): void {
    const { g } = this
    g.font = `${font} ${FONT}`
    g.fillStyle = fill
    g.textAlign = align
    g.fillText(text, x, y)
  }

  /** PCの画面の「ディスク」の欄。言葉は src/renderer/src/pc/disk-panel.ts と合わせる。 */
  private drawDisk(t: number): void {
    const { g } = this
    const alpha = easeOut((t - PC_AT) / 0.3) * (1 - ramp(t, PRESS_AT + 0.12, 0.18))
    if (alpha <= 0) return
    const { x, y, width } = DISK
    this.panel(x, y, width, DISK.height, alpha)
    this.write('サンプルSSD 1TB', x + 22, y + 44, '600 25px', INK)
    this.write('● 正常', x + width - 22, y + 44, '600 23px', rgba(ICE, 1), 'right')
    this.write('SSD　35℃　残りの寿命 97%', x + 22, y + 78, '400 21px', DIM)
    this.write('C:', x + 22, y + 132, '700 24px', INK)
    this.write('空き 412 GB / 930 GB', BUTTON.x - 20, y + 132, '400 21px', DIM, 'right')
    const bar = BUTTON.x - 20 - (x + 22)
    g.fillStyle = '#17343c'
    g.fillRect(x + 22, y + 146, bar, 9)
    g.fillStyle = '#62d6f0'
    g.fillRect(x + 22, y + 146, (bar * 518) / 930, 9)
    const pressed = t >= PRESS_AT ? Math.exp(-(t - PRESS_AT) * 10) : 0
    g.beginPath()
    g.roundRect(BUTTON.x, BUTTON.y, BUTTON.width, BUTTON.height, 8)
    g.fillStyle = pressed ? HOT : '#0e252c'
    g.fill()
    g.strokeStyle = HOT
    g.lineWidth = 2
    g.stroke()
    this.write('街を見る', BUTTON.x + BUTTON.width / 2, BUTTON.y + 36, '600 23px', pressed ? '#1d0603' : HOT, 'center')
    g.globalAlpha = 1
  }

  /** 調べている間の、増えていく容量とファイル数。 */
  private drawCount(t: number): void {
    const { g, growing } = this
    const alpha = easeOut((t - CITY_AT - 0.6) / 0.4) * (1 - ramp(t, SHOTS[0]!.at - 0.25, 0.2))
    if (alpha <= 0) return
    g.globalAlpha = alpha
    const done = growing.state === 'done' && growing.settledAt !== null
    this.write(done ? `使用 ${formatBytes(DRIVES.C.used)}` : formatBytes(Math.floor(growing.size)), LEFT, 330, '700 46px', INK)
    this.write(`ファイル ${Math.round(growing.files).toLocaleString('ja-JP')} 個`, LEFT, 372, '600 26px', DIM)
    g.globalAlpha = 1
  }

  /** 押したビルの中身。言葉は src/renderer/src/city/screen.ts と合わせる。 */
  private drawFacts(t: number): void {
    const { g } = this
    const alpha = easeOut((t - PICK_AT) / 0.3) * (1 - ramp(t, WHOLE_AT - 0.3, 0.2))
    if (alpha <= 0) return
    const { building: b } = this.tower(this.ready.C, TALLEST)
    const { x, y, width } = FACTS
    this.panel(x, y, width, FACTS.height, alpha)
    this.write(b.name, x + 22, y + 42, '600 25px', INK)
    this.write('C: › Program Files (x86)', x + 22, y + 72, '400 19px', DIM)
    this.write(formatBytes(b.size * easeOut((t - PICK_AT) / 0.7)), x + 22, y + 128, '700 46px', INK)
    if (b.genre) {
      const share = Math.floor(b.genre.share * 100)
      this.write(`${GENRE_LABELS[b.genre.name]}（容量の${share}%）`, x + 22, y + 164, '600 21px', rgba(PINK, 1))
    }
    this.write('中の大きいもの', x + 22, y + 204, '600 19px', DIM)
    const most = b.largest[0]!.size
    b.largest.slice(0, 3).forEach((item, i) => {
      const top = y + 232 + i * 38
      const shown = easeOut((t - PICK_AT - 0.25 - i * 0.1) / 0.5)
      this.write(item.name, x + 22, top, '600 19px', INK)
      this.write(formatBytes(item.size), x + width - 22, top, '400 19px', DIM, 'right')
      g.fillStyle = '#17343c'
      g.fillRect(x + 22, top + 9, width - 44, 6)
      g.fillStyle = '#62d6f0'
      g.fillRect(x + 22, top + 9, ((width - 44) * item.size * shown) / most, 6)
    })
    g.globalAlpha = 1
  }

  private drawNote(t: number): void {
    const { g } = this
    g.globalAlpha = 0.75 * (1 - ramp(t, LOGO_AT - 0.6, 0.3))
    this.write('映像のデータは架空です。時間は縮めています', LEFT, 690, '400 16px', DIM)
    g.globalAlpha = 1
  }

  private drawCursor(t: number): void {
    const { g } = this
    const button = [BUTTON.x + BUTTON.width * 0.62, BUTTON.y + BUTTON.height * 0.66] as const
    const move = (from: readonly [number, number], to: readonly [number, number], at: number, press: number, end: number): void => {
      if (t < at || t > end) return
      const p = easeInOut(ramp(t, at + 0.15, press - at - 0.25))
      const [x, y] = [lerp(from[0], to[0], p), lerp(from[1], to[1], p)]
      const since = t - press
      if (since >= 0 && since < 0.45) ring(g, x, y, 10 + easeOut(since / 0.45) * 34, ICE, 1 - since / 0.45)
      const size = since >= 0 ? 1 - Math.exp(-since * 14) * 0.16 : 1
      drawArrow(g, x, y, 1.75 * size, Math.min(ramp(t, at, 0.2), 1 - ramp(t, end - 0.2, 0.2)))
    }
    move([760, 640], button, PC_AT + 0.2, PRESS_AT, CITY_AT)
    move([1120, 640], [895, 372], FIND_AT + 0.2, PICK_AT, WHOLE_AT - 0.2)
  }

  /** 最後は暗くなり、街の真ん中からアイコンが出てくる。 */
  private drawLeaving(t: number): void {
    const { g } = this
    const p = easeInOut(ramp(t, LOGO_AT - 0.5, 0.5))
    if (!p) return
    g.fillStyle = `rgba(7,21,26,${p})`
    g.fillRect(0, 0, WIDTH, HEIGHT)
    g.globalAlpha = clamp(p * 3)
    drawIcon(g, lerp(853, LOGO.x, p), lerp(400, LOGO.y, p), lerp(30, LOGO.size, p), 1, 1)
    g.globalAlpha = 1
  }
}

const DISK = { x: LEFT, y: 300, width: 500, height: 184 }
const BUTTON = { x: LEFT + 500 - 22 - 116, y: 300 + 100, width: 116, height: 56 }
const FACTS = { x: LEFT, y: 268, width: 430, height: 340 }

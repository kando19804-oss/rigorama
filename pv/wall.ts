/** 5本目のPV(PCの状態を映す壁紙)の絵。写すのは架空のデータだけ。 */
import { clamp, mix, rgba, type Rgb } from '../src/renderer/src/color'
import { openForest } from '../src/renderer/src/forest/forest'
import { ICE } from '../src/renderer/src/pc/heat'
import { SamplePc } from '../src/renderer/src/pc/model'
import { PcView } from '../src/renderer/src/pc/view'
import { easeInOut, easeOut, easeOutBack } from '../src/renderer/src/scene/geometry'
import { openSky } from '../src/renderer/src/sky/sky'
import type { Habitat } from '../src/renderer/src/tank/habitat'
import { TankNames } from '../src/renderer/src/tank/names'
import { openTank } from '../src/renderer/src/tank/tank'
import { APP_NAME, COPYRIGHT } from '../src/shared/app'
import { DEFAULT_CASE } from '../src/shared/pc'
import {
  ALL_AT,
  ASK_AT,
  AURORA_AT,
  AURORA_TIME,
  CHIEF_AT,
  DEER_AT,
  DOT_GAP,
  FOREST_AT,
  FPS,
  LOGO_AT,
  NAMES_AT,
  NAMES_GAP,
  OPEN_AT,
  OPEN_PRESS,
  PC_AT,
  PLAY_AT,
  PLAY_PRESS,
  QUIET_AT,
  SKY_AT,
  STARS_AT,
  TANK_AT,
  WALK_AT
} from './wall-timeline'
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
  WIDTH,
  YELLOW,
  type Caption,
  type G,
  type Movie
} from './parts'
import { Pool, put } from './tank'
import { drawDesk, drawList, drawReadouts, drawWindow, EDITOR, GAME, iconAt, TASKBAR, type Press } from './wall-desk'
import { ForestStage, SkyStage, stopClock, unhurried } from './wall-stages'

const AURORA: Rgb = [110, 255, 190]
/** オーロラが、真ん中でいちばん明るくなる時刻(秒)。 */
const GLOWING = 160
const CORES = 20
/** 言葉を置く、デスクトップのアイコンの右。 */
const BESIDE = 172
/** 開いて見せるアプリ。 */
const EDITOR_APP = 'codepad'

interface Words extends Caption {
  y: number
  /** 文字の大きさの割合。 */
  scale?: number
  /** 下に小さく添える言葉。 */
  sub?: string
}

const COUNTED = [
  [SKY_AT, '星空も、'],
  [TANK_AT, '水槽も、'],
  [PC_AT, 'PCの中身も、'],
  [FOREST_AT, '森も、']
] as const

/** 「こうすると」を先に出し、「こうなる」は、起きた瞬間に出す。 */
const CAPTIONS: readonly Words[] = [
  {
    ...{ from: -1, to: OPEN_AT - 0.3, lines: ['この壁紙、', 'PCの状態を映しています。'], mark: { text: 'PCの状態', color: () => YELLOW } },
    ...{ y: 176, scale: 1.02, sub: '星座1つが、動いているアプリ1つです' }
  },
  { from: OPEN_AT, to: PLAY_AT - 0.3, lines: ['アプリを開くと、'], y: 170 },
  { from: STARS_AT, to: PLAY_AT - 0.3, lines: ['星が増える。'], mark: { text: '星', color: () => ICE }, y: 252, scale: 1.2 },
  { from: PLAY_AT, to: QUIET_AT - 0.3, lines: ['ゲームを始めると、'], y: 170 },
  { from: AURORA_AT, to: QUIET_AT - 0.3, lines: ['オーロラ。'], mark: { text: 'オーロラ', color: () => AURORA }, y: 252, scale: 1.2 },
  { from: QUIET_AT + 0.15, to: SKY_AT - 0.3, lines: ['PCが静かだと、'], y: 170 },
  { from: DEER_AT, to: SKY_AT - 0.3, lines: ['鹿が来る。'], mark: { text: '鹿', color: () => YELLOW }, y: 252, scale: 1.2 },
  // 壁紙が替わるのに合わせて、1行ずつ足す
  ...COUNTED.map(([from, line], i): Words => ({ from, to: ASK_AT - 0.3, lines: [line], y: 132 + i * 72 })),
  { from: ALL_AT, to: ASK_AT - 0.3, lines: ['全部、壁紙で動きます。'], mark: { text: '全部', color: () => YELLOW }, y: 438, scale: 1.12 },
  { from: ASK_AT + 0.05, to: LOGO_AT - 0.65, lines: ['あなたのPCは、', '今どんな景色？'], y: 200, scale: 1.2 }
]

/** 星座に付ける、アプリの名前。 */
const FIGURES = ['webpanel', 'webfox', 'chatterbox', 'padlight'] as const

const PRESSES: readonly Press[] = [
  { index: EDITOR, at: OPEN_PRESS },
  { index: GAME, at: PLAY_PRESS }
]

/** 時間の中の、ひと続きの壁紙。始まりに作り、終わったら捨てる。 */
interface Layer {
  from: number
  to: number
  create(): Act
}

interface Act {
  step(t: number): void
  /** 壁紙と、その上に出る一覧や数字。 */
  draw(g: G, t: number): void
}

const isNow = (t: number, at: number): boolean => t >= at - 1e-9 && t < at + 1 / FPS - 1e-9
const iconsOf = (open: (canvas: HTMLCanvasElement, names: TankNames, isWall?: boolean) => Habitat): Habitat['icons'] =>
  open(document.createElement('canvas'), new TankNames(), true).icons

/** 星座の下に、名札を付ける。 */
function nameFigure(g: G, sky: SkyStage, name: string, t: number, at: number, end: number): void {
  const figure = sky.figureOf(name)
  if (!figure || t < at) return
  const { x, bottom } = sky.figureAt(figure)
  drawTag(g, name, figure.app.count, figure.app.look.color, [x, bottom + 24], ramp(t, at, 0.3), 1 - ramp(t, end, 0.25))
}

/** オーロラの出ている、星空の壁紙。 */
function glowingSky(names: readonly string[] = []): Act {
  const sky = new SkyStage({ seed: 4, time: GLOWING, isGaming: true })
  const icons = iconsOf(openSky)
  return {
    step: () => sky.step(),
    draw(g, t) {
      sky.show(g)
      drawList(g, { apps: sky.model.apps, icons, cores: CORES })
      names.forEach((name, i) => nameFigure(g, sky, name, t, NAMES_AT + i * NAMES_GAP, OPEN_AT - 0.2))
    }
  }
}

function tank(seed: number, x: number): Act {
  const pool = new Pool({ seed, zoom: 1, lively: 0.4 })
  const [game] = pool.add('starharbor', 'big', 1, 9000, 420, true)
  put(game!, x, 4.6, 0.9, false, 1.5)
  game!.activity = 0.95
  const icons = iconsOf(openTank)
  return {
    step: () => pool.step(),
    draw(g) {
      pool.show(g, 1, [480, 270], [640, 360])
      drawList(g, { apps: pool.model.apps, icons, cores: CORES })
    }
  }
}

function forest(walks: boolean): Act {
  const stage = new ForestStage(12, 2.5)
  const icons = iconsOf(openForest)
  return {
    step(t) {
      stage.step()
      if (walks && isNow(t, WALK_AT)) stage.walk({ from: { x: 2.7, d: 12.5 }, to: { x: 0.35, d: 11 } })
    },
    draw(g) {
      stage.show(g)
      drawList(g, { apps: stage.model.apps, icons, cores: CORES })
    }
  }
}

const LAYERS: readonly Layer[] = [
  { from: 0, to: OPEN_AT + 0.3, create: () => glowingSky(FIGURES) },
  {
    from: OPEN_AT,
    to: QUIET_AT + 0.3,
    create() {
      const sky = new SkyStage({ seed: 4, time: GLOWING - AURORA_AT - AURORA_TIME + OPEN_AT, closed: [EDITOR_APP] })
      const icons = iconsOf(openSky)
      return {
        step(t) {
          sky.glow = easeInOut(ramp(t, AURORA_AT - 0.1, AURORA_TIME))
          sky.step()
          if (isNow(t, STARS_AT)) sky.open(EDITOR_APP)
          if (isNow(t, CHIEF_AT)) sky.play()
          const opened = sky.figureOf(EDITOR_APP)
          if (opened && t < STARS_AT + 2) sky.connect(opened, t - STARS_AT, DOT_GAP)
        },
        draw(g, t) {
          sky.show(g)
          const strength = 1 - ramp(t, STARS_AT + 1.6, 0.8)
          drawList(g, { apps: sky.model.apps, icons, cores: CORES, fresh: { name: EDITOR_APP, strength } })
          nameFigure(g, sky, EDITOR_APP, t, STARS_AT + 0.45, PLAY_AT - 0.2)
        }
      }
    }
  },
  { from: QUIET_AT, to: SKY_AT + 0.3, create: () => forest(true) },
  { from: SKY_AT, to: TANK_AT + 0.3, create: () => glowingSky() },
  {
    from: TANK_AT,
    to: PC_AT + 0.3,
    create: () => tank(3, 3.4)
  },
  {
    from: PC_AT,
    to: FOREST_AT + 0.3,
    create() {
      const pc = new SamplePc()
      const canvas = document.createElement('canvas')
      const view = new PcView(canvas, DEFAULT_CASE)
      pc.setMode('game')
      for (let i = 0; i < 24 * FPS; i++) pc.step(1 / FPS, true)
      view.resize(SCENE.width, SCENE.height, SCENE.ratio, { top: 26, bottom: 170, right: 0 })
      view.camera.setLeft(330) // 言葉と重ねない
      return {
        step: () => pc.step(1 / FPS, true),
        draw(g) {
          view.draw(pc, 1, false)
          g.drawImage(canvas, 0, 0, WIDTH, HEIGHT)
          drawReadouts(g, pc)
        }
      }
    }
  },
  { from: FOREST_AT, to: ASK_AT + 0.3, create: () => forest(false) },
  { from: ASK_AT, to: LOGO_AT, create: () => tank(41, 2.2) }
]
const CUTS = LAYERS.slice(1).map(({ from }) => from)
/** 前の壁紙の上に、次の壁紙が現れるまでの時間(秒)。 */
const FADE = 0.2

/** 画面に寄るカメラ。デスクトップごと大きくする。 */
function cameraAt(t: number): { zoom: number; focus: readonly [number, number]; to: readonly [number, number] } {
  // 増えた星座
  if (t >= STARS_AT && t < PLAY_AT + 0.6) {
    return { zoom: along(t, [[STARS_AT + 0.15, 1], [STARS_AT + 1.2, 1.5], [PLAY_AT - 0.4, 1.54], [PLAY_AT + 0.5, 1]]), focus: [724, 236], to: [850, 330] }
  }
  // 鹿。右の一覧は、画面の外へ出す
  if (t >= QUIET_AT && t < SKY_AT) {
    return { zoom: along(t, [[WALK_AT + 0.4, 1], [DEER_AT + 1.4, 1.72], [SKY_AT, 1.78]]), focus: [690, 420], to: [970, 410] }
  }
  if (t >= ASK_AT) return { zoom: lerp(1.07, 1, easeOut(ramp(t, ASK_AT, 2.4))), focus: [640, 300], to: [640, 300] }
  return { zoom: 1, focus: [0, 0], to: [0, 0] }
}

export class WallFilm implements Movie {
  readonly g: G
  private readonly acts = new Map<Layer, Act>()

  static async create(canvas: HTMLCanvasElement): Promise<WallFilm> {
    stopClock()
    const others = `${APP_NAME}${COPYRIGHT}ごみ箱作業写真スターハーバー種類アプリメモリ温度使用率消費電力℃回転数ディスク読み書きの忙しさファン中―—壁紙は、Windows 11の24H2から。映像のデータは架空です。時間は縮めています無料の試作版をGitHubで公開中0123456789.,:/%()（）+×ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz-…　`
    await loadFonts(JSON.stringify(CAPTIONS) + others)
    return new WallFilm(canvas)
  }

  private constructor(canvas: HTMLCanvasElement) {
    this.g = canvas.getContext('2d')!
  }

  step(i: number): void {
    const t = i / FPS
    for (const layer of LAYERS) {
      const isOn = t >= layer.from - 1e-9 && t < layer.to - 1e-9
      const act = this.acts.get(layer)
      if (!isOn) this.acts.delete(layer)
      else if (act) act.step(t)
      else this.acts.set(layer, layer.create())
    }
  }

  draw(t: number): void {
    const { g } = this
    g.setTransform(RATIO, 0, 0, RATIO, 0, 0)
    g.globalAlpha = 1
    g.globalCompositeOperation = 'source-over'
    g.textBaseline = 'alphabetic'
    if (t >= LOGO_AT) {
      drawEnding(g, t, 'Windowsアプリ　無料の試作版をGitHubで公開中')
      g.globalAlpha = 0.85 * easeOut((t - LOGO_AT - 2.6) / 0.6)
      this.write(COPYRIGHT, LOGO.x, 694, '400 17px', DIM, 'center')
      g.globalAlpha = 1
    } else {
      this.drawDesktop(t)
      this.drawFlash(t)
      this.drawCaptions(t)
      this.drawNote(t)
      this.drawLeaving(t)
    }
    drawGrain(g, Math.round(t * FPS))
  }

  // ---- 図 ----

  /** 壁紙、窓、アイコン、マウスを、1枚の画面として、カメラで写す。 */
  private drawDesktop(t: number): void {
    const { g } = this
    const { zoom, focus, to } = cameraAt(t)
    g.save()
    this.aim(zoom, focus, to)
    unhurried(() => {
      for (const layer of LAYERS) {
        const act = this.acts.get(layer)
        if (!act) continue
        g.globalAlpha = layer.from ? easeInOut(ramp(t, layer.from, FADE)) : 1
        if (g.globalAlpha > 0) act.draw(g, t)
        g.globalAlpha = 1
      }
    })
    g.restore()
    // 言葉の後ろだけを、少し暗くする。オーロラや、アイコンは暗くしない
    g.globalAlpha = 0.5
    drawShade(g)
    g.globalAlpha = 1
    g.save()
    this.aim(zoom, focus, to)
    drawWindow(g, EDITOR, t, ramp(t, OPEN_PRESS + 0.12, 0.3), ramp(t, PLAY_AT - 0.1, 0.25))
    drawWindow(g, GAME, t, ramp(t, PLAY_PRESS + 0.12, 0.3), ramp(t, QUIET_AT - 0.35, 0.25))
    drawDesk(g, t, PRESSES)
    this.drawCursor(t)
    g.restore()
  }

  /** 場所focusが、画面のtoに来るように寄る。画面の外は写さない。寄り始めは、1倍から続くようにする。 */
  private aim(zoom: number, focus: readonly [number, number], to: readonly [number, number]): void {
    const { g } = this
    const p = clamp((zoom - 1) / 0.5)
    const left = lerp(focus[0], to[0], p) - focus[0] * zoom
    const top = lerp(focus[1], to[1], p) - focus[1] * zoom
    g.translate(clamp(left, WIDTH * (1 - zoom), 0), clamp(top, HEIGHT * (1 - zoom), 0))
    g.scale(zoom, zoom)
  }

  /** 壁紙が替わった瞬間に、少しだけ光らせる。 */
  private drawFlash(t: number): void {
    const cut = CUTS.filter((at) => at <= t).at(-1)
    const flash = cut === undefined ? 0 : 1 - (t - cut) / 0.22
    if (flash <= 0) return
    this.g.fillStyle = `rgba(200,240,250,${flash ** 2 * 0.16})`
    this.g.fillRect(0, 0, WIDTH, HEIGHT)
  }

  private drawCursor(t: number): void {
    const { g } = this
    const [editor, game] = [iconAt(EDITOR), iconAt(GAME)]
    const rest = [600, 560] as const
    const legs = [
      { from: rest, to: editor, at: OPEN_AT + 0.05, press: OPEN_PRESS, end: OPEN_PRESS + 1.2 },
      { from: rest, to: game, at: PLAY_AT + 0.05, press: PLAY_PRESS, end: PLAY_PRESS + 1.2 }
    ]
    for (const { from, to, at, press, end } of legs) {
      if (t < at || t > end) continue
      const p = easeInOut(ramp(t, at + 0.05, press - at - 0.2))
      const [x, y] = [lerp(from[0], to[0], p), lerp(from[1], to[1], p)]
      // 2回続けて押す
      let size = 1
      for (const since of [t - press, t - press - 0.13]) {
        if (since < 0) continue
        if (since < 0.45) ring(g, x, y, 10 + easeOut(since / 0.45) * 34, ICE, 1 - since / 0.45)
        size = 1 - Math.exp(-since * 14) * 0.16
      }
      drawArrow(g, x, y, 1.75 * size, Math.min(ramp(t, at, 0.2), 1 - ramp(t, end - 0.3, 0.3)))
    }
  }

  // ---- 文字 ----

  private drawCaptions(t: number): void {
    const { g } = this
    for (const c of CAPTIONS) {
      if (t < c.from || t > c.to + 0.3) continue
      const gone = easeInOut(ramp(t, c.to, 0.25))
      if (gone >= 1) continue
      const { y, scale = 1 } = c
      g.save()
      g.translate(BESIDE - LEFT * scale, y * (1 - scale))
      g.scale(scale, scale)
      // 星や木が後ろに来ても読めるようにする
      g.shadowColor = 'rgba(4,13,17,.9)'
      g.shadowBlur = 16
      c.lines.forEach((line, i) => drawLine(g, t, c, line, y + i * 72, i * 0.12, gone))
      if (c.sub) {
        g.globalAlpha = easeOut((t - NAMES_AT + 0.35) / 0.4) * (1 - gone)
        this.write(c.sub, LEFT, y + c.lines.length * 72 - 14, '600 23px', INK)
      }
      g.restore()
    }
  }

  private write(text: string, x: number, y: number, font: string, fill: string, align: CanvasTextAlign = 'left'): void {
    const { g } = this
    g.font = `${font} ${FONT}`
    g.fillStyle = fill
    g.textAlign = align
    g.fillText(text, x, y)
  }

  private drawNote(t: number): void {
    const { g } = this
    const y = 692 - TASKBAR
    g.save()
    g.shadowColor = 'rgba(4,13,17,.95)'
    g.shadowBlur = 9
    // 星座に寄っている間は、大きくなった窓や一覧と重なるので、出さない
    const isNear = t >= STARS_AT && t < PLAY_AT + 0.6 ? clamp((cameraAt(t).zoom - 1) / 0.15) : 0
    g.globalAlpha = 0.85 * (1 - ramp(t, LOGO_AT - 0.6, 0.3)) * (1 - isNear)
    this.write('壁紙は、Windows 11の24H2から。映像のデータは架空です。時間は縮めています', BESIDE, y, '400 16px', DIM)
    const right = WIDTH - 28
    this.write(COPYRIGHT, right, y, '400 15px', DIM, 'right')
    const { width } = g.measureText(COPYRIGHT)
    this.write(APP_NAME, right - width - 10, y, '600 18px', INK, 'right')
    g.restore()
  }

  /** 最後は暗くなり、真ん中からアイコンが出てくる。 */
  private drawLeaving(t: number): void {
    const { g } = this
    const p = easeInOut(ramp(t, LOGO_AT - 0.5, 0.5))
    if (!p) return
    g.fillStyle = `rgba(7,21,26,${p})`
    g.fillRect(0, 0, WIDTH, HEIGHT)
    g.globalAlpha = clamp(p * 3)
    drawIcon(g, LOGO.x, lerp(430, LOGO.y, p), lerp(30, LOGO.size, p), 1, 1)
    g.globalAlpha = 1
  }
}

/** アプリの名札。pは現れた度合い、alphaは濃さ(0〜1)。 */
function drawTag(g: G, name: string, count: number, color: Rgb, [x, y]: readonly [number, number], p: number, alpha: number): void {
  if (alpha <= 0) return
  const more = count > 1 ? ` ×${count}` : ''
  g.save()
  g.globalAlpha = Math.min(1, p * 2) * alpha
  g.font = `600 22px ${FONT}`
  const [own, extra] = [name, more].map((text) => g.measureText(text).width) as [number, number]
  const wide = own + extra + 26
  g.translate(x, y + (1 - easeOutBack(p)) * 16)
  g.beginPath()
  g.roundRect(-wide / 2, -20, wide, 38, 8)
  g.fillStyle = 'rgba(5,17,21,.8)'
  g.fill()
  g.strokeStyle = rgba(color, 0.7)
  g.lineWidth = 1.5
  g.stroke()
  g.textAlign = 'left'
  g.fillStyle = rgba(mix(color, [255, 255, 255], 0.55), 1)
  g.fillText(name, 13 - wide / 2, 7)
  g.fillStyle = DIM
  g.fillText(more, 13 - wide / 2 + own, 7)
  g.restore()
}

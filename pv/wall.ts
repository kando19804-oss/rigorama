/** 5本目のPV(動く壁紙と、プロセスの森と星空)の絵。写すのは架空のデータだけ。 */
import { clamp, mix, rgba, type Rgb } from '../src/renderer/src/color'
import { ICE } from '../src/renderer/src/pc/heat'
import { SamplePc } from '../src/renderer/src/pc/model'
import { PcView } from '../src/renderer/src/pc/view'
import { openForest } from '../src/renderer/src/forest/forest'
import { easeInOut, easeOut, easeOutBack } from '../src/renderer/src/scene/geometry'
import { openSky } from '../src/renderer/src/sky/sky'
import { TankNames } from '../src/renderer/src/tank/names'
import { openTank } from '../src/renderer/src/tank/tank'
import { APP_NAME, COPYRIGHT } from '../src/shared/app'
import { DEFAULT_CASE } from '../src/shared/pc'
import {
  DEER_AT,
  DOT_GAP,
  ENTER_AT,
  FOREST_AT,
  FPS,
  LOGO_AT,
  NAMES_AT,
  NAMES_GAP,
  PC_AT,
  PHOTO_AT,
  PRESS_AT,
  PULL_AT,
  PULL_TIME,
  SKY_AT,
  TANK_AT,
  TRAIL_AT,
  TRIO,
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
import { drawDesk, drawList, drawReadouts, PRESSED_AT, TASKBAR } from './wall-desk'
import { ForestStage, SkyStage, stopClock, unhurried } from './wall-stages'

const AURORA: Rgb = [110, 255, 190]
const LEAF: Rgb = [140, 255, 170]
const GAME = 'starharbor'
/** オーロラが、真ん中でいちばん明るくなる時刻(秒)。 */
const GLOWING = 160
/** 言葉を、デスクトップのアイコンの右に置くときの場所。 */
const BESIDE = 172

interface Words extends Caption {
  x?: number
  y?: number
  /** 文字の大きさの割合。 */
  scale?: number
  /** 下に小さく添える言葉。 */
  sub?: string
}

const CAPTIONS: readonly Words[] = [
  { from: -1, to: PULL_AT - 0.3, lines: ['PCが本気を出すと、', 'オーロラ。'], mark: { text: 'オーロラ', color: () => AURORA } },
  { from: PULL_AT + 0.35, to: TANK_AT - 0.2, lines: ['これ、壁紙です。'], mark: { text: '壁紙', color: () => YELLOW }, x: BESIDE, y: 268, scale: 1.34 },
  // 壁紙が替わるのに合わせて、1行ずつ足す
  { from: TANK_AT, to: ENTER_AT - 0.1, lines: ['水槽も、'], x: BESIDE, y: 196 },
  { from: PC_AT, to: ENTER_AT - 0.1, lines: ['PCの中身も、'], x: BESIDE, y: 268 },
  { from: FOREST_AT, to: ENTER_AT - 0.1, lines: ['森も。'], x: BESIDE, y: 340 },
  { from: ENTER_AT + 0.25, to: DEER_AT - 0.35, lines: ['アプリが、', '木になる。'], mark: { text: '木', color: () => LEAF } },
  { from: DEER_AT, to: SKY_AT - 0.25, lines: ['PCが静かだと、', '鹿が来る。'], mark: { text: '鹿', color: () => YELLOW } },
  { from: SKY_AT + 0.05, to: TRAIL_AT - 0.3, lines: ['星空では、', '星座に。'], mark: { text: '星座', color: () => ICE } },
  { from: TRAIL_AT, to: PHOTO_AT - 0.2, lines: ['今日1日を、', '早送り。'], mark: { text: '早送り', color: () => YELLOW } },
  {
    ...{ from: PHOTO_AT + 0.05, to: TRIO[0] - 0.22, lines: ['今日の軌跡。'], mark: { text: '軌跡', color: () => YELLOW } },
    sub: '大きく回っているほど、長く動いています'
  }
]

/** 木と星座に付ける、アプリの名前。 */
const TREES = ['photo-sync', 'mailroom', 'tunebox', 'webfox'] as const
const FIGURES = ['webfox', 'codepad', 'chatterbox', 'gameshelf'] as const

/** 時間の中の、ひと続きの絵。始まりに作り、終わったら捨てる。 */
interface Layer {
  from: number
  to: number
  /** 前の絵の上に、現れるまでの時間(秒)。 */
  fade: number
  create(film: WallFilm): Act
}

interface Act {
  step(t: number): void
  draw(film: WallFilm, t: number): void
}

const isNow = (t: number, at: number): boolean => t >= at - 1e-9 && t < at + 1 / FPS - 1e-9

const LAYERS: readonly Layer[] = [
  {
    from: 0,
    to: TANK_AT + 0.3,
    fade: 0,
    create() {
      const sky = new SkyStage({ seed: 4, ratio: 3, isDesktop: true, isGaming: true, aurora: GLOWING })
      const { icons } = openSky(document.createElement('canvas'), new TankNames(), true)
      return {
        step: () => sky.step(),
        draw({ g }, t) {
          const p = easeInOut(ramp(t, PULL_AT - 0.15, PULL_TIME))
          const zoom = lerp(1.62 - t * 0.02, 1, p)
          sky.show(g, zoom, [lerp(430, 480, p), lerp(150, 270, p)], [lerp(760, 640, p), lerp(250, 360, p)])
          drawList(g, { apps: sky.model.apps, icons, cores: 20 }, easeOut(ramp(t, PULL_AT + 0.7, 0.5)))
        }
      }
    }
  },
  {
    from: TANK_AT,
    to: PC_AT + 0.3,
    fade: 0.2,
    create() {
      const pool = new Pool({ seed: 3, zoom: 1, lively: 0.4 })
      const [game] = pool.add(GAME, 'big', 1, 9000, 420, true)
      put(game!, 3.4, 4.6, 0.9, false, 1.5)
      game!.activity = 0.95
      const { icons } = openTank(document.createElement('canvas'), new TankNames())
      return {
        step: () => pool.step(),
        draw({ g }) {
          pool.show(g, 1, [480, 270], [640, 360])
          drawList(g, { apps: pool.model.apps, icons, cores: 20 }, g.globalAlpha)
        }
      }
    }
  },
  {
    from: PC_AT,
    to: FOREST_AT + 0.3,
    fade: 0.2,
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
        draw({ g }) {
          view.draw(pc, 1, false)
          g.drawImage(canvas, 0, 0, WIDTH, HEIGHT)
          drawReadouts(g, pc, g.globalAlpha)
        }
      }
    }
  },
  {
    from: FOREST_AT,
    to: SKY_AT + 0.4,
    fade: 0.2,
    create() {
      const forest = new ForestStage(12, 2.6)
      const { icons } = openForest(document.createElement('canvas'), new TankNames(), true)
      return {
        step(t) {
          forest.step()
          if (isNow(t, WALK_AT)) forest.walk({ from: { x: 3.1, d: 12.8 }, to: { x: 0.9, d: 11 } })
        },
        draw({ g }, t) {
          const zoom = along(t, [[ENTER_AT - 0.1, 1], [ENTER_AT + 1.4, 1.22], [DEER_AT - 0.6, 1.28], [DEER_AT + 1.7, 2.05], [SKY_AT + 0.4, 2.12]])
          const near = clamp((zoom - 1.22) / 0.8)
          const [x, y] = forest.model.stag.isHere ? forest.deerAt : [700, 420]
          const place = forest.show(g, zoom, [lerp(760, x, near), lerp(330, y, near)], [lerp(720, 880, near), lerp(330, 400, near)])
          drawList(g, { apps: forest.model.apps, icons, cores: 20 }, g.globalAlpha * (1 - ramp(t, ENTER_AT - 0.2, 0.3)))
          TREES.forEach((name, i) => {
            const tree = [...forest.model.trees.values()].find(({ app }) => app.name === name)
            const at = NAMES_AT + i * NAMES_GAP
            if (!tree || t < at) return
            const spot = forest.treeAt(tree)
            drawTag(g, name, tree.app.count, tree.app.look.color, place(spot.x, spot.middle), ramp(t, at, 0.3), 1 - ramp(t, DEER_AT - 0.45, 0.25))
          })
        }
      }
    }
  },
  {
    from: SKY_AT,
    to: TRIO[2] + 0.6,
    fade: 0.12,
    create() {
      const sky = new SkyStage({ seed: 9, ratio: 2.4, isDesktop: false, isGaming: false, aurora: null })
      const speed = 13.15 / (PHOTO_AT - TRAIL_AT) // 実際は13秒かかるので、縮めて見せる
      sky.connect(0, DOT_GAP)
      return {
        step(t) {
          sky.step()
          if (t < TRAIL_AT) sky.connect(t - SKY_AT - 0.1, DOT_GAP)
          if (isNow(t, TRAIL_AT)) sky.startReplay()
          sky.replay.step(speed / FPS, false)
        },
        draw(film, t) {
          const { g } = film
          const zoom = along(t, [[SKY_AT, 1.16], [TRAIL_AT, 1.05], [TRAIL_AT + 0.8, 1]])
          const place = sky.show(g, zoom, [sky.space.pole.x, 230], [838, 306])
          FIGURES.forEach((name, i) => {
            const figure = sky.figureOf(name)
            const at = SKY_AT + 0.55 + i * 0.16
            if (!figure || t < at || t > TRAIL_AT) return
            const spot = sky.figureAt(figure)
            const [x, y] = place(spot.x, spot.bottom)
            drawTag(g, name, figure.app.count, figure.app.look.color, [x, y + 26], ramp(t, at, 0.3), 1 - ramp(t, TRAIL_AT - 0.25, 0.2))
          })
          film.replaying = sky
        }
      }
    }
  },
  { from: TRIO[0], to: LOGO_AT, fade: 0, create: () => new Trio() }
]

/** 水、地、天を、縦に3つ並べる。 */
class Trio implements Act {
  private readonly pool = new Pool({ seed: 41, zoom: 1.3, lively: 0.42 })
  private readonly forest = new ForestStage(12, 2)
  private readonly sky = new SkyStage({ seed: 4, ratio: 2.6, isDesktop: true, isGaming: false, aurora: GLOWING })
  private readonly page = document.createElement('canvas').getContext('2d')!

  constructor() {
    const [game] = this.pool.add(GAME, 'big', 1, 9000, 420, true)
    put(game!, 1.8, 4.7, 1.2, false, 1.1)
    game!.activity = 0.95
    this.forest.stand(0.2, 11, 0.25)
    for (let i = 0; i < 2 * FPS; i++) this.forest.step()
    this.page.canvas.width = WIDTH * RATIO
    this.page.canvas.height = HEIGHT * RATIO
  }

  step(): void {
    for (const stage of [this.pool, this.forest, this.sky]) stage.step()
  }

  draw({ g }: WallFilm, t: number): void {
    const wide = WIDTH / 3
    const push = (at: number): number => 1 + (t - at) * 0.02
    const panels = [
      { word: '水', name: 'プロセスの水槽', paint: (p: G, at: number) => void this.pool.show(p, 1.3 * push(at), [510, 285], [640, 380]) },
      { word: '地', name: 'プロセスの森', paint: (p: G, at: number) => void this.forest.show(p, 1.75 * push(at), this.forest.deerAt, [640, 470]) },
      { word: '天', name: 'プロセスの星空', paint: (p: G, at: number) => void this.sky.show(p, 1.35 * push(at), [448, 235], [640, 350]) }
    ]
    panels.forEach(({ word, name, paint }, i) => {
      const at = TRIO[i]!
      const p = easeOut(ramp(t, at - 0.06, 0.34))
      if (p <= 0) return
      const { page } = this
      page.setTransform(RATIO, 0, 0, RATIO, 0, 0)
      paint(page, at)
      const slide = (1 - p) * HEIGHT * (i % 2 ? 1 : -1)
      g.save()
      g.beginPath()
      g.rect(i * wide, slide, wide, HEIGHT)
      g.clip()
      g.drawImage(page.canvas, i * wide - wide, slide, WIDTH, HEIGHT)
      const shade = g.createLinearGradient(0, slide, 0, slide + HEIGHT)
      shade.addColorStop(0, 'rgba(4,13,17,.62)')
      shade.addColorStop(0.45, 'rgba(4,13,17,.12)')
      shade.addColorStop(0.8, 'rgba(4,13,17,.2)')
      shade.addColorStop(1, 'rgba(4,13,17,.8)')
      g.fillStyle = shade
      g.fillRect(i * wide, slide, wide, HEIGHT)
      const pop = easeOutBack(ramp(t, at + 0.02, 0.36))
      g.textAlign = 'center'
      g.shadowColor = 'rgba(4,13,17,.9)'
      g.shadowBlur = 26
      g.fillStyle = INK
      g.globalAlpha = Math.min(1, pop * 2)
      g.font = `700 ${150 * (0.7 + 0.3 * pop)}px ${FONT}`
      g.fillText(word, (i + 0.5) * wide, slide + 218)
      g.globalAlpha = ramp(t, at + 0.22, 0.25)
      g.shadowBlur = 12
      g.font = `600 29px ${FONT}`
      g.fillText(name, (i + 0.5) * wide, slide + 622)
      g.restore()
      if (!i) return
      g.fillStyle = `rgba(190,240,250,${0.55 * p})`
      g.fillRect(i * wide - 1, 0, 2, HEIGHT)
    })
  }
}

export class WallFilm implements Movie {
  readonly g: G
  /** 早送りの時計を出す空。 */
  replaying: SkyStage | null = null
  private readonly acts = new Map<Layer, Act>()

  static async create(canvas: HTMLCanvasElement): Promise<WallFilm> {
    stopClock()
    const others = `${APP_NAME}${COPYRIGHT}ごみ箱作業写真スターハーバー水地天プロセスの水槽森星空種類アプリメモリ温度使用率消費電力℃回転数ファン―—サインインから時間と分直近の壁紙は、Windows 11の24H2から。映像のデータは架空です。時間は縮めています無料の試作版をGitHubで公開中0123456789.,:/%()（）+×ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz-…　`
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
      else this.acts.set(layer, layer.create(this))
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
      unhurried(() => this.drawLayers(t))
      const desk = easeOut(ramp(t, PULL_AT + 0.2, 0.3)) * (1 - easeInOut(ramp(t, ENTER_AT - 0.15, 0.4)))
      const isTrio = ramp(t, TRIO[0], 0.3)
      // オーロラとデスクトップは暗くしすぎない。言葉には、別に影が付く
      g.globalAlpha = lerp(lerp(0.6, 1, ramp(t, ENTER_AT, 0.5)), 0.45, desk) * (1 - isTrio)
      drawShade(g)
      g.globalAlpha = 1
      drawDesk(g, t, desk)
      this.drawFlash(t)
      this.drawCaptions(t)
      this.drawClock(t)
      this.drawNote(t, desk)
      this.drawCursor(t)
      this.drawLeaving(t)
    }
    drawGrain(g, Math.round(t * FPS))
  }

  // ---- 図 ----

  private drawLayers(t: number): void {
    const { g } = this
    for (const layer of LAYERS) {
      const act = this.acts.get(layer)
      if (!act) continue
      g.globalAlpha = layer.fade ? easeInOut(ramp(t, layer.from, layer.fade)) : 1
      if (g.globalAlpha > 0) act.draw(this, t)
      g.globalAlpha = 1
    }
  }

  /** 場面が切り替わった瞬間に、少しだけ光らせる。写真になる瞬間は、シャッターのように強くする。 */
  private drawFlash(t: number): void {
    const cut = [TANK_AT, PC_AT, FOREST_AT, SKY_AT, PHOTO_AT, ...TRIO].filter((at) => at <= t).at(-1)
    if (cut === undefined) return
    const isShutter = cut === PHOTO_AT
    const flash = 1 - (t - cut) / (isShutter ? 0.5 : 0.22)
    if (flash <= 0) return
    this.g.fillStyle = `rgba(200,240,250,${flash ** 2 * (isShutter ? 0.42 : 0.16)})`
    this.g.fillRect(0, 0, WIDTH, HEIGHT)
  }

  // ---- 文字 ----

  private drawCaptions(t: number): void {
    const { g } = this
    for (const c of CAPTIONS) {
      if (t < c.from || t > c.to + 0.3) continue
      const gone = easeInOut(ramp(t, c.to, 0.25))
      if (gone >= 1) continue
      const y = c.y ?? 156
      g.save()
      const { scale = 1 } = c
      g.translate((c.x ?? LEFT) - LEFT * scale, y * (1 - scale))
      g.scale(scale, scale)
      // 星や木が後ろに来ても読めるようにする
      g.shadowColor = 'rgba(4,13,17,.9)'
      g.shadowBlur = 16
      c.lines.forEach((line, i) => drawLine(g, t, c, line, y + i * 72, i * 0.12, gone))
      if (c.sub) {
        g.globalAlpha = easeOut((t - c.from - 0.35) / 0.4) * (1 - gone)
        this.write(c.sub, LEFT, y + c.lines.length * 72 - 18, '400 22px', INK)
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

  /** 早送りの時計。 */
  private drawClock(t: number): void {
    const caption = this.replaying?.replay.caption
    const alpha = easeOut(ramp(t, TRAIL_AT + 0.1, 0.3)) * (1 - ramp(t, TRIO[0] - 0.2, 0.2))
    if (!caption || alpha <= 0) return
    const { g } = this
    g.save()
    g.globalAlpha = alpha
    g.shadowColor = 'rgba(4,13,17,.9)'
    g.shadowBlur = 14
    const y = 440
    this.write(caption.time, LEFT - 4, y, '600 104px', INK)
    this.write(caption.note, LEFT, y + 42, '400 25px', DIM)
    g.restore()
  }

  private drawNote(t: number, desk: number): void {
    const { g } = this
    const y = 692 - TASKBAR * desk
    g.save()
    g.shadowColor = 'rgba(4,13,17,.95)'
    g.shadowBlur = 9
    const shown = 0.85 * (1 - ramp(t, LOGO_AT - 0.6, 0.3))
    // 並べた3つの上では、名前と重ならないように、右下の1行だけにする
    const own = '映像のデータは架空です。時間は縮めています'
    g.globalAlpha = shown * (1 - ramp(t, TRIO[0], 0.2)) * (1 - desk)
    this.write(own, LEFT, y, '400 16px', DIM)
    g.globalAlpha = shown * desk
    this.write(`壁紙は、Windows 11の24H2から。${own}`, BESIDE, y, '400 16px', DIM)
    g.globalAlpha = shown
    const right = WIDTH - 28
    this.write(COPYRIGHT, right, y, '400 15px', DIM, 'right')
    const { width } = g.measureText(COPYRIGHT)
    this.write(APP_NAME, right - width - 10, y, '600 18px', INK, 'right')
    g.restore()
  }

  private drawCursor(t: number): void {
    const { g } = this
    const [at, end] = [PULL_AT + 1.1, TANK_AT + 0.35]
    if (t < at || t > end) return
    const p = easeInOut(ramp(t, at + 0.1, PRESS_AT - at - 0.25))
    const [x, y] = [lerp(560, PRESSED_AT[0], p), lerp(560, PRESSED_AT[1], p)]
    const since = t - PRESS_AT
    if (since >= 0 && since < 0.45) ring(g, x, y, 10 + easeOut(since / 0.45) * 34, ICE, 1 - since / 0.45)
    const size = since >= 0 ? 1 - Math.exp(-since * 14) * 0.16 : 1
    drawArrow(g, x, y, 1.75 * size, Math.min(ramp(t, at, 0.2), 1 - ramp(t, end - 0.25, 0.25)))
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

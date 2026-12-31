import { clamp, mix, rgba, type Rgb } from '../color'
import { GlowSheet } from '../scene/glow'
import { ALARM } from '../tank/brush'
import type { App } from '../tank/creature'
import { approach } from '../tank/dice'
import type { ClearRange, HabitatView } from '../tank/habitat'
import type { TankNames } from '../tank/names'
import { clockText } from '../tank/since'
import { Tags } from '../tank/tags'
import { Backdrop, DUST } from './backdrop'
import { Curtain } from './curtain'
import { HEAD, meteorAt, type Figure, type Light, type Meteor, type SkyModel, type Speck } from './model'
import { noise } from './noise'
import type { Ring, SkyReplay } from './replay'
import { bandAt, FIELD, type SkySpace } from './space'
import { TURN } from './trail'

const FONT = '"IBM Plex Sans JP", system-ui, sans-serif'
const WHITE: Rgb = [255, 255, 255]
const MIST: Rgb = [120, 170, 255]
const COLD: Rgb = [70, 88, 98]
const DIM_SPECK: Rgb = [150, 190, 205]
const LIT_SPECK: Rgb = [225, 250, 255]
const CIRCLE = Math.PI * 2

/** 1コマの間に、天の川を描くのに使ってよい時間(ミリ秒)。開いたときは、何コマかに分けて描く。 */
const PAINT_TIME = 8
/** 見出しと重ねないように、名札を置かない高さ。 */
const TOP = 96
/** 名前を薄く添える、プロセスの数の下限。 */
const NAMED = 3
/** 押したことにする、星や線からの隔たり(ピクセル)。 */
const TOUCH = 24
const TOUCH_LINE = 9
/** 湖に映すときの、1本の帯の高さ(ピクセル)。 */
const STRIP = 2
/** 背景にする、だれのものでもない星の線を、何本に1本引くか。 */
const DUST_LINES = 4
/** 軌跡の名前が、これより長ければ、後ろを省く。 */
const MAX_NAME = 22

/** 空と、湖に映った空を描く。 */
export class SkyView implements HabitatView {
  chosen: Light | null = null
  hovered: App | null = null
  quiet = false
  private readonly g: CanvasRenderingContext2D
  /** 空だけを描く紙。湖に映すのにも使う。 */
  private readonly sky = document.createElement('canvas').getContext('2d')!
  /** 軌跡の、背景にする薄い線をためる紙。 */
  private readonly film = document.createElement('canvas').getContext('2d')!
  /** filmに、どの線を、何時間前まで焼き付けたか。 */
  private exposed = { version: -1, ago: 0 }
  private readonly backdrop: Backdrop
  private readonly curtain = new Curtain()
  private readonly halos = new GlowSheet(true)
  private readonly lamps = new GlowSheet()
  private readonly tags: Tags
  private readonly spike = spikeStrip()
  private ratio = 1
  private time = 0
  private drawnAt = 0
  private still = false
  /** 目立たせるアプリ。いなければnull。 */
  private focus: App | null = null
  /** 薄く添える名前の濃さと、オーロラを薄める割合(0〜1)。 */
  private naming: number
  private veil = 1
  private model: SkyModel | null = null

  constructor(
    canvas: HTMLCanvasElement,
    private readonly space: SkySpace,
    private readonly names: TankNames,
    private readonly replay: SkyReplay,
    /** 壁紙か。文字を減らしておく。 */
    private readonly isWall: boolean
  ) {
    this.g = canvas.getContext('2d')!
    this.tags = new Tags(this.g, names)
    this.backdrop = new Backdrop(space)
    this.naming = isWall ? 0 : 1
  }

  resize(width: number, height: number, ratio: number): void {
    this.space.resize(width, height)
    this.ratio = ratio
    this.g.canvas.width = Math.max(1, Math.round(width * ratio))
    this.g.canvas.height = Math.max(1, Math.round(height * ratio))
    this.exposed.version = -1
  }

  release(): void {
    this.backdrop.release()
    for (const { canvas } of [this.sky, this.film]) canvas.width = canvas.height = 1
    this.model = null
    this.naming = this.isWall ? 0 : 1
  }

  draw(model: SkyModel, still: boolean, range: ClearRange): void {
    const { g, space, sky, replay } = this
    const { width, height, horizon } = space
    this.model = model
    this.still = still
    this.time = still ? 0 : model.time
    const seconds = Math.min(0.1, Math.max(0, model.time - this.drawnAt))
    this.drawnAt = model.time
    this.backdrop.prepare(this.ratio, still ? Infinity : performance.now() + PAINT_TIME)
    this.fitSky(sky)
    // 早送りの間は、昔のGPUの忙しさが分からないので、オーロラを出さない。写真では、線が見えるように薄くする
    const veil = !replay.isOn ? 1 : replay.stage === 'photo' ? 0.5 : 0
    this.veil = still ? veil : approach(this.veil, veil, veil ? 0.8 : 2.5, seconds)
    this.focus = this.chosen?.app ?? (this.hovered && model.dwellersOf(this.hovered.key).length ? this.hovered : null)

    this.paintSky(model)
    g.setTransform(this.ratio, 0, 0, this.ratio, 0, 0)
    g.globalAlpha = 1
    g.globalCompositeOperation = 'source-over'
    g.drawImage(sky.canvas, 0, 0, width, horizon)
    this.lake(model, width, height, horizon)

    const isPlain = !replay.isOn && !replay.shown && !replay.ago
    this.naming = still ? Number(!this.isQuiet) : approach(this.naming, this.isQuiet ? 0 : 1, 2, seconds)
    if (isPlain) {
      this.faintNames(model)
      this.tag(model, range)
    } else if (replay.named > 0.02) this.nameRings(range)
  }

  dwellerAt(x: number, y: number): Light | null {
    const { model, replay } = this
    if (!model || y > this.space.horizon) return null
    if (replay.isOn) {
      const ring = this.ringAt(x, y)
      return ring && (model.figures.get(ring.line.key) ?? null)
    }
    if (replay.ago) return null // 空が戻る途中
    let best: Light | null = null
    let near = TOUCH
    for (const figure of model.figures.values()) {
      const reach = figure.app.kind === 'big' ? 10 * this.space.scale : 0
      this.shownDots(figure).forEach((i) => {
        const [px, py] = model.dotAt(figure, i)
        const away = Math.hypot(px - x, py - y) - reach
        if (away >= near) return
        near = away
        best = figure
      })
    }
    for (const speck of model.specks.values()) {
      const [px, py] = this.speckAt(speck)
      const away = Math.hypot(px - x, py - y) + 8 // 重なっていたら、星座を先にする
      if (away >= near) continue
      near = away
      best = speck
    }
    return best
  }

  chiefOf(model: SkyModel, key: string): Light | null {
    return model.summon(key)
  }

  private get isQuiet(): boolean {
    return this.quiet || this.isWall
  }

  private fitSky(g: CanvasRenderingContext2D): void {
    const [width, height] = [Math.max(1, Math.round(this.space.width * this.ratio)), Math.max(1, Math.round(this.space.horizon * this.ratio))]
    if (g.canvas.width !== width || g.canvas.height !== height) {
      g.canvas.width = width
      g.canvas.height = height
    }
    g.setTransform(this.ratio, 0, 0, this.ratio, 0, 0)
  }

  private paintSky(model: SkyModel): void {
    const { sky: g, replay, space, backdrop } = this
    const turn = replay.ago * TURN
    const { shown } = replay
    const power = model.glow * this.veil
    g.globalAlpha = 1
    g.globalCompositeOperation = 'source-over'
    backdrop.drawAir(g)
    backdrop.drawField(g, turn, (this.chosen ? 0.55 : 1) * (1 - shown * 0.82) * (1 - power * 0.3))
    if (shown) this.trails(g, shown)
    this.curtain.draw(g, space, this.time, power)
    this.pole(g)
    const back = 1 - shown * 0.88
    for (const speck of model.specks.values()) this.speck(g, speck, turn, back)
    for (const figure of model.figures.values()) this.figure(g, figure, turn, back)
    for (const one of model.leaving) {
      if (one.type === 'speck') this.speck(g, one, turn, back)
      else this.figure(g, one, turn, back)
    }
    if (shown) this.heads(g, shown)
    // 写真は、押したときのまま変えない
    if (!replay.isOn) for (const meteor of model.meteors) this.meteor(g, meteor)
    g.globalAlpha = 1
    g.globalCompositeOperation = 'source-over'
    backdrop.drawGround(g)
  }

  /** 目立たせたいもの以外は、薄くする。 */
  private dimming(app: App): number {
    return !this.focus || app === this.focus ? 1 : this.chosen ? 0.22 : 0.4
  }

  private turned([x, y]: readonly [number, number], turn: number): [number, number] {
    if (!turn) return [x, y]
    const { pole } = this.space
    const [dx, dy, cos, sin] = [x - pole.x, y - pole.y, Math.cos(turn), Math.sin(turn)]
    return [pole.x + dx * cos - dy * sin, pole.y + dx * sin + dy * cos]
  }

  /** 光の十字。 */
  private cross(g: CanvasRenderingContext2D, x: number, y: number, reach: number, alpha: number, tilt = 0): void {
    if (alpha < 0.02) return
    g.save()
    g.translate(x, y)
    g.rotate(tilt)
    g.globalCompositeOperation = 'lighter'
    g.globalAlpha = Math.min(1, alpha)
    for (const quarter of [0, Math.PI / 2]) {
      g.rotate(quarter)
      g.drawImage(this.spike, -reach, -1.2, reach * 2, 2.4)
    }
    g.restore()
  }

  private pole(g: CanvasRenderingContext2D): void {
    const { pole, scale } = this.space
    this.halos.shine(g, [190, 225, 255], pole.x, pole.y, 15 * scale, 0.5)
    this.lamps.shine(g, WHITE, pole.x, pole.y, 4.6 * scale, 0.95)
    this.cross(g, pole.x, pole.y, 13 * scale, 0.4)
  }

  /** 描く星の番号。 */
  private shownDots({ lit, app }: Figure): number[] {
    if (app.kind === 'big') return [HEAD]
    return lit.flatMap((light, i) => (light > 0.02 ? [i] : []))
  }

  private figure(g: CanvasRenderingContext2D, figure: Figure, turn: number, back: number): void {
    const { app, lit, activity, alarm, chill, swell, flash } = figure
    // 軌跡の絵では、線の先を別に描く
    const base = figure.fade * this.dimming(app) * back
    if (base < 0.01) return
    const { scale } = this.space
    const color = app.look.color
    const cold = mix(mix(color, ALARM, alarm * 0.85), COLD, chill * 0.8)
    const spots = figure.dots.map((_, i) => (lit[i]! > 0.02 ? this.turned(this.model!.dotAt(figure, i), turn) : null))
    if (app.kind === 'big') return this.chief(g, figure, spots[HEAD]!, base)
    if (app.kind === 'small') {
      const [x, y] = this.turned(this.space.toScreen(figure.u, figure.v), turn)
      this.halos.shine(g, color, x, y, 92 * scale, base * 0.3)
      this.halos.shine(g, MIST, x + 16 * scale, y - 8 * scale, 60 * scale, base * 0.22)
    } else this.lines(g, figure, spots, cold, base)
    for (const i of this.shownDots(figure)) {
      const [x, y] = spots[i]!
      const dot = figure.dots[i]!
      const wink = this.still ? 0 : (1 - chill) * (0.2 + 0.5 * activity) * noise(this.time * (1.1 + activity * 6) + dot.phase, 40)
      const light = base * lit[i]! * (1 - wink) * (1 - chill * 0.55)
      const size = (1.05 + figure.bulk * 2.1) * dot.size * scale * (1 + activity * 0.35)
      const red = i === HEAD ? swell : 0
      this.halos.shine(g, cold, x, y, size * (8.5 + activity * 5 + flash * 16) + red * 46 * scale, light * (0.55 + activity * 0.35 + flash * 0.4))
      this.lamps.shine(g, mix(cold, WHITE, 0.45 - alarm * 0.2), x, y, size * 3 + red * 15 * scale, light)
      if (red > 0.02) this.disc(g, x, y, (4 + 11 * red) * scale, light * Math.min(1, red * 2) * 0.9)
      if (i === HEAD && (figure.bulk > 0.6 || activity > 0.3 || flash > 0.05)) {
        this.cross(g, x, y, size * (6 + activity * 9) + flash * 60 * scale, light * (0.35 + activity * 0.5 + flash * 0.6))
      }
    }
    const [x, y] = spots[HEAD]!
    if (figure.spin > 0.02) this.beams(g, x, y, figure.spin * base)
    if (alarm > 0.02) this.waves(g, x, y, (14 + swell * 10) * scale, alarm * base)
  }

  /** 星座の線。星に触れないように、両端を少し空ける。 */
  private lines(g: CanvasRenderingContext2D, figure: Figure, spots: readonly ([number, number] | null)[], color: Rgb, base: number): void {
    const isChosen = this.focus === figure.app
    g.lineWidth = isChosen ? 1.3 : 0.9
    figure.dots.forEach(({ of }, i) => {
      const [here, there] = [spots[i], spots[of]]
      if (!here || !there) return
      const long = Math.hypot(here[0] - there[0], here[1] - there[1]) || 1
      const gap = Math.min(0.34, 5 / long)
      g.strokeStyle = rgba(color, base * figure.lit[i]! * (isChosen ? 0.85 : 0.34))
      g.beginPath()
      g.moveTo(here[0] + (there[0] - here[0]) * gap, here[1] + (there[1] - here[1]) * gap)
      g.lineTo(there[0] + (here[0] - there[0]) * gap, there[1] + (here[1] - there[1]) * gap)
      g.stroke()
    })
  }

  /** ゲームは、空でいちばん明るい星。宵の明星のように、静かに強く光る。 */
  private chief(g: CanvasRenderingContext2D, figure: Figure, [x, y]: [number, number], base: number): void {
    const { alarm, chill, swell, flash } = figure
    const { scale } = this.space
    const color = mix(mix(figure.app.look.color, ALARM, alarm * 0.85), COLD, chill * 0.8)
    const light = base * (1 - (this.still ? 0 : 0.1 * noise(this.time * 0.8, 41))) * (1 - chill * 0.55)
    this.halos.shine(g, color, x, y, (74 + flash * 70) * scale, light * 0.42)
    this.halos.shine(g, mix(color, WHITE, 0.35), x, y, (27 + flash * 20 + swell * 30) * scale, light * 0.8)
    this.lamps.shine(g, WHITE, x, y, 12 * scale, light)
    if (swell > 0.02) this.disc(g, x, y, (4 + 11 * swell) * scale, light * 0.9)
    this.cross(g, x, y, (38 + flash * 90) * scale, light * 0.42 + base * flash * 0.5)
    this.cross(g, x, y, 17 * scale, light * 0.26, Math.PI / 4)
    if (figure.spin > 0.02) this.beams(g, x, y, figure.spin * base)
    if (alarm > 0.02) this.waves(g, x, y, 18 * scale, alarm * base)
  }

  /** ふくらんだ、赤い星。 */
  private disc(g: CanvasRenderingContext2D, x: number, y: number, radius: number, alpha: number): void {
    g.fillStyle = rgba(mix(ALARM, [255, 190, 130], 0.35), alpha)
    g.beginPath()
    g.arc(x, y, radius, 0, CIRCLE)
    g.fill()
  }

  /** CPUを使い続けている星から出て、ぐるぐる回る光の筋。 */
  private beams(g: CanvasRenderingContext2D, x: number, y: number, strength: number): void {
    const long = 110 * this.space.scale
    const turn = this.still ? 0.6 : this.time * 3.4
    for (const side of [0, Math.PI]) {
      const at = (angle: number, away: number): [number, number] => [x + Math.cos(angle) * away, y + Math.sin(angle) * away]
      const light = g.createLinearGradient(x, y, ...at(turn + side, long))
      light.addColorStop(0, rgba([255, 190, 160], 0.75 * strength))
      light.addColorStop(1, rgba(ALARM, 0))
      g.fillStyle = light
      g.beginPath()
      g.moveTo(x, y)
      g.lineTo(...at(turn + side - 0.07, long))
      g.lineTo(...at(turn + side + 0.07, long))
      g.fill()
    }
  }

  /** 要注意のものから、ゆっくり広がる輪。 */
  private waves(g: CanvasRenderingContext2D, x: number, y: number, from: number, strength: number): void {
    g.lineWidth = 1.4
    for (const share of this.still ? [0.4] : [(this.time * 0.38) % 1, (this.time * 0.38 + 0.5) % 1]) {
      g.strokeStyle = rgba(ALARM, (1 - share) * 0.8 * strength)
      g.beginPath()
      g.arc(x, y, from + share * 30 * this.space.scale, 0, CIRCLE)
      g.stroke()
    }
  }

  private speckAt({ along, across }: Speck): [number, number] {
    const { band, pole, fieldScale } = this.space
    const [x, y] = bandAt(band[0] + (band[1] - band[0]) * along, across)
    return [pole.x + x * fieldScale, pole.y + y * fieldScale]
  }

  /** 天の川の中の、裏方の星。ふだんは暗く、働くと光る。 */
  private speck(g: CanvasRenderingContext2D, speck: Speck, turn: number, back: number): void {
    const { activity, alarm, own } = speck
    const base = speck.fade * this.dimming(speck.app) * back
    if (base < 0.01) return
    const { scale } = this.space
    const [x, y] = this.turned(this.speckAt(speck), turn)
    const isChosen = this.focus === speck.app
    const busy = clamp(activity * 1.4)
    const color = alarm > 0.05 ? mix(DIM_SPECK, ALARM, alarm) : mix(DIM_SPECK, LIT_SPECK, busy)
    const wink = this.still ? 0 : 0.35 * noise(this.time * (0.7 + activity * 6) + own * 90, 41)
    const light = base * (0.34 + 0.66 * Math.max(busy, alarm, Number(isChosen))) * (1 - wink) * (1 - speck.chill * 0.4)
    const size = (0.8 + own * 0.5 + busy * 1.1 + alarm) * scale
    if (busy > 0.03 || alarm > 0.03 || isChosen) this.halos.shine(g, color, x, y, size * (9 + busy * 6), light * 0.7)
    this.lamps.shine(g, mix(color, WHITE, 0.3), x, y, size * 3, light)
    if (alarm > 0.02) this.waves(g, x, y, 9 * scale, alarm * base)
  }

  private meteor(g: CanvasRenderingContext2D, meteor: Meteor): void {
    const { angle, age, life, power, color } = meteor
    const { scale } = this.space
    const [x, y] = meteorAt(meteor, this.space)
    const share = age / life
    const long = (power < 1 ? 120 : 230) * scale * Math.min(1, share * 4)
    const alpha = Math.min(1, Math.sin(Math.PI * clamp(share)) * power)
    const [tx, ty] = [x - Math.cos(angle) * long, y - Math.sin(angle) * long]
    const tail = g.createLinearGradient(x, y, tx, ty)
    tail.addColorStop(0, rgba(mix(color, WHITE, 0.6), alpha))
    tail.addColorStop(1, rgba(color, 0))
    g.strokeStyle = tail
    g.lineWidth = 2.1 * power * scale
    g.lineCap = 'round'
    g.beginPath()
    g.moveTo(x, y)
    g.lineTo(tx, ty)
    g.stroke()
    this.halos.shine(g, color, x, y, 15 * scale, alpha * 0.8)
  }

  /** 軌跡の線。背景にする薄い線は、進んだ分だけをfilmに足し、くっきり描く線は、毎回引く。 */
  private trails(g: CanvasRenderingContext2D, shown: number): void {
    const { replay, film, space } = this
    this.expose()
    g.save()
    g.globalCompositeOperation = 'lighter'
    g.globalAlpha = shown * (this.chosen ? 0.4 : 1)
    g.drawImage(film.canvas, 0, 0, space.width, space.horizon)
    g.lineCap = 'round'
    const { pole, scale } = space
    for (const { line, radius, angle } of replay.rings) {
      if (!line.clear || line.hours <= replay.ago) continue
      const color = line.app.look.color
      const [from, to] = [angle + replay.ago * TURN, angle + line.hours * TURN]
      const strength = this.brightness(line.key)
      const wide = this.widthOf(line.memory) * (strength > 1 ? 1.35 : 1)
      for (const [spread, alpha, tint] of [[4.2, 0.13, color], [2.1, 0.2, color], [1, 0.95, mix(color, WHITE, 0.3)]] as const) {
        g.globalAlpha = Math.min(1, alpha * strength * shown)
        g.strokeStyle = rgba(tint, 1)
        g.lineWidth = wide * spread
        g.beginPath()
        g.arc(pole.x, pole.y, radius, from, to)
        g.stroke()
      }
      if (line.late) this.halos.shine(g, color, pole.x + Math.cos(to) * radius, pole.y + Math.sin(to) * radius, 9 * scale, Math.min(1, strength) * 0.8)
    }
    g.restore()
  }

  private widthOf(memory: number): number {
    return (1.5 + 1.9 * clamp(Math.log2(1 + memory / (100 * 2 ** 20)) / 5)) * this.space.scale
  }

  /** 選んだ線を際立たせる。1より大きければ、太くする。 */
  private brightness(key: string): number {
    const { chosen, focus } = this
    if (!focus || !this.replay.shows(focus.key)) return 1
    return focus.key === key ? 1.05 : chosen ? 0.13 : 0.4
  }

  /** 線の先の、今の星。 */
  private heads(g: CanvasRenderingContext2D, shown: number): void {
    const { replay, space } = this
    const { pole, scale } = space
    for (const { line, radius, angle } of replay.rings) {
      if (!line.clear || line.hours < replay.ago) continue
      const at = angle + replay.ago * TURN
      const [x, y] = [pole.x + Math.cos(at) * radius, pole.y + Math.sin(at) * radius]
      const strength = Math.min(1, this.brightness(line.key)) * shown
      // 灯ったばかりの間は、強く光らせる
      const fresh = replay.stage === 'play' ? clamp(1 - (line.hours - replay.ago) / 0.35) : 0
      const size = this.widthOf(line.memory)
      this.halos.shine(g, line.app.look.color, x, y, size * (6 + fresh * 16), strength * 0.7)
      this.lamps.shine(g, mix(line.app.look.color, WHITE, 0.5), x, y, size * 2.6, strength)
      if (line.app.kind === 'big' || fresh > 0.05) this.cross(g, x, y, (22 + fresh * 40) * scale, strength * (0.45 + fresh * 0.5))
    }
  }

  /** 薄い線を焼き付ける。窓の大きさが変わったら、初めからやり直す。 */
  private expose(): void {
    const { replay, film: g, space } = this
    const { trail, version, ago, stage } = replay
    if (!trail || stage === 'rewind') return
    if (this.exposed.version !== version) {
      this.fitSky(g)
      g.clearRect(0, 0, space.width, space.horizon)
      this.exposed = { version, ago: trail.span }
    }
    const from = this.exposed.ago
    if (ago >= from) return
    this.exposed.ago = ago
    const { pole, scale, fieldScale } = space
    g.globalCompositeOperation = 'lighten'
    g.lineCap = 'butt'
    const arc = (radius: number, angle: number, hours: number, color: Rgb, width: number, alpha: number): void => {
      if (hours <= ago) return
      g.strokeStyle = rgba(color, alpha)
      g.lineWidth = width
      g.beginPath()
      // 継ぎ目が空かないように、わずかに重ねる
      g.arc(pole.x, pole.y, radius, angle + ago * TURN, angle + Math.min(from, hours) * TURN + 0.0016)
      g.stroke()
    }
    DUST.forEach(({ radius, angle, color, bright }, i) => {
      if (i % DUST_LINES === 0 && radius < FIELD) arc(radius * fieldScale, angle, Infinity, color, 0.4 + bright * 0.8, 0.05 + bright * 0.15)
    })
    for (const { line, radius, angle } of replay.rings) {
      if (!line.clear) arc(radius, angle, line.hours, line.app.look.color, scale, 0.15)
    }
    g.globalCompositeOperation = 'source-over'
  }

  private ringAt(x: number, y: number): Ring | null {
    const { ago, stage } = this.replay
    if (stage === 'rewind') return null
    const { pole } = this.space
    const [radius, angle] = [Math.hypot(x - pole.x, y - pole.y), Math.atan2(y - pole.y, x - pole.x)]
    let best: Ring | null = null
    let near = TOUCH_LINE
    for (const ring of this.replay.rings) {
      const away = Math.abs(ring.radius - radius)
      if (!ring.line.clear || away >= near) continue
      const turn = (((angle - ring.angle - ago * TURN) % CIRCLE) + CIRCLE) % CIRCLE
      if (ring.line.hours <= ago) continue // まだ灯っていない
      const slack = TOUCH_LINE / Math.max(1, ring.radius)
      if (turn > (ring.line.hours - ago) * TURN + slack && turn < CIRCLE - slack) continue
      near = away
      best = ring
    }
    return best
  }

  /** 湖に、空を上下さかさに映す。横に少しずつずらして、さざ波にする。 */
  private lake(model: SkyModel, width: number, height: number, horizon: number): void {
    const { g, sky, ratio } = this
    const time = this.still ? 0 : this.time
    const deep = height - horizon
    for (let y = 0; y < deep; y += STRIP) {
      const share = y / deep
      const from = clamp(horizon - (y + STRIP) * (1.25 + share * 1.6), 0, horizon - 3)
      const shift = Math.sin((y * 0.55) / (1 + share * 2) + time * 1.5) * (0.5 + share * 5) + (noise(y * 0.3 - time * 0.9, 60) - 0.5) * (1 + share * 8)
      g.drawImage(sky.canvas, 0, from * ratio, width * ratio, 3 * ratio, shift - 8, horizon + y, width + 16, STRIP + 0.6)
    }
    const dark = g.createLinearGradient(0, horizon, 0, height)
    dark.addColorStop(0, 'rgba(4,16,24,.3)')
    dark.addColorStop(1, 'rgba(3,10,17,.8)')
    g.fillStyle = dark
    g.fillRect(0, horizon, width, deep)
    g.fillStyle = 'rgba(150,225,220,.16)'
    g.fillRect(0, horizon - 0.5, width, 1)
    for (const figure of model.figures.values()) if (figure.app.kind === 'big') this.glitter(figure, deep, time)
  }

  /** ゲームの明るい星から、湖に落ちる光の筋。 */
  private glitter(figure: Figure, deep: number, time: number): void {
    const { g, space, replay } = this
    const { scale, horizon } = space
    const [x, y] = this.turned(this.model!.dotAt(figure, HEAD), replay.ago * TURN)
    const light = figure.fade * this.dimming(figure.app) * (1 - figure.chill * 0.6) * (1 - replay.shown * 0.6)
    if (y > horizon || light < 0.02) return
    g.save()
    g.globalCompositeOperation = 'lighter'
    g.fillStyle = rgba(mix(mix(figure.app.look.color, ALARM, figure.alarm * 0.85), WHITE, 0.5), 1)
    for (let down = 3; down < deep; down += 4) {
      const share = down / deep
      const wide = (5 + share * 30) * scale * (0.35 + 0.65 * noise(down * 0.37 - time * 1.6, 70))
      const shift = (noise(down * 0.5 + time * 1.1, 71) - 0.5) * (4 + share * 26) * scale
      g.globalAlpha = light * (0.3 - 0.2 * share) * noise(down * 0.8 + time * 2.2, 72)
      g.beginPath()
      g.ellipse(x + shift, horizon + down, wide, 1.1, 0, 0, CIRCLE)
      g.fill()
    }
    g.restore()
  }

  private write(text: string, x: number, y: number, color: string): void {
    const { g } = this
    g.lineWidth = 3.5
    g.lineJoin = 'round'
    g.strokeStyle = 'rgba(3,10,18,.82)'
    g.strokeText(text, x, y)
    g.fillStyle = color
    g.fillText(text, x, y)
  }

  /** プロセスの多い星座に、名前を薄く添える。名前を隠している間は、出さない。 */
  private faintNames(model: SkyModel): void {
    if (this.naming < 0.02 || this.names.masked || this.chosen) return
    const { g, space } = this
    g.textAlign = 'center'
    g.font = `400 11px ${FONT}`
    g.globalAlpha = this.naming
    for (const figure of model.figures.values()) {
      const { app, worry } = figure
      if (app.count < NAMED || app.kind === 'big' || worry || app === model.busiest || app === this.hovered) continue
      const [x, y] = space.toScreen(figure.u, figure.v)
      this.write(this.names.app(app), x, y + figure.frame.reach * space.scale + 12, rgba(mix(app.look.color, WHITE, 0.35), 0.62 * figure.fade * this.dimming(app)))
    }
    g.globalAlpha = 1
  }

  /** 線の先に名前、後から始めたものは、線の始まりに時刻を添える。重なったら、少しずらすか、出さない。 */
  private nameRings([left, right]: ClearRange): void {
    const { g, replay, space, chosen } = this
    const { trail, named } = replay
    if (!trail) return
    const { pole, horizon } = space
    const boxes: { x: number; y: number; width: number }[] = []
    g.textAlign = 'left'
    const put = (text: string, angle: number, radius: number, color: string, font: string, isChosen: boolean): void => {
      const [px, py] = [pole.x + Math.cos(angle) * radius, pole.y + Math.sin(angle) * radius]
      if (py > horizon - 4 || py < TOP - 12 || px < left || px > right) return
      g.font = font
      const width = g.measureText(text).width
      const x = Math.max(left + 4, Math.min(right - width - 4, Math.cos(angle) >= -0.15 ? px + 9 : px - 9 - width))
      const isTaken = (y: number): boolean => boxes.some((box) => x < box.x + box.width && box.x < x + width && Math.abs(box.y - y) < 15)
      const y = [4, 12, -4, 20, -12, 28].map((shift) => py + shift).find((at) => !isTaken(at)) ?? (isChosen ? py + 4 : null)
      if (y === null) return
      boxes.push({ x, y, width })
      this.write(text, x, y, color)
    }
    const only = chosen && replay.shows(chosen.app.key) ? chosen.app.key : null
    const lines = replay.rings.filter(({ line }) => line.clear && (!only || line.key === only))
    g.globalAlpha = named
    for (const { line, radius, angle } of lines) {
      const name = [...this.names.app(line.app)]
      const text = name.length > MAX_NAME ? `${name.slice(0, MAX_NAME - 1).join('')}…` : name.join('')
      put(text, angle, radius, rgba(mix(line.app.look.color, WHITE, 0.72), 1), `600 13px ${FONT}`, Boolean(only))
    }
    for (const { line, radius, angle } of lines) {
      if (line.cut || (!line.late && !only)) continue
      put(clockText(trail.now, line.hours), angle + line.hours * TURN, radius, 'rgb(190,215,220)', `400 12px ${FONT}`, Boolean(only))
    }
    g.globalAlpha = 1
  }

  /** 要注意のもの、選んだ星か一覧で乗せているアプリ、いちばん重いアプリとゲームの順に、名札を付ける。 */
  private tag(model: SkyModel, [left, right]: ClearRange): void {
    const { chosen, hovered, tags, space } = this
    const room = { left, right, top: TOP, bottom: space.horizon - 8 }
    const put = (one: Light | undefined, bright: boolean): void => {
      if (!one) return
      const [x, y] = one.type === 'speck' ? this.speckAt(one) : space.toScreen(one.u, one.v)
      const reach = one.type === 'speck' ? 8 : one.app.kind === 'big' ? 20 : one.frame.reach
      tags.put(one, { x, y }, reach * space.scale, bright, one.worry, room)
    }
    const told = new Set<App>()
    for (const one of model.worried) {
      told.add(one.app)
      if (one !== chosen) put(one, false)
    }
    if (chosen) put(chosen, true)
    else if (hovered && !told.has(hovered)) put(model.dwellersOf(hovered.key)[0], true)
    const { busiest } = model
    const games = [...model.figures.values()].flatMap(({ app }) => (app.kind === 'big' ? [app] : []))
    for (const app of new Set([...(busiest ? [busiest] : []), ...games])) {
      if (!told.has(app) && app !== (chosen?.app ?? hovered)) put(model.dwellersOf(app.key)[0], false)
    }
    tags.draw()
  }
}

/** 光の十字の、1本。 */
function spikeStrip(): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = 128
  canvas.height = 3
  const g = canvas.getContext('2d')!
  const across = g.createLinearGradient(0, 0, 128, 0)
  across.addColorStop(0, 'rgba(255,255,255,0)')
  across.addColorStop(0.5, 'rgba(255,255,255,1)')
  across.addColorStop(1, 'rgba(255,255,255,0)')
  g.fillStyle = across
  g.fillRect(0, 1, 128, 1)
  g.fillStyle = 'rgba(255,255,255,.12)'
  g.fillRect(24, 0, 80, 3)
  return canvas
}

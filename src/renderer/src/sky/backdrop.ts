import { mix, rgba, type Rgb } from '../color'
import { between, seeded, type Random } from '../tank/dice'
import { noise, noise2 } from './noise'
import { bandAt, FIELD, type SkySpace } from './space'

const CIRCLE = Math.PI * 2
const WHITE: Rgb = [255, 255, 255]
const TINTS: readonly Rgb[] = [[150, 200, 255], [255, 214, 170], [180, 255, 240]]
/** 天の川の紙の、1辺の上限(ピクセル)。 */
const MAX_SIDE = 4096
/** 細かさがこれだけ変わったら、天の川を描き直す。 */
const REPAINT = 1.25

/** だれのものでもない星。動かない星からの隔たりは、拡大率が1のときのピクセル。 */
export interface Dust {
  radius: number
  angle: number
  color: Rgb
  /** 明るさと大きさを決める(0〜1)。 */
  bright: number
}

export const DUST: readonly Dust[] = ((random) =>
  Array.from({ length: 1000 }, (_, i) => ({
    radius: Math.sqrt(random()) * FIELD,
    angle: random() * CIRCLE,
    color: mix(WHITE, TINTS[i % TINTS.length]!, 0.55),
    bright: random() ** 5
  })))(seeded(5))

type Page = CanvasRenderingContext2D
const newPage = (): Page => document.createElement('canvas').getContext('2d')!

/** 空の色、天の川、山と木の影を、ためておく絵。 */
export class Backdrop {
  private readonly air = newPage()
  private readonly field = newPage()
  private readonly ground = newPage()
  private painted = { version: -1, ratio: 0 }
  /** 天の川の紙の細かさと、描きかけの続き。 */
  private fine = 0
  private work: Generator<void> | null = null

  constructor(private readonly space: SkySpace) {}

  release(): void {
    for (const { canvas } of [this.air, this.field, this.ground]) canvas.width = canvas.height = 1
    this.painted = { version: -1, ratio: 0 }
    this.fine = 0
    this.work = null
  }

  /** 大きさが変わっていれば描き直す。天の川は時間がかかるので、untilまでに描けた分だけ進める。 */
  prepare(ratio: number, until: number): void {
    const { version, fieldScale } = this.space
    if (this.painted.version !== version || this.painted.ratio !== ratio) {
      this.painted = { version, ratio }
      this.paintAir(ratio)
      this.paintGround(ratio)
      const fine = Math.min(fieldScale * ratio, MAX_SIDE / 2 / FIELD)
      if (!this.fine || Math.abs(Math.log(fine / this.fine)) > Math.log(REPAINT)) {
        this.fine = fine
        this.field.canvas.width = this.field.canvas.height = Math.ceil(FIELD * 2 * fine)
        this.field.setTransform(fine, 0, 0, fine, FIELD * fine, FIELD * fine)
        this.work = paintField(this.field)
      }
    }
    while (this.work && performance.now() < until) if (this.work.next().done) this.work = null
  }

  drawAir(g: Page): void {
    g.drawImage(this.air.canvas, 0, 0, this.space.width, this.space.horizon)
  }

  /** turnは、動かない星を中心に回した角度。 */
  drawField(g: Page, turn: number, alpha: number): void {
    const { pole, fieldScale } = this.space
    const half = FIELD * fieldScale
    g.save()
    g.translate(pole.x, pole.y)
    g.rotate(turn)
    g.globalAlpha = alpha
    g.drawImage(this.field.canvas, -half, -half, half * 2, half * 2)
    g.restore()
  }

  drawGround(g: Page): void {
    g.drawImage(this.ground.canvas, 0, 0, this.space.width, this.space.horizon)
  }

  private fit(g: Page, ratio: number): void {
    g.canvas.width = Math.max(1, Math.round(this.space.width * ratio))
    g.canvas.height = Math.max(1, Math.round(this.space.horizon * ratio))
    g.setTransform(ratio, 0, 0, ratio, 0, 0)
  }

  private paintAir(ratio: number): void {
    const { air: g, space } = this
    const { width, horizon } = space
    this.fit(g, ratio)
    const down = g.createLinearGradient(0, 0, 0, horizon)
    for (const [at, color] of [[0, '#030913'], [0.45, '#06172a'], [0.78, '#0b2c3e'], [1, '#1a5560']] as const) down.addColorStop(at, color)
    g.fillStyle = down
    g.fillRect(0, 0, width, horizon)
    const light = g.createRadialGradient(width / 2, horizon + 40, 0, width / 2, horizon + 40, width * 0.6)
    light.addColorStop(0, 'rgba(120,220,205,.2)')
    light.addColorStop(1, 'rgba(120,220,205,0)')
    g.fillStyle = light
    g.fillRect(0, 0, width, horizon)
  }

  /** 湖の向こうの、山と、もみの木の影。 */
  private paintGround(ratio: number): void {
    const { ground: g, space } = this
    const { width, horizon, scale } = space
    this.fit(g, ratio)
    const random = seeded(8)
    const slope = (top: number, from: string, to: string): CanvasGradient => {
      const down = g.createLinearGradient(0, horizon - top, 0, horizon)
      down.addColorStop(0, from)
      down.addColorStop(1, to)
      return down
    }
    const hill = (base: number, high: number, row: number, fill: CanvasGradient): void => {
      g.fillStyle = fill
      g.beginPath()
      g.moveTo(0, horizon)
      for (let x = 0; x <= width + 4; x += 4) {
        g.lineTo(x, horizon - base - high * (noise(x / (190 * scale) + row, row) + 0.3 * noise(x / 40 + row, row + 3)))
      }
      g.lineTo(width, horizon)
      g.fill()
    }
    hill(10 * scale, 52 * scale, 21, slope(78 * scale, '#0c2f3c', '#1b5260'))
    hill(4 * scale, 30 * scale, 33, slope(44 * scale, '#082430', '#11404c'))
    const share = width / (1280 * scale)
    for (const [count, tall, color] of [[150, 30, '#071c23'], [120, 52, '#04121a']] as const) {
      g.fillStyle = color
      for (let i = 0; i < count * share; i++) {
        const x = random() * width
        // 真ん中は低く、まばらにして、空を広く見せる
        const edge = Math.abs(x / width - 0.46) * 2
        const isKept = random() < 0.25 + edge * 1.1
        const high = (8 + tall * (0.25 + edge ** 1.5) * between(random, 0.55, 1.3)) * scale
        if (isKept) fir(g, x, horizon, high, random)
      }
    }
    const mist = slope(26 * scale, 'rgba(120,205,205,0)', 'rgba(120,205,205,.13)')
    g.fillStyle = mist
    g.fillRect(0, horizon - 26 * scale, width, 26 * scale)
  }
}

/** もみの木の影。 */
function fir(g: Page, x: number, base: number, high: number, random: Random): void {
  const tiers = Math.max(4, Math.round(high / 6))
  const wideAt = (i: number): number => high * 0.23 * (i / tiers) * between(random, 0.8, 1.2)
  g.beginPath()
  g.moveTo(x, base - high)
  for (let i = 1; i <= tiers; i++) {
    const [wide, y] = [wideAt(i), base - high + (high * i) / tiers]
    g.lineTo(x + wide, y)
    g.lineTo(x + wide * 0.45, y - (high / tiers) * 0.15)
  }
  g.lineTo(x, base)
  for (let i = tiers; i >= 1; i--) {
    const [wide, y] = [wideAt(i), base - high + (high * i) / tiers]
    g.lineTo(x - wide * 0.45, y - (high / tiers) * 0.15)
    g.lineTo(x - wide, y)
  }
  g.fill()
}

const normal = (random: Random): number => Math.sqrt(-2 * Math.log(random() + 1e-9)) * Math.cos(CIRCLE * random())

/** 天の川と、だれのものでもない星。時間がかかるので、少しずつ描けるように、途中で区切る。 */
function* paintField(g: Page): Generator<void> {
  const random = seeded(5)
  const thick = (along: number): number =>
    48 + 46 * noise(along / 170 + 60, 5) + 34 * Math.exp(-((along + 120) ** 2) / 90000)
  /** 天の川の中を通る、暗い筋の位置。 */
  const rift = (along: number): number => 10 + (noise(along / 90 + 40, 3) - 0.5) * 70
  const blob = (x: number, y: number, radius: number, color: Rgb, alpha: number): void => {
    const soft = g.createRadialGradient(x, y, 0, x, y, radius)
    soft.addColorStop(0, rgba(color, alpha))
    soft.addColorStop(1, rgba(color, 0))
    g.fillStyle = soft
    g.fillRect(x - radius, y - radius, radius * 2, radius * 2)
  }
  const dot = (x: number, y: number, size: number, color: Rgb, alpha: number): void => {
    g.fillStyle = rgba(color, alpha)
    g.beginPath()
    g.arc(x, y, size, 0, CIRCLE)
    g.fill()
  }
  g.clearRect(-FIELD, -FIELD, FIELD * 2, FIELD * 2)
  g.globalCompositeOperation = 'lighter'
  for (let i = 0; i < 1500; i++) {
    const along = between(random, -FIELD, FIELD)
    const across = normal(random) * thick(along)
    const warm = Math.exp(-((along + 120) ** 2) / 120000) * Math.exp(-(across ** 2) / 3200)
    const dense = noise2(along / 46 + 90, across / 40 + 90)
    blob(...bandAt(along, across), between(random, 18, 70), mix([70, 130, 165], [214, 176, 158], warm * 0.8), 0.016 + 0.052 * dense)
    if (i % 40 === 39) yield
  }
  g.globalCompositeOperation = 'destination-out'
  for (let i = 0; i < 620; i++) {
    const along = between(random, -FIELD, FIELD)
    const across = rift(along) + normal(random) * 15
    blob(...bandAt(along, across), between(random, 9, 34), [0, 0, 0], 0.07 + 0.13 * noise2(along / 30 + 60, across / 30 + 60))
    if (i % 40 === 39) yield
  }
  g.globalCompositeOperation = 'lighter'
  for (let i = 0; i < 5200; i++) {
    const along = between(random, -FIELD, FIELD)
    const across = normal(random) * thick(along) * 0.95
    const [size, tint, bright, luck] = [random(), random(), random(), random()]
    if (Math.abs(across - rift(along)) < 15 && luck < 0.8) continue
    dot(...bandAt(along, across), 0.35 + size ** 4 * 0.9, mix([170, 215, 235], [255, 225, 200], tint), 0.16 + bright ** 3 * 0.62)
    if (i % 300 === 299) yield
  }
  for (const { radius, angle, color, bright } of DUST) {
    dot(Math.cos(angle) * radius, Math.sin(angle) * radius, 0.45 + bright * 1.05, color, 0.22 + bright * 0.7)
  }
  g.globalCompositeOperation = 'source-over'
}

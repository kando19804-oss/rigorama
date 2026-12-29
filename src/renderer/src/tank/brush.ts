import { mix, rgba, type Rgb } from '../color'
import type { GlowSheet } from '../scene/glow'
import type { App, Dweller, Fish, Shrimp } from './creature'
import { DEPTH, type TankSpace } from './space'

/** 何を目立たせるか。どちらもnullなら、すべて同じに描く。 */
export interface Focus {
  chosen: Dweller | null
  /** 一覧で、マウスを乗せているアプリ。 */
  app: App | null
}

/** 深いところの水の色。 */
export const WATER: Rgb = [20, 62, 72]
/** 体の奥が暗く見えるようにする色。 */
const INSIDE: Rgb = mix(WATER, [4, 14, 18], 0.55)
const WHITE: Rgb = [255, 255, 255]
const SHELL: Rgb = [92, 150, 160]
/** 要注意の名札と輪の色と、その光の色。ほかの生き物には使わない。 */
export const ALARM: Rgb = [255, 106, 85]
const GLARE: Rgb = [255, 72, 24]
/** 固まったものの、色が抜けた体。 */
const ASH: Rgb = [158, 176, 182]
/** 真正面から見ているが、横へのくねりが見えるように、体だけ少し上からのぞいた形にする。 */
const TILT = 0.34
/** 背骨の点の数。大きく描くほど、細かくする。 */
const FINEST = 36
const PLAIN = 15
const COARSE = 8
/** 体の幅は、高さより少し薄い。 */
const FLATNESS = 0.78
const CIRCLE = Math.PI * 2

/** 明るさを変えずに色を使い回せるように、にじむ光の色は粗くそろえる。アプリがどれだけ多くても、およそ1200色に収まる。 */
const coarse = (color: Rgb): Rgb => color.map((v) => (Math.trunc(v) >> 4) << 4) as unknown as Rgb

/** 重ねて塗った2色を、1回で塗れる色にする。amountは、手前の色の濃さ。 */
function glaze(color: Rgb, amount: number, under: number): string {
  const alpha = 1 - (1 - under) * (1 - amount)
  return rgba(mix(INSIDE, color, amount / alpha), alpha)
}

const blend = (from: number, to: number, share: number): number => from + (to - from) * share

type Points = Float64Array
const points = (): Points => new Float64Array(FINEST)
type Pair = readonly [x: number, y: number]

/** 魚とエビを、線と透ける面で描く。 */
export class Brush {
  /** 描く先。ふだんは画面で、絵をためておくときは裏の紙になる。 */
  g: CanvasRenderingContext2D
  time = 0
  /** 動きを減らす設定か。 */
  still = false
  focus: Focus = { chosen: null, app: null }
  // 背骨の点、向き、体の高さと、背と腹の線。毎回作らず、使い回す
  private readonly px = points()
  private readonly py = points()
  private readonly angle = points()
  private readonly tall = points()
  private readonly radius = points()
  private readonly nx = points()
  private readonly ny = points()
  private readonly backX = points()
  private readonly backY = points()
  private readonly bellyX = points()
  private readonly bellyY = points()
  /** 体の高さに対する、横幅。ふくらむと丸くなる。 */
  private flatness = FLATNESS
  /** 輪郭の外側だけを取り出すための紙。 */
  private readonly outline = document.createElement('canvas').getContext('2d')!

  constructor(
    private readonly screen: CanvasRenderingContext2D,
    private readonly space: TankSpace,
    private readonly glows: GlowSheet
  ) {
    this.g = screen
  }

  /** 画面の1ピクセルに、いくつの点があるか。 */
  get ratio(): number {
    return this.screen.canvas.width / this.space.width
  }

  /** 重ねるほど明るくなる、にじんだ光。今の濃さに掛け合わせる。 */
  shine(x: number, y: number, color: Rgb, radius: number, alpha: number): void {
    if (alpha < 0.01 || radius < 0.5) return
    const { g } = this
    const before = g.globalAlpha
    g.globalAlpha = before * Math.min(1, alpha)
    g.globalCompositeOperation = 'lighter'
    this.glows.stamp(g, coarse(color), x, y, radius)
    g.globalCompositeOperation = 'source-over'
    g.globalAlpha = before
  }

  /** 目立たせたいもの以外は、薄くする。 */
  private dimming(dweller: Dweller): number {
    const { chosen, app } = this.focus
    if (chosen) return dweller === chosen ? 1 : dweller.app === chosen.app ? 0.8 : 0.2
    return app && app !== dweller.app ? 0.2 : 1
  }

  /** 要注意のものを、オレンジの光で包み、輪をゆっくり広げる。 */
  private halo({ alarm, own }: Dweller, x: number, y: number, size: number): void {
    if (alarm < 0.02) return
    const { g, time, still } = this
    const radius = Math.max(26, size)
    this.shine(x, y, GLARE, radius * 1.3, alarm * (still ? 0.62 : 0.55 + 0.13 * Math.sin(time * 1.9)))
    const spread = still ? 0.45 : (time * 0.3 + own) % 1
    g.strokeStyle = rgba(ALARM, alarm * (1 - spread) * 0.85)
    g.lineWidth = 1.6
    g.beginPath()
    g.arc(x, y, radius * (0.55 + spread * 0.75), 0, CIRCLE)
    g.stroke()
  }

  fish(f: Fish): void {
    const { g, space } = this
    const { look, kind } = f.app
    const big = kind === 'big'
    const small = kind === 'small'
    const length = fishSize(f, space)
    const x = space.screenX(f.x, f.z)
    const y = space.screenY(f.y, f.z)
    if (f.waiting > 0 || x < -length || x > space.width + length || length < 3) return

    const chosen = f === this.focus.chosen
    const far = (f.z / DEPTH) * (chosen ? 0.15 : 1 - 0.75 * f.alarm) // 選んだ魚と要注意の魚は、奥にいてもはっきり見せる
    const alpha = f.fade * this.dimming(f) * (1 - far * 0.45)
    if (alpha < 0.02) return
    const fog = far * 0.52
    const color = mix(mix(look.color, ASH, f.chill * 0.92), WATER, fog)
    const pale = mix(color, WHITE, 0.45 * (1 - fog * 0.7))

    const count = small || length < 34 ? COARSE : length > 150 ? FINEST : PLAIN
    const end = count - 1
    const at = (share: number): number => Math.round(end * share)
    this.flatness = blend(FLATNESS, 1, f.puff)
    const sway = this.bend(f, x, y, length, count)
    const folded = !small && length > 40 && this.isFolded(count)
    const heart = at(0.36)
    const { px, py, backX, backY, bellyX, bellyY, radius, angle } = this

    g.globalAlpha = alpha
    g.lineCap = g.lineJoin = 'round'
    this.halo(f, x, y, length)
    this.shine(px[heart]!, py[heart]!, color, length * (small ? 0.75 : 0.62), (small ? 0.3 : 0.2) + f.activity * 0.3 + (chosen ? 0.35 : 0))

    // ひれは、まとめて1回で塗る
    g.beginPath()
    this.tailFin(f, length, end, sway)
    if (!small && length > 16) {
      const height = length * (big ? 0.1 : [0.075, 0.12, 0.09][look.dorsal]!) * (1 - f.puff * 0.6)
      this.fin(backX, backY, at(0.24), at([0.5, 0.62, 0.78][look.dorsal]!), height, big ? 0.75 : 0.35)
      this.fin(bellyX, bellyY, at(0.58), at(0.8), -height * 0.62, big ? 0.8 : 0.45)
    }
    g.fillStyle = rgba(color, 0.24)
    g.fill()
    g.strokeStyle = rgba(color, 0.62)
    g.lineWidth = Math.max(0.6, length * 0.006)
    g.stroke()

    this.body(length, count, color, pale, 0.2 + f.activity * 0.14 + (chosen ? 0.16 : 0), folded)
    if (f.puff > 0.15) this.spines(length, end, f.puff, pale)
    if (!small && length > 34) {
      const glow = radius[heart]! * (big ? 2 : 1.15)
      const strength = big ? 0.3 + f.activity * 0.1 : 0.38 + f.activity * 0.25
      this.shine(px[heart]!, py[heart]! + radius[heart]! * 0.3, big ? color : pale, glow, strength) // 透けて見える、体の中の光
    }
    const step = Math.max(1, Math.round(end / 14))
    if (look.stripes && length > 30 && !folded) {
      g.beginPath()
      for (let i = 0; i < look.stripes; i++) {
        const j = at(0.3 + (0.5 * i) / look.stripes)
        const bulge = Math.min(end, j + step)
        this.across(j, 0.93, px[bulge]!, py[bulge]!)
      }
      g.strokeStyle = rgba(pale, 0.58)
      g.lineWidth = Math.max(1, length * 0.027)
      g.stroke()
    }

    // 胸びれ、えら、体の横の線も、まとめて1回で引く
    g.beginPath()
    if (!small && length > 26) {
      const j = at(0.27)
      this.sideFin(px[j]!, py[j]! + radius[j]! * 0.42, Math.cos(angle[j]!), length * (big ? 0.2 : 0.11) * (1 - f.puff * 0.3), f.phase * (big ? 0.5 : 0.6))
      g.fillStyle = rgba(color, 0.34)
      g.fill()
      if (!folded) this.across(at(0.21), 0.72, px[at(0.28)]!, py[at(0.28)]!)
    }
    if (small || length > 22) {
      g.moveTo(px[1]!, py[1]!)
      this.curve(px, py, 2, count)
      g.strokeStyle = rgba(pale, small ? 0.55 : 0.4)
      g.lineWidth = Math.max(0.6, length * (small ? 0.022 : 0.006))
      g.stroke()
    }
    if (big) {
      // ゲームの魚は、脇腹に灯りが並ぶ
      for (let i = at(0.2), n = 0; i < end; i += step, n++) {
        const lamp: Rgb = n % 2 ? [255, 120, 200] : [120, 235, 255]
        this.shine(px[i]!, py[i]! + radius[i]! * 0.12, lamp, length * 0.026, 0.67 + 0.33 * Math.sin(this.time * 2.2 - (i / end) * 10))
      }
    }
    if (length > 13) this.eyes(length, end, (small ? 0.026 : big ? 0.011 : 0.02) * (1 + f.puff * 0.6))
    g.globalAlpha = 1
  }

  /** 背骨の点を、頭から尾へ置く。送る波と、曲がった分の遅れを足す。尾の先の向きを返す。 */
  private bend(f: Fish, x: number, y: number, length: number, count: number): number {
    const { px, py, angle, tall, radius, nx, ny, backX, backY, bellyX, bellyY } = this
    const big = f.app.kind === 'big'
    const [level, climb] = [Math.cos(f.pitch), Math.sin(f.pitch)]
    const turn = Math.max(-2.6, Math.min(2.6, f.turn)) * (big ? 0.75 : 0.6) * Math.min(1, 0.45 + f.speed * 0.4)
    const beat = f.beat * (big ? 0.75 : 1)
    const wave = big ? 3.6 : 4.6
    const step = 1 / (count - 1)
    const plump = f.puff * f.puff * (3 - 2 * f.puff)
    // 体の真ん中が、魚の位置に来るように、頭を少し前に出す
    let dx = 0.44 * Math.cos(f.yaw) * level
    let dy = 0.44 * climb
    let dz = 0.44 * Math.sin(f.yaw) * level
    for (let i = 0; i < count; i++) {
      const share = i * step
      const a = f.yaw - turn * (share - 0.2) + beat * (0.12 + 1.45 * share * share) * Math.sin(f.phase - share * wave)
      angle[i] = a
      if (i) {
        dx -= Math.cos(a) * level * step
        dy -= climb * step
        dz -= Math.sin(a) * level * step
      }
      px[i] = x + dx * length
      py[i] = y - (dy + dz * TILT) * length
      const slim = f.app.look.girth * (2.45 * share ** 0.52 * (1 - share) ** 1.12 + 0.075)
      tall[i] = blend(slim, 0.46 * Math.sqrt(Math.max(0, 1 - (2 * share - 1) ** 2)) + 0.02, plump)
    }
    for (let i = 0; i < count; i++) {
      const [a, b] = [Math.max(0, i - 1), Math.min(count - 1, i + 1)]
      const [tx, ty] = [px[b]! - px[a]!, py[b]! - py[a]!]
      const size = Math.hypot(tx, ty) || 1
      const wide = tall[i]! * this.flatness * Math.abs(Math.sin(angle[i]!)) // 正面を向くほど、横幅が見える
      const r = (Math.hypot(wide * ty, tall[i]! * tx) / size) * length
      const flip = tx < 0 ? -1 : 1
      radius[i] = r
      nx[i] = (ty / size) * flip
      ny[i] = (-tx / size) * flip
      backX[i] = px[i]! + nx[i]! * r
      backY[i] = py[i]! + ny[i]! * r
      bellyX[i] = px[i]! - nx[i]! * r
      bellyY[i] = py[i]! - ny[i]! * r
    }
    return angle[count - 1]! + beat * 0.95 * Math.sin(f.phase - wave - 1)
  }

  /** 体のどこかが、手前か奥を向いているか。 */
  private isFolded(count: number): boolean {
    for (let i = 0; i < count; i++) if (Math.abs(Math.cos(this.angle[i]!)) < 0.5) return true
    return false
  }

  /** 点をなめらかにつなぐ。fromからtoの手前まで。 */
  private curve(xs: Points, ys: Points, from: number, to: number): void {
    const { g } = this
    const step = to > from ? 1 : -1
    for (let i = from; i !== to; i += step) {
      const next = i + step
      if (next === to) g.lineTo(xs[i]!, ys[i]!)
      else g.quadraticCurveTo(xs[i]!, ys[i]!, (xs[i]! + xs[next]!) / 2, (ys[i]! + ys[next]!) / 2)
    }
  }

  /** 体を横切る線。shareは、体の高さに対する長さ。 */
  private across(i: number, share: number, x: number, y: number): void {
    const { g, px, py, nx, ny, radius } = this
    const [dx, dy] = [nx[i]! * radius[i]! * share, ny[i]! * radius[i]! * share]
    g.moveTo(px[i]! + dx, py[i]! + dy)
    g.quadraticCurveTo(x, y, px[i]! - dx, py[i]! - dy)
  }

  private tailFin(f: Fish, length: number, end: number, angle: number): void {
    const { g, backX, backY, bellyX, bellyY } = this
    const { tail } = f.app.look
    const { kind } = f.app
    const long = (kind === 'big' ? 0.27 : kind === 'small' ? 0.2 : tail === 2 ? 0.25 : 0.2) * length
    const high =
      (kind === 'big' ? 0.17 : kind === 'small' ? 0.095 : 0.13 + 0.03 * tail) * length * (1 + 0.08 * Math.sin(f.phase))
    const notch = kind === 'big' ? 0.36 : [0.6, 1.12, 0.42][tail]!
    const [x, y] = [this.px[end]!, this.py[end]!]
    const dx = -Math.cos(angle) * long
    const dy = (Math.sin(angle) * TILT + Math.sin(f.pitch) * 0.8) * long
    g.moveTo(backX[end]!, backY[end]!)
    g.quadraticCurveTo(x + dx * 0.45, y + dy * 0.4 - high * 0.45, x + dx, y + dy - high)
    g.quadraticCurveTo(x + dx * (notch + 0.06), y + dy * notch - high * 0.42, x + dx * notch, y + dy * notch)
    g.quadraticCurveTo(x + dx * (notch + 0.06), y + dy * notch + high * 0.42, x + dx, y + dy + high)
    g.quadraticCurveTo(x + dx * 0.45, y + dy * 0.4 + high * 0.45, bellyX[end]!, bellyY[end]!)
    g.closePath()
  }

  /** 背びれと、しりびれ。後ろへ流す。heightが負なら、腹の側へ出す。 */
  private fin(xs: Points, ys: Points, from: number, to: number, height: number, sweep: number): void {
    const { g, px, nx, ny } = this
    const lean = (px[to]! - px[from]!) * sweep
    const middle = (from + to) >> 1
    const [mx, my] = [nx[middle]! * height, ny[middle]! * height]
    g.moveTo(xs[from]!, ys[from]!)
    g.quadraticCurveTo(xs[from]! + lean * 0.4 + mx * 0.9, ys[from]! + my * 0.9, xs[middle]! + lean + mx, ys[middle]! + my)
    g.quadraticCurveTo(
      xs[to]! + lean * 0.5 + nx[to]! * height * 0.35,
      ys[to]! + ny[to]! * height * 0.35,
      xs[to]!,
      ys[to]!
    )
    for (let i = to - 1; i > from; i--) g.lineTo(xs[i]!, ys[i]!)
    g.closePath()
  }

  private sideFin(x: number, y: number, ahead: number, size: number, phase: number): void {
    const { g } = this
    const flap = 0.5 + 0.38 * Math.sin(phase + 1)
    g.moveTo(x, y)
    g.quadraticCurveTo(x - ahead * size * 0.55, y + size * (flap - 0.35), x - ahead * size, y + size * flap)
    g.quadraticCurveTo(x - ahead * size * 0.6, y + size * (flap * 0.75 + 0.25), x - ahead * size * 0.05, y + size * 0.2)
    g.closePath()
  }

  private body(length: number, count: number, color: Rgb, pale: Rgb, tint: number, folded: boolean): void {
    const { g, px, py, backX, backY, bellyX, bellyY } = this
    g.fillStyle = glaze(color, tint, 0.5)
    if (folded) {
      const shape = this.solid(count, length)
      g.fill(shape)
      const area = this.bounds(count, length)
      this.rim(shape, rgba(color, 0.2), Math.max(1, Math.min(4, length * 0.0175)), area)
      this.rim(shape, rgba(pale, 0.9), Math.max(0.8, Math.min(1.6, length * 0.008)), area)
      return
    }
    g.beginPath()
    g.moveTo(backX[0]!, backY[0]!)
    this.curve(backX, backY, 1, count)
    g.lineTo(bellyX[count - 1]!, bellyY[count - 1]!)
    this.curve(bellyX, bellyY, count - 2, -1)
    const [noseX, noseY] = [px[0]! + (px[0]! - px[1]!) * 0.35, py[0]! + (py[0]! - py[1]!) * 0.35]
    g.quadraticCurveTo(noseX, noseY, backX[0]!, backY[0]!)
    g.closePath()
    g.fill()
    if (length > 60) {
      g.strokeStyle = rgba(color, 0.2)
      g.lineWidth = Math.max(2, Math.min(8, length * 0.035))
      g.stroke()
    }
    g.strokeStyle = rgba(pale, 0.9)
    g.lineWidth = Math.max(0.8, Math.min(2, length * 0.011))
    g.stroke()
  }

  /** 振り向く途中は、背と腹の線が重なって輪郭が崩れる。体の輪切りをつないで、1つの形にする。 */
  private solid(count: number, length: number): Path2D {
    const { px, py, angle, tall, backX, backY, bellyX, bellyY } = this
    const shape = new Path2D()
    const triangle = (a: Pair, b: Pair, c: Pair): void => {
      // 回る向きをそろえないと、重なった所が抜けてしまう
      const clockwise = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]) >= 0
      const [p, q, r] = clockwise ? [a, b, c] : [c, b, a]
      shape.moveTo(p[0], p[1])
      shape.lineTo(q[0], q[1])
      shape.lineTo(r[0], r[1])
      shape.closePath()
    }
    for (let i = 0; i < count; i++) {
      const high = Math.max(0.5, tall[i]! * length)
      const wide = Math.max(0.5, high * this.flatness * Math.abs(Math.sin(angle[i]!)))
      shape.moveTo(px[i]! + wide, py[i]!)
      shape.ellipse(px[i]!, py[i]!, wide, high, 0, 0, CIRCLE)
      if (!i) continue
      const [a, b]: Pair[] = [[backX[i - 1]!, backY[i - 1]!], [backX[i]!, backY[i]!]]
      const [c, d]: Pair[] = [[bellyX[i]!, bellyY[i]!], [bellyX[i - 1]!, bellyY[i - 1]!]]
      triangle(a!, b!, c!)
      triangle(a!, c!, d!)
    }
    return shape
  }

  /** 体が収まる範囲。[左、上、右、下]。 */
  private bounds(count: number, length: number): [number, number, number, number] {
    const area: [number, number, number, number] = [Infinity, Infinity, -Infinity, -Infinity]
    for (let i = 0; i < count; i++) {
      const room = this.tall[i]! * length + 10
      area[0] = Math.min(area[0], this.px[i]! - room)
      area[1] = Math.min(area[1], this.py[i]! - room)
      area[2] = Math.max(area[2], this.px[i]! + room)
      area[3] = Math.max(area[3], this.py[i]! + room)
    }
    return area
  }

  /** 重なった形の、いちばん外側の線だけを引く。別の紙に太く引いてから、中を抜く。 */
  private rim(shape: Path2D, color: string, width: number, area: readonly [number, number, number, number]): void {
    const { g, outline, ratio } = this
    const left = Math.floor(area[0])
    const top = Math.floor(area[1])
    const [w, h] = [Math.ceil(area[2]) - left, Math.ceil(area[3]) - top]
    const { canvas } = outline
    if (canvas.width < w * ratio || canvas.height < h * ratio) {
      canvas.width = Math.max(canvas.width, Math.ceil(w * ratio))
      canvas.height = Math.max(canvas.height, Math.ceil(h * ratio))
    }
    outline.setTransform(1, 0, 0, 1, 0, 0)
    outline.clearRect(0, 0, w * ratio + 1, h * ratio + 1)
    outline.setTransform(ratio, 0, 0, ratio, -left * ratio, -top * ratio)
    outline.lineJoin = 'round'
    outline.strokeStyle = color
    outline.lineWidth = width * 2
    outline.stroke(shape)
    outline.globalCompositeOperation = 'destination-out'
    outline.fillStyle = '#000'
    outline.fill(shape)
    outline.globalCompositeOperation = 'source-over'
    g.drawImage(canvas, 0, 0, w * ratio, h * ratio, left, top, w, h)
  }

  /** ふくらんだ体の、とげ。 */
  private spines(length: number, end: number, puff: number, color: Rgb): void {
    const { g, nx, ny, angle, backX, backY, bellyX, bellyY } = this
    const long = length * 0.09 * puff
    g.beginPath()
    for (let i = 1; i < end; i++) {
      const lean = (i / end - 0.5) * Math.cos(angle[i]!) * 1.1
      g.moveTo(backX[i]!, backY[i]!)
      g.lineTo(backX[i]! + (nx[i]! - lean) * long, backY[i]! + ny[i]! * long)
      g.moveTo(bellyX[i]!, bellyY[i]!)
      g.lineTo(bellyX[i]! - (nx[i]! + lean) * long, bellyY[i]! - ny[i]! * long)
    }
    g.strokeStyle = rgba(color, 0.75 * puff)
    g.lineWidth = 1.1
    g.stroke()
  }

  private eyes(length: number, end: number, size: number): void {
    const { g, px, py, angle, tall, radius } = this
    const place = 0.115 * end
    const i = Math.floor(place)
    const between = (values: Points): number => values[i]! + (values[i + 1]! - values[i]!) * (place - i)
    const [ahead, deep] = [Math.cos(angle[i]!), Math.sin(angle[i]!)]
    const r = Math.max(1, length * size)
    const wide = between(tall) * this.flatness * length
    for (const side of [1, -1]) {
      const facing = side * ahead
      if (facing > 0.4) continue // 体の向こう側
      const x = between(px) - side * deep * wide * 0.86
      const y = between(py) - between(radius) * (0.22 - facing * 0.1)
      g.fillStyle = '#f5ffff'
      g.beginPath()
      g.arc(x, y, r, 0, CIRCLE)
      g.fill()
      if (r <= 1.7) continue
      g.fillStyle = '#04141a'
      g.beginPath()
      g.arc(x + ahead * r * 0.2, y, r * 0.55, 0, CIRCLE)
      g.fill()
    }
  }

  shrimp(s: Shrimp): void {
    const { g, space } = this
    const { x, y, size } = shrimpPlace(s, space)
    const far = s.z / DEPTH
    const lit = Math.min(1, s.activity * 1.5 + s.rise) // ふだんは暗く、働くと色が付く
    const chosen = s === this.focus.chosen
    const alpha = s.fade * this.dimming(s) * (chosen ? 1 : (0.62 + 0.38 * Math.max(lit, s.alarm)) * (1 - far * 0.4))
    if (alpha < 0.02) return
    const color = mix(mix(mix(SHELL, s.app.look.color, lit), ASH, s.chill * 0.92), WATER, chosen ? 0 : far * 0.45)
    const pale = mix(color, WHITE, 0.35 + lit * 0.2)

    // 前を1、上を1とした形を、向きと傾きに合わせて置く
    const lean = s.rise * s.pitch * s.side
    const [co, si] = [Math.cos(lean), Math.sin(lean)]
    const face = Math.abs(s.face) < 0.25 ? (s.face < 0 ? -0.25 : 0.25) : s.face
    const curl = 1 - s.rise * 0.55 // 泳ぐときは、体を伸ばす
    const at = (u: number, v: number): Pair => {
      const up = u < 0 ? v * curl : v
      return [x + (u * co - up * si) * size * face, y - (u * si + up * co) * size]
    }
    const move = (u: number, v: number): void => g.moveTo(...at(u, v))
    const line = (u: number, v: number): void => g.lineTo(...at(u, v))
    const curve = (u: number, v: number, u2: number, v2: number): void => g.quadraticCurveTo(...at(u, v), ...at(u2, v2))

    g.globalAlpha = alpha
    g.lineCap = g.lineJoin = 'round'
    this.halo(s, x, y, size * 1.2)
    if (lit > 0.05 || chosen) this.shine(x, y, color, size * 1.3, Math.max(lit * 0.4, chosen ? 0.5 : 0))
    // ひげと脚
    const sway = Math.sin(this.time * 0.8 + s.own * 30)
    g.beginPath()
    move(0.43, 0.12)
    curve(0.78, 0.5 + sway * 0.05, 0.98, 0.16 + sway * 0.12)
    move(0.42, 0.13)
    curve(0.5, 0.62, 0.02 + sway * 0.06, 0.68 + sway * 0.03)
    if (size > 9) {
      const stride = 0.07 * Math.max(0.12, Math.min(1, s.speed * 4 + s.rise))
      for (let i = 0; i < 5; i++) {
        const u = 0.3 - i * 0.1
        const k = Math.sin(s.phase + i * 1.25) * stride
        move(u, 0.05)
        if (s.rise > 0.5) curve(u - 0.04, -0.04, u - 0.12 + k * 1.6, -0.12)
        else {
          line(u + 0.05 + k * 0.6, -0.05)
          line(u + 0.03 + k, -0.17 + Math.max(0, k) * 0.6)
        }
      }
    }
    g.strokeStyle = rgba(color, 0.6)
    g.lineWidth = Math.max(0.5, size * 0.014)
    g.stroke()
    // 殻と、腹の節
    g.beginPath()
    move(0.53, 0.13)
    curve(0.3, 0.21, 0.12, 0.26)
    curve(-0.1, 0.3, -0.28, 0.2)
    curve(-0.42, 0.11, -0.47, -0.03)
    line(-0.64, 0.01)
    curve(-0.68, -0.08, -0.57, -0.17)
    line(-0.44, -0.07)
    curve(-0.3, 0.05, -0.1, 0.06)
    curve(0.1, 0.01, 0.34, 0.04)
    g.closePath()
    g.fillStyle = glaze(color, 0.2 + lit * 0.18, 0.55)
    g.fill()
    if (size > 16) {
      for (const [u, v, u2, v2] of SEGMENTS) {
        move(u, v)
        line(u2, v2)
      }
    }
    g.strokeStyle = rgba(pale, 0.8)
    g.lineWidth = Math.max(0.7, size * 0.017)
    g.stroke()
    if (size > 16 || lit > 0.1) {
      g.fillStyle = 'rgba(240,255,255,.9)'
      g.beginPath()
      g.arc(...at(0.39, 0.15), Math.max(0.7, size * 0.03), 0, CIRCLE)
      g.fill()
    }
    g.globalAlpha = 1
  }
}

const SEGMENTS = [
  [0.12, 0.26, 0.08, 0.03],
  [-0.02, 0.27, -0.04, 0.06],
  [-0.15, 0.26, -0.15, 0.05],
  [-0.28, 0.2, -0.25, 0.02],
  [-0.39, 0.11, -0.33, -0.01]
] as const

/** 魚の、画面の上の長さ。ふくらむと、少し縮む。 */
export const fishSize = (f: Fish, space: TankSpace): number =>
  f.length * space.fit * (1 - f.puff * 0.2) * space.scaleAt(f.z) * space.unit

/** エビの、画面の上の位置と大きさ。泳ぎ出すと、見えやすいように大きくする。 */
export function shrimpPlace(s: Shrimp, space: TankSpace): { x: number; y: number; size: number } {
  const size = s.length * space.fit * space.scaleAt(s.z) * space.unit * (1 + s.rise * 1.5)
  return { x: space.screenX(s.x, s.z), y: space.screenY(s.y + 0.02, s.z) - size * 0.2, size }
}

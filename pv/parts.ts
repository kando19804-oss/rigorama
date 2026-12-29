/** どのPVにも共通の、絵の部品。 */
import { clamp, mix, rgba, type Rgb } from '../src/renderer/src/color'
import { ICE } from '../src/renderer/src/pc/heat'
import { easeInOut, easeOut, easeOutBack } from '../src/renderer/src/scene/geometry'
import { APP_NAME } from '../src/shared/app'
import { LANDING, LOGO_AT, NAME_AT, NAME_GAP } from './clock'

export const WIDTH = 1280
export const HEIGHT = 720
export const RATIO = 1.5
/** 模型と図は、小さい画面として描いて拡大する。スマホで見ても、名前が読めるようにするため。 */
export const SCENE = { width: 960, height: 540, ratio: 2 }
/** 言葉を置くために、左に空ける幅(SCENEの単位)。 */
export const TEXT_ROOM = 400

export const FONT = '"IBM Plex Sans JP",sans-serif'
export const INK = '#eefaf9'
export const DIM = '#9dbbc0'
export const CORAL: Rgb = [255, 140, 115]
export const YELLOW: Rgb = [255, 209, 102]
export const LEFT = 64

export type G = CanvasRenderingContext2D

/** PVの1本分。画面は、時刻だけで決まる。 */
export interface Movie {
  /** i番目のコマまで、中の値を進める。0から順に呼ぶ。 */
  step(i: number): void
  draw(t: number): void
}

/** textは、その言葉を描くための文字を、先に読み込んでおくもの。 */
export async function loadFonts(text: string): Promise<void> {
  const all = `${text}RigPanorama＋自作PC見渡すリゴラマPCと家を、見える化。Windowsアプリ`
  await Promise.all([400, 600, 700].map((w) => document.fonts.load(`${w} 40px ${FONT}`, all)))
  await document.fonts.ready
}

export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t
/** 始まりの時刻から、長さ分をかけて0から1になる。 */
export const ramp = (t: number, at: number, seconds: number): number => clamp((t - at) / seconds)
/** 決めた時刻の間を、なめらかにつなぐ。 */
export function along(t: number, keys: readonly (readonly [at: number, value: number])[]): number {
  let [from, value] = keys[0]!
  for (const [at, next] of keys.slice(1)) {
    if (t <= at) return lerp(value, next, easeInOut((t - from) / (at - from)))
    ;[from, value] = [at, next]
  }
  return value
}

export interface Caption {
  from: number
  to: number
  lines: readonly string[]
  /** この文字だけ、色を変える。 */
  mark?: { text: string; color: () => Rgb }
}

/** 1文字ずつ浮かび上がる、大きな言葉。goneは、消えていく進み具合(0〜1)。 */
export function drawLine(g: G, t: number, c: Caption, line: string, y: number, delay: number, gone: number): void {
  g.font = `700 53px ${FONT}`
  g.textAlign = 'left'
  const marked = c.mark ? line.indexOf(c.mark.text) : -1
  let x = LEFT - gone * 26
  ;[...line].forEach((char, i) => {
    const p = easeOut((t - c.from - delay - i * 0.028) / 0.5)
    const isMarked = marked >= 0 && i >= marked && i < marked + c.mark!.text.length
    if (p > 0) {
      g.globalAlpha = p * (1 - gone)
      g.fillStyle = isMarked ? rgba(mix(c.mark!.color(), [255, 255, 255], 0.12), 1) : INK
      g.fillText(char, x, y + (1 - p) * 26)
    }
    x += g.measureText(char).width
  })
  g.globalAlpha = 1
}

/** 言葉を読みやすくする、左の影。 */
export function drawShade(g: G): void {
  const shade = g.createLinearGradient(0, 0, 620, 0)
  shade.addColorStop(0, 'rgba(5,15,19,.72)')
  shade.addColorStop(0.7, 'rgba(5,15,19,.42)')
  shade.addColorStop(1, 'rgba(5,15,19,0)')
  g.fillStyle = shade
  g.fillRect(0, 0, 620, HEIGHT)
}

export const LOGO = { x: WIDTH / 2, y: 214, size: 214 }

/** 終わり。アイコンが開いて、名前が出る。 */
export function drawEnding(g: G, t: number, note = 'Windowsアプリ'): void {
  const since = t - LOGO_AT
  const glow = g.createRadialGradient(LOGO.x, LOGO.y + 60, 0, LOGO.x, LOGO.y + 60, 760)
  glow.addColorStop(0, '#12353f')
  glow.addColorStop(1, '#07151a')
  g.fillStyle = '#07151a'
  g.fillRect(0, 0, WIDTH, HEIGHT)
  g.globalAlpha = easeOut(since / 0.9)
  g.fillStyle = glow
  g.fillRect(0, 0, WIDTH, HEIGHT)
  g.globalAlpha = 1

  for (const [i, color] of [[255, 255, 255] as Rgb, ICE, CORAL].entries()) {
    const age = (since - i * 0.1) / 1.6
    if (age > 0 && age < 1) ring(g, LOGO.x, LOGO.y, 70 + easeOut(age) * 520, color, (1 - age) ** 2 * 0.7)
  }
  // 家の図の3つの階のように開いてから、元の間隔に収まる
  const spread = 1 + Math.sin(Math.min(1, since / 0.8) * Math.PI) * 0.55
  drawIcon(g, LOGO.x, LOGO.y, LOGO.size, spread, 1 - easeOut(since / 0.35))
  drawName(g, t)

  // 読みがなは、4つの音に合わせて1文字ずつ
  g.textAlign = 'center'
  ;[...'リゴラマ'].forEach((char, i) => {
    const p = ramp(t, NAME_AT + LANDING + i * NAME_GAP - 0.03, 0.22)
    if (p <= 0) return
    g.globalAlpha = Math.min(1, p * 3)
    g.fillStyle = rgba(ICE, 1)
    g.font = `600 ${30 * easeOutBack(p)}px ${FONT}`
    g.fillText(char, LOGO.x + (i - 1.5) * 50, 522)
  })

  const sub = easeOut((t - NAME_AT - LANDING - NAME_GAP * 4 - 0.1) / 0.6)
  g.globalAlpha = sub
  g.fillStyle = INK
  g.font = `600 36px ${FONT}`
  g.fillText('PCと家を、見える化。', LOGO.x, 602 + (1 - sub) * 14)
  g.fillStyle = DIM
  g.font = `400 22px ${FONT}`
  g.fillText(note, LOGO.x, 644 + (1 - sub) * 14)
  g.globalAlpha = 1
}

/** 「Rig ＋ Panorama」の「Pan」が抜けて、「Rigorama」になる。 */
function drawName(g: G, t: number): void {
  const [small, large] = [82, 128]
  const width = (text: string, size: number): number => {
    g.font = `700 ${size}px ${FONT}`
    return g.measureText(text).width
  }
  const [head, dropped, tail] = ['Rig', 'Pan', 'orama']
  const gap = 92
  const start = LOGO.x - (width(head, small) + gap + width(dropped + tail, small)) / 2
  const from = [start, start + width(head, small) + gap + width(dropped, small)] as const
  const left = LOGO.x - width(APP_NAME, large) / 2
  const to = [left, left + width(head, large)] as const
  const y = 450

  // 近づくほど速くなって、ぶつかった瞬間に少し膨らむ
  const p = ramp(t, NAME_AT, LANDING) ** 2.2
  const after = t - NAME_AT - LANDING
  const bump = after > 0 ? Math.exp(-after * 11) * 0.05 : 0
  const size = lerp(small, large, p)
  const enter = [0, 1].map((i) => easeOut((t - LOGO_AT - 0.1 - i * 0.22) / 0.45))
  const write = (text: string, x: number, at: number, alpha: number, color = INK): void => {
    if (alpha <= 0) return
    g.globalAlpha = alpha
    g.fillStyle = color
    g.font = `700 ${at}px ${FONT}`
    g.fillText(text, x, y)
  }
  g.save()
  g.textAlign = 'left'
  g.translate(LOGO.x, y - 40)
  g.scale(1 + bump, 1 + bump)
  g.translate(-LOGO.x, 40 - y)
  write(head, lerp(from[0], to[0], p) - (1 - enter[0]!) * 40, size, enter[0]!)
  write(tail, lerp(from[1], to[1], p) + (1 - enter[1]!) * 40, size, enter[1]!)

  const fading = 1 - ramp(t, NAME_AT, 0.08)
  const second = from[1] - width(dropped, small)
  write(dropped, second + (1 - enter[1]!) * 40, small, enter[1]! * fading)
  write('＋', second - gap / 2 - width('＋', 40) / 2, 40, enter[1]! * fading, DIM)
  g.textAlign = 'center'
  const label = (text: string, x: number, alpha: number): void => {
    g.globalAlpha = alpha * fading
    g.fillStyle = rgba(ICE, 1)
    g.font = `600 27px ${FONT}`
    g.fillText(text, x, y + 54)
  }
  label('自作PC', from[0] + width(head, small) / 2, enter[0]!)
  label('見渡す', second + width(dropped + tail, small) / 2, enter[1]!)
  g.restore()

  // ぶつかった瞬間の光
  if (after > 0 && after < 0.7) {
    const flash = g.createRadialGradient(to[1], y - 40, 0, to[1], y - 40, 60 + after * 500)
    flash.addColorStop(0, rgba(ICE, 0.42 * (1 - after / 0.7) ** 2))
    flash.addColorStop(1, rgba(ICE, 0))
    g.fillStyle = flash
    g.fillRect(0, 0, WIDTH, HEIGHT)
  }
}

/** 矢印。先が(x, y)に来る。 */
export function drawArrow(g: G, x: number, y: number, size: number, alpha: number): void {
  g.save()
  g.globalAlpha = clamp(alpha)
  g.translate(x, y)
  g.scale(size, size)
  g.beginPath()
  g.moveTo(0, 0)
  g.lineTo(0, 21)
  g.lineTo(5, 16.6)
  g.lineTo(8.6, 24.6)
  g.lineTo(12.4, 23)
  g.lineTo(8.9, 15.2)
  g.lineTo(15.4, 14.8)
  g.closePath()
  g.shadowColor = 'rgba(0,0,0,.6)'
  g.shadowBlur = 8
  g.fillStyle = '#ffffff'
  g.fill()
  g.shadowColor = 'transparent'
  g.strokeStyle = '#07151a'
  g.lineWidth = 1.4
  g.lineJoin = 'round'
  g.stroke()
  g.restore()
}

let grains: HTMLCanvasElement[] | undefined
/** 暗いところの色の段差が、Xの圧縮で目立たないようにする細かいざらつき。 */
export function drawGrain(g: G, frame: number): void {
  grains ??= Array.from({ length: 4 }, (_, i) => makeGrain(i + 1))
  const tile = grains[frame % grains.length]!
  g.save()
  g.setTransform(1, 0, 0, 1, 0, 0)
  for (let x = -((frame * 97) % 512); x < g.canvas.width; x += 512) {
    for (let y = -((frame * 61) % 512); y < g.canvas.height; y += 512) g.drawImage(tile, x, y)
  }
  g.restore()
}

/** アプリのアイコン。spreadは3枚の板の間隔、plateは台座の濃さ。 */
export function drawIcon(g: G, x: number, y: number, size: number, spread: number, plate: number): void {
  const k = size / 256
  const alpha = g.globalAlpha
  g.save()
  g.translate(x, y)
  g.scale(k, k)
  if (plate > 0) {
    g.globalAlpha = alpha * plate
    g.beginPath()
    g.roundRect(-128, -128, 256, 256, 56)
    const back = g.createRadialGradient(0, 0, 0, 0, 0, 150)
    back.addColorStop(0, '#12353f')
    back.addColorStop(1, '#040d11')
    g.fillStyle = back
    g.fill()
    g.globalAlpha = alpha
  }
  const sheet = (dy: number, color: Rgb): void => {
    g.beginPath()
    g.moveTo(-90, dy)
    g.lineTo(0, dy - 38)
    g.lineTo(90, dy)
    g.lineTo(0, dy + 38)
    g.closePath()
    g.fillStyle = rgba(mix([24, 40, 46], color, 0.14), 0.82)
    g.fill()
    g.strokeStyle = rgba(color, 1)
    g.lineWidth = 9
    g.lineJoin = 'round'
    g.stroke()
  }
  sheet(52 * spread, CORAL)
  sheet(0, ICE)
  const glow = g.createRadialGradient(0, 0, 0, 0, 0, 46)
  glow.addColorStop(0, 'rgba(255,120,100,.95)')
  glow.addColorStop(1, 'rgba(255,106,85,0)')
  sheet(-52 * spread, [255, 255, 255])
  g.fillStyle = glow
  g.fillRect(-46, -46, 92, 92)
  g.fillStyle = '#ffd9d2'
  g.beginPath()
  g.arc(0, 0, 13, 0, 7)
  g.fill()
  g.restore()
}

export function ring(g: G, x: number, y: number, radius: number, color: Rgb, alpha: number): void {
  g.strokeStyle = rgba(color, alpha)
  g.lineWidth = 2.5
  g.beginPath()
  g.arc(x, y, radius, 0, 7)
  g.stroke()
}

function makeGrain(seed: number): HTMLCanvasElement {
  const tile = document.createElement('canvas')
  tile.width = tile.height = 512
  const g = tile.getContext('2d')!
  const image = g.createImageData(512, 512)
  let state = seed * 7919
  for (let i = 0; i < image.data.length; i += 4) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    const v = state / 2 ** 32 - 0.5
    image.data[i] = image.data[i + 1] = image.data[i + 2] = v > 0 ? 255 : 0
    image.data[i + 3] = Math.abs(v) * 13
  }
  g.putImageData(image, 0, 0)
  return tile
}

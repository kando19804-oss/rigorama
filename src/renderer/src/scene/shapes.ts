import type { DeviceKind } from '../../../shared/network'
import { mix, rgba, type Rgb } from '../color'
import type { Vec3 } from './geometry'
import type { Painter } from './painter'

/** 機器が占める場所。x、zは中心、yは床の高さ。 */
export interface Volume {
  x: number
  y: number
  z: number
  width: number
  height: number
  depth: number
}

/** 直方体。leanは、上の面を後ろへずらす幅。 */
interface Block {
  x: number
  z: number
  width: number
  depth: number
  bottom: number
  top: number
  lean?: number
}

type Draw = (p: Painter, at: Volume, color: Rgb, time: number) => void

/** 箱の面に足す、背景になじませるための色。 */
const FACE_TINT: Rgb = [4, 16, 20]
const WHITE: Rgb = [255, 255, 255]
/** 紙の出る口の色。 */
const SLOT = 'rgba(5,17,21,.9)'

const shade = (c: Rgb, k: number): Rgb => [c[0] * k, c[1] * k, c[2] * k]
const lighten = (c: Rgb, k: number): Rgb => mix(c, WHITE, k)
const faceColor = (c: Rgb, k: number): string =>
  rgba([c[0] * k + FACE_TINT[0], c[1] * k + FACE_TINT[1], c[2] * k + FACE_TINT[2]], 1)

/** 四角形の角。奥の左から時計回り。 */
export const corners = (halfWidth: number, halfDepth: number): [number, number][] => [
  [-halfWidth, -halfDepth],
  [halfWidth, -halfDepth],
  [halfWidth, halfDepth],
  [-halfWidth, halfDepth]
]

/** 機器を、種類に合わせた形で描く。 */
export function drawShape(p: Painter, kind: DeviceKind, at: Volume, color: Rgb, time: number): void {
  const draw = SHAPES[kind] ?? drawCabinet
  draw(p, at, color, time)
}

const SHAPES: Partial<Record<DeviceKind, Draw>> = {
  laptop: drawLaptop,
  gameConsole: drawGameConsole,
  printer: drawPrinter
}

/** 見えている面だけを描く。正面の面が見えるときは、その上にdrawFrontで模様を描く。 */
function drawBlock(p: Painter, block: Block, color: Rgb, drawFront?: () => void): void {
  const { x, z, width, depth, bottom, top, lean = 0 } = block
  const outline = corners(width / 2, depth / 2)
  const low = outline.map(([dx, dz]) => p.camera.project([x + dx, bottom, z + dz]))
  const high = outline.map(([dx, dz]) => p.camera.project([x + dx, top, z + dz - lean]))
  const middle = p.camera.project([x, bottom, z])[2]
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4
    if ((low[i]![2] + low[j]![2]) / 2 <= middle) continue // 裏を向いた面
    const face = [low[i]!, low[j]!, high[j]!, high[i]!]
    p.polygon(face, faceColor(color, i % 2 ? 0.2 : 0.34), rgba(color, 0.55))
    if (i === 2) drawFront?.()
  }
  p.polygon(high, faceColor(color, 0.62), rgba(color, 0.95))
}

/** ほとんどの機器: 正面に、溝と点滅する表示灯のある箱。 */
function drawCabinet(p: Painter, at: Volume, color: Rgb, time: number): void {
  const { x, y, z, width, height, depth } = at
  const half = width / 2
  const front = z + depth / 2
  drawBlock(p, { x, z, width, depth, bottom: y, top: y + height }, color, () => {
    const rows = Math.max(1, Math.round(height / 0.3))
    for (let r = 0; r < rows; r++) {
      const rowY = y + (height * (r + 0.5)) / rows
      p.line([[x - half * 0.72, rowY, front], [x + half * 0.25, rowY, front]], rgba(color, 0.75), 1.5)
      if (Math.sin(time * 5 + r * 2.1 + x * 3) > -0.3) {
        p.glow(p.camera.project([x + half * 0.68, rowY, front]), color, 5, p.g.globalAlpha)
      }
    }
  })
}

/** ノートPC: 平たい本体と、少し後ろに傾いた画面。 */
function drawLaptop(p: Painter, { x, y, z, width, height, depth }: Volume, color: Rgb): void {
  const half = width / 2
  const deck = y + height * 0.12
  const hinge = z - depth / 2 + 0.03
  const lean = height * 0.3
  /** 画面の上の位置。uは左右(-1〜1)、vは高さ(0〜1)。 */
  const onScreen = (u: number, v: number): Vec3 => [
    x + u * half,
    deck + v * (y + height - deck),
    hinge + 0.03 - lean * v
  ]
  const drawScreen = (): void => {
    const lid = { x, z: hinge, width, depth: 0.06, bottom: deck, top: y + height, lean }
    drawBlock(p, lid, color, () => {
      const picture = [onScreen(-0.88, 0.1), onScreen(0.88, 0.1), onScreen(0.88, 0.92), onScreen(-0.88, 0.92)]
      p.polygon(picture.map((point) => p.camera.project(point)), rgba(lighten(color, 0.25), 0.5))
      for (const [v, end] of [[0.74, 0.1], [0.54, 0.55], [0.34, -0.2]] as const) {
        p.line([onScreen(-0.68, v), onScreen(end, v)], rgba(lighten(color, 0.7), 0.9), 1.5)
      }
    })
  }
  const drawBody = (): void => {
    drawBlock(p, { x, z, width, depth, bottom: y, top: deck }, color)
    for (const row of [-0.3, 0, 0.3]) {
      const rowZ = z + (depth / 2) * row
      p.line([[x - half * 0.75, deck, rowZ], [x + half * 0.75, deck, rowZ]], rgba(color, 0.8), 1)
    }
  }
  if (p.camera.facesFront) {
    drawScreen()
    drawBody()
  } else {
    drawBody()
    drawScreen()
  }
}

/** ゲーム機: 薄い縦置きの本体を、光る線が一周する。 */
function drawGameConsole(p: Painter, { x, y, z, width, height, depth }: Volume, color: Rgb): void {
  const top = y + height
  drawBlock(p, { x, z, width, depth, bottom: y, top }, color)
  const near = p.camera.facesFront ? depth / 2 : -depth / 2
  const band: Vec3[] = [[x, y + height * 0.08, z + near], [x, top, z + near], [x, top, z - near]]
  p.line(band, rgba(color, 0.4), 6)
  p.line(band, rgba(lighten(color, 0.75), 1), 2)
}

/** プリンター: 本体の上の後ろに給紙の紙が立ち、正面から印刷した紙が出ている。 */
function drawPrinter(p: Painter, { x, y, z, width, height, depth }: Volume, color: Rgb): void {
  const half = width / 2
  const front = z + depth / 2
  const top = y + height * 0.62
  const slot = y + height * 0.62 * 0.42
  const paper = lighten(color, 0.65)
  const project = (points: readonly Vec3[]) => points.map((point) => p.camera.project(point))

  const drawBody = (): void =>
    drawBlock(p, { x, z, width, depth, bottom: y, top }, color, () => {
      const [left, right] = [x - half * 0.72, x + half * 0.72]
      const hole: Vec3[] = [
        [left, slot - 0.035, front],
        [right, slot - 0.035, front],
        [right, slot + 0.035, front],
        [left, slot + 0.035, front]
      ]
      p.polygon(project(hole), SLOT)
      const lamp = p.camera.project([x + half * 0.8, y + height * 0.62 * 0.78, front])
      p.glow(lamp, color, 5, p.g.globalAlpha)
    })
  const drawPrinted = (): void => {
    const [left, right] = [x - half * 0.6, x + half * 0.6]
    const sheet: Vec3[] = [
      [left, slot, front],
      [right, slot, front],
      [right, slot - 0.052, front + 0.26],
      [left, slot - 0.052, front + 0.26]
    ]
    p.polygon(project(sheet), rgba(shade(paper, 0.8), 1), rgba(paper, 1))
    for (const [out, drop, end] of [[0.1, 0.02, 0.3], [0.18, 0.036, 0.05]] as const) {
      const [rowY, rowZ] = [slot - drop, front + out]
      const row: Vec3[] = [[x - half * 0.4, rowY, rowZ], [x + half * end, rowY, rowZ]]
      p.line(row, rgba(shade(color, 0.45), 0.9), 1.2)
    }
  }
  if (p.camera.facesFront) {
    drawBody()
    drawPrinted()
  } else {
    drawPrinted()
    drawBody()
  }
  const stack = { x, z: z - depth / 4, width: width * 0.62, depth: 0.04, bottom: top, top: y + height }
  drawBlock(p, { ...stack, lean: height * 0.16 }, paper)
}

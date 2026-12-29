import { mix, rgba, type Rgb } from '../color'
import { ALARM } from './brush'
import type { Dweller } from './creature'
import type { Spot } from './album'
import type { TankNames } from './names'
import type { Worry } from './worry'

const FONT = '"IBM Plex Sans JP", system-ui, sans-serif'
const WHITE: Rgb = [255, 255, 255]
/** 名札と生き物の間と、名札どうしの間。 */
const GAP = 16
const APART = 8
/** 左右の端から空ける幅。 */
const EDGE = 10
/** 名前がこれより長ければ、後ろを省く。 */
const MAX_NAME = 340

export interface Box {
  x: number
  y: number
  width: number
  height: number
}

/** 名札を置ける範囲。xは真ん中、yは上の端。 */
export interface Room {
  left: number
  right: number
  top: number
  bottom: number
}

/** 名札の場所。生き物の上か下に置き、ほかの名札と重なるなら、上下にずらす。belowなら、先に下を試す。 */
export function placeTag(
  { x, y }: { x: number; y: number },
  reach: number,
  { width, height }: { width: number; height: number },
  room: Room,
  others: readonly Box[],
  below: boolean
): Box {
  const middle = Math.max(room.left + width / 2 + EDGE, Math.min(room.right - width / 2 - EDGE, x))
  const over = y - reach - GAP - height
  const under = y + reach + GAP
  // どちらも空いていなければ、ほかの名札のすぐ上か下を、近い順に試す
  const beside = others
    .flatMap((box) => [box.y - APART - height, box.y + box.height + APART])
    .filter((top) => top <= over || top >= under)
    .sort((a, b) => Math.abs(a + height / 2 - y) - Math.abs(b + height / 2 - y))
  const tries = [...(below ? [under, over] : [over, under]), ...beside]
  const isFree = (top: number): boolean =>
    top > room.top &&
    top + height < room.bottom &&
    !others.some(
      (box) =>
        Math.abs(box.x - middle) < (box.width + width) / 2 + APART &&
        top < box.y + box.height + APART &&
        box.y < top + height + APART
    )
  return { x: middle, y: tries.find(isFree) ?? (over > room.top ? over : under), width, height }
}

const font = (size: number, weight: number): string => `${weight} ${size}px ${FONT}`
const REASON_FONT = font(13, 400)

interface Tag {
  box: Box
  name: string
  nameFont: string
  color: Rgb
  bright: boolean
  worry: Worry | null
  /** 生き物から引く線の、始まりと終わりの高さ。 */
  spot: Spot
  from: number
  to: number
}

/** 生き物に付ける名札。1コマごとに、putで場所を決めてから、drawでまとめて描く。 */
export class Tags {
  private tags: Tag[] = []
  /** 下に置いたもの。上と下を、行ったり来たりさせない。 */
  private readonly below = new WeakSet<Dweller>()

  constructor(
    private readonly g: CanvasRenderingContext2D,
    private readonly names: TankNames
  ) {}

  /** brightなら、はっきり見せる。要注意のものは、理由も書いて、オレンジの枠を付ける。先に置いたものほど、場所を優先する。 */
  put(dweller: Dweller, spot: Spot, bright: boolean, worry: Worry | null, room: Room): void {
    const { app } = dweller
    const nameFont = font(bright || worry ? 15 : 14, 600)
    const name = this.cut(this.names.app(app), nameFont, Math.min(MAX_NAME, room.right - room.left - EDGE * 2 - 26))
    const width = worry
      ? Math.max(this.widthOf(name, nameFont), this.widthOf(worry.reason, REASON_FONT)) + 26
      : this.widthOf(name, nameFont) + 8
    const plump = dweller.type === 'fish' ? dweller.puff * 0.4 : 0
    const reach = spot.size * (dweller.type === 'shrimp' ? 0.5 : app.look.girth + plump) + (worry ? 6 : 0)
    const size = { width, height: worry ? 50 : 22 }
    const others = this.tags.map((tag) => tag.box)
    const box = placeTag(spot, reach, size, room, others, this.below.has(dweller))
    const isBelow = box.y > spot.y
    if (isBelow) this.below.add(dweller)
    else this.below.delete(dweller)
    const from = spot.y + (isBelow ? reach + 6 : -reach - 6)
    const to = isBelow ? box.y : box.y + box.height
    this.tags.push({ box, name, nameFont, color: app.look.color, bright, worry, spot, from, to })
  }

  /** 線がほかの名札の上を通らないように、線を先に引く。 */
  draw(): void {
    const { g, tags } = this
    this.tags = []
    g.textAlign = 'center'
    g.lineJoin = 'round'
    for (const { box, color, worry, spot, from, to } of tags) {
      g.strokeStyle = worry ? rgba(ALARM, 0.95) : rgba(color, 0.7)
      g.lineWidth = worry ? 1.5 : 1
      g.beginPath()
      g.moveTo(spot.x, from)
      g.lineTo(box.x, to)
      g.stroke()
    }
    for (const tag of tags) this.write(tag)
  }

  private write({ box, name, nameFont, color, bright, worry }: Tag): void {
    const { g } = this
    if (worry) {
      g.beginPath()
      g.roundRect(box.x - box.width / 2, box.y, box.width, box.height, 6)
      g.fillStyle = 'rgba(20,14,17,.9)'
      g.fill()
      g.strokeStyle = rgba(ALARM, 0.95)
      g.lineWidth = 1.5
      g.stroke()
      g.font = nameFont
      g.fillStyle = '#fff'
      g.fillText(name, box.x, box.y + 21)
      g.font = REASON_FONT
      g.fillStyle = '#ffb0a2'
      g.fillText(worry.reason, box.x, box.y + 40)
      return
    }
    g.font = nameFont
    g.lineWidth = 5
    g.strokeStyle = 'rgba(5,17,21,.85)'
    g.strokeText(name, box.x, box.y + 16)
    g.fillStyle = bright ? '#fff' : rgba(mix(color, WHITE, 0.55), 1)
    g.fillText(name, box.x, box.y + 16)
  }

  private cut(text: string, style: string, width: number): string {
    if (this.widthOf(text, style) <= width) return text
    const letters = [...text]
    while (letters.length > 1 && this.widthOf(`${letters.join('')}…`, style) > width) letters.pop()
    return `${letters.join('')}…`
  }

  private widthOf(text: string, style: string): number {
    this.g.font = style
    return this.g.measureText(text).width
  }
}

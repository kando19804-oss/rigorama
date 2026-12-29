import { rgba, type Rgb } from '../color'

const SIZE = 64

/** にじんだ光の画像。毎回グラデーションを作ると重いので、色ごとに使い回す。 */
export class GlowSprites {
  private readonly sprites = new Map<string, HTMLCanvasElement>()

  /** limitは、ためておく枚数。1度に使う色の数より多くする。 */
  constructor(private readonly limit = 200) {}

  get(color: Rgb): HTMLCanvasElement {
    const key = color.map(Math.trunc).join()
    const cached = this.sprites.get(key)
    if (cached) return cached
    const sprite = document.createElement('canvas')
    sprite.width = sprite.height = SIZE
    const g = sprite.getContext('2d')!
    const gradient = g.createRadialGradient(32, 32, 0, 32, 32, 32)
    gradient.addColorStop(0, 'rgba(255,255,255,1)')
    gradient.addColorStop(0.15, rgba(color, 0.9))
    gradient.addColorStop(0.45, rgba(color, 0.22))
    gradient.addColorStop(1, rgba(color, 0))
    g.fillStyle = gradient
    g.fillRect(0, 0, SIZE, SIZE)
    // 自分のPCの色は少しずつ変わり続けるので、ためすぎないようにする
    if (this.sprites.size >= this.limit) this.sprites.clear()
    this.sprites.set(key, sprite)
    return sprite
  }
}

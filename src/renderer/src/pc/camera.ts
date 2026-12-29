import { clamp } from '../color'

type Point = [x: number, y: number]

/** 模型のために空ける余白(ピクセル)。 */
export interface PcMargins {
  top: number
  bottom: number
  /** 右の欄の分。模型が重なるときだけ、左に寄せる。 */
  right: number
}

/** 模型と、その周りの風が収まる幅(拡大率1に対して)。 */
const FULL_WIDTH = 5.5

const DEFAULT_PITCH = 0.3
const MAX_YAW = 1.1

/** 左右の揺れの幅(ラジアン)と、速さ(ラジアン/秒)。 */
const SWAY = 0.28
const SWAY_SPEED = 0.28
/** 本人が向きを決めてから、また揺れ始めるまでの時間(秒)。 */
const SWAY_WAIT = 3
/** 揺れ始めてから、ふつうの速さになるまでの時間(秒)。 */
const SWAY_EASE = 2

/** PCの模型を見る位置。左右にゆっくり揺れる。触った後は、選んだ向きを中心に揺れる。 */
export class PcCamera {
  width = 0
  height = 0
  scale = 1
  centerX = 0
  centerY = 0
  sinYaw = 0
  /** 左のメニューの分として空けている幅。 */
  left = 0
  private margins: PcMargins = { top: 0, bottom: 0, right: 0 }
  private baseScale = 1
  private shownYaw = 0.55
  /** 本人が動かした向き。まだならnull。 */
  private chosenYaw: number | null = null
  /** 向きを決めてからの時間(秒)。 */
  private idle = 0
  private time = 0
  private pitch = DEFAULT_PITCH
  private zoom = 1
  private cosYaw = 1
  private sinPitch = 0
  private cosPitch = 1

  get yaw(): number {
    const { chosenYaw } = this
    if (chosenYaw === null) return this.shownYaw
    const swaying = this.idle - SWAY_WAIT
    if (swaying <= 0) return chosenYaw
    // 端まで動かしてあっても、行き過ぎないように中心を内側に寄せ、今の向きから続ける
    const center = clamp(chosenYaw, SWAY - MAX_YAW, MAX_YAW - SWAY)
    const start = Math.asin(clamp((chosenYaw - center) / SWAY, -1, 1))
    const moved = swaying < SWAY_EASE ? swaying ** 2 / (2 * SWAY_EASE) : swaying - SWAY_EASE / 2
    return center + Math.sin(start + moved * SWAY_SPEED) * SWAY
  }

  set yaw(value: number) {
    this.chosenYaw = clamp(value, -MAX_YAW, MAX_YAW)
    this.idle = 0
  }

  /** 触っている間は、今の向きで止めておく。 */
  hold(): void {
    if (this.chosenYaw !== null) this.yaw = this.yaw
  }

  /** 待たずに揺れ始める。 */
  swayNow(): void {
    this.idle = Math.max(this.idle, SWAY_WAIT)
  }

  resize(width: number, height: number, margins: PcMargins): void {
    this.width = width
    this.height = height
    this.margins = margins
    this.fit()
  }

  /** メニューに重ならないように、左を空ける。 */
  setLeft(left: number): void {
    if (left === this.left) return
    this.left = left
    this.fit()
  }

  private fit(): void {
    const { width, height, left } = this
    const { top, bottom, right } = this.margins
    const available = height - top - bottom
    const end = width - right
    this.baseScale = Math.min((end - left) / FULL_WIDTH, available / 6.1)
    this.centerX = Math.min((left + width) / 2, end - (this.baseScale * FULL_WIDTH) / 2)
    this.centerY = top + available / 2
  }

  /** showは画面の見え具合(0〜1)。入るときに、奥から大きくなってくる。 */
  update(time: number, show: number, still: boolean): void {
    // 見本に切り替えたときなどは、時刻が飛ぶ
    const passed = time - this.time
    this.time = time
    if (passed > 0 && passed < 1) this.idle += passed
    this.shownYaw = still ? 0.55 : 0.5 + Math.sin(time * SWAY_SPEED) * SWAY
    const yaw = this.yaw
    this.sinYaw = Math.sin(yaw)
    this.cosYaw = Math.cos(yaw)
    this.sinPitch = Math.sin(this.pitch)
    this.cosPitch = Math.cos(this.pitch)
    this.scale = this.baseScale * this.zoom * (0.4 + 0.6 * show)
  }

  project(x: number, y: number, z: number): Point {
    const rx = x * this.cosYaw - z * this.sinYaw
    const rz = x * this.sinYaw + z * this.cosYaw
    return [
      this.centerX + rx * this.scale,
      this.centerY + (rz * this.sinPitch - y * this.cosPitch) * this.scale
    ]
  }

  zoomBy(factor: number): void {
    this.zoom = clamp(this.zoom * factor, 0.6, 3)
  }

  tiltBy(delta: number): void {
    this.pitch = clamp(this.pitch + delta, 0.06, 1)
  }

  /** 今の瞬間の写し。画面が揺れ続けても変わらない。 */
  snapshot(): PcCamera {
    const copy = new PcCamera()
    copy.copyAngle(this)
    return copy
  }

  /** 別の大きさの画面に、同じ角度と拡大率で描くための写し。 */
  copyAngle(from: PcCamera): void {
    this.chosenYaw = from.chosenYaw
    this.idle = from.idle
    this.pitch = from.pitch
    this.zoom = from.zoom
  }
}

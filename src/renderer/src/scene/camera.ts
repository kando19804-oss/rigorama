import type { Vec3 } from './geometry'

/** 画面上のx、yと、奥行き(大きいほど手前)。 */
export type Projected = [x: number, y: number, depth: number]

const MIN_ZOOM = 0.6
const MAX_ZOOM = 3
const MIN_PITCH = 0.25
const MAX_PITCH = 1.2
const DEFAULT_PITCH = 0.52

/** この幅より狭い画面では、文字と余白を小さくする。 */
export const NARROW_WIDTH = 620

/** 見出しや操作部のために空ける、上下の余白(ピクセル)。 */
export interface Margins {
  top: number
  bottom: number
  /** 名前を出してよい範囲。図よりも少し広い。 */
  labelTop: number
  labelBottom: number
}

/** 図の大きさ。床の長さを1とする。 */
export interface Extent {
  width: number
  height: number
  /** 床の中心を、空いている範囲の真ん中から下げる長さ。 */
  drop: number
}

/** 3つの階が収まる大きさ。 */
const HOME_EXTENT: Extent = { width: 11.2, height: 10.6, drop: 0.5 }

const WIDE_MARGINS: Margins = { top: 84, bottom: 114, labelTop: 76, labelBottom: 102 }
const NARROW_MARGINS: Margins = { top: 100, bottom: 130, labelTop: 76, labelBottom: 118 }

export class Camera {
  width = 0
  height = 0
  margins = WIDE_MARGINS
  yaw = 0.62
  pitch = DEFAULT_PITCH
  zoom = 1
  /** 階層の間隔。画面の縦横比に合わせて変わる。 */
  gap = 3
  /** 床の長さ1あたりのピクセル数。拡大や演出を含まない。 */
  baseScale = 30
  /** 床の長さ1あたりのピクセル数。拡大や演出を含む。 */
  scale = 1
  /** 床に描いた円が、画面上でつぶれる割合。 */
  tilt = 0
  /** 左のメニューの分として空けている幅。 */
  left = 0
  /** 下に並ぶボタンの分として、余白に足している高さ。 */
  foot = 0
  /** 右の欄の分として空けている幅。 */
  right = 0
  /** 演出で寄る倍率。本人が選んだ拡大率とは分ける。 */
  closeUp = 1

  private extent = HOME_EXTENT
  private centerX = 0
  private centerY = 0
  /** 寄っていないときの、図の中心。 */
  private homeX = 0
  private homeY = 0
  private sinYaw = 0
  private cosYaw = 1
  private cosPitch = 1

  /** 機器の正面が、こちらを向いているか。 */
  get facesFront(): boolean {
    return this.cosYaw > 0
  }

  get narrow(): boolean {
    return this.width < NARROW_WIDTH
  }

  /** 見出しと操作部を除いた範囲に、図全体が収まるようにする。 */
  resize(width: number, height: number, margins?: Margins): void {
    this.width = width
    this.height = height
    this.margins = margins ?? (this.narrow ? NARROW_MARGINS : WIDE_MARGINS)
    this.fit()
  }

  /** メニューや欄に重ならないように、左、下、右を空ける。 */
  setInsets(left: number, foot: number, right = 0): void {
    if (left === this.left && foot === this.foot && right === this.right) return
    this.left = left
    this.foot = foot
    this.right = right
    this.fit()
  }

  setExtent(extent: Extent): void {
    this.extent = extent
    this.fit()
  }

  private fit(): void {
    const { top, bottom } = this.margins
    const available = this.height - top - bottom - this.foot
    const free = this.width - this.left - this.right
    const { extent } = this
    this.baseScale = Math.min(free / extent.width, available / extent.height)
    this.gap = Math.max(
      2.9,
      Math.min(5, (available / this.baseScale - 6.2) / 2 / Math.cos(DEFAULT_PITCH))
    )
    this.homeX = this.left + free / 2
    this.homeY = top + available / 2 + this.baseScale * extent.drop
  }

  /**
   * introは組み上がる演出の進み具合(0〜1)。始めは近くから回り込む。
   * diveは、focusの場所へ寄っていく進み具合(0〜1)。
   */
  update(intro: number, dive = 0, focus: Vec3 = [0, 0, 0]): void {
    const yaw = this.yaw - (1 - intro) * 1.5
    this.sinYaw = Math.sin(yaw)
    this.cosYaw = Math.cos(yaw)
    this.tilt = Math.sin(this.pitch)
    this.cosPitch = Math.cos(this.pitch)
    this.scale = this.baseScale * this.zoom * this.closeUp * (1 + (1 - intro) * 0.35)
    this.centerX = this.homeX
    this.centerY = this.homeY
    if (!dive) return
    this.scale *= Math.pow(9, dive)
    const [x, y] = this.project(focus)
    const pull = 1 - Math.pow(1 - dive, 3)
    this.centerX += (this.homeX - x) * pull
    this.centerY += (this.height * 0.45 - y) * pull
  }

  project([x, y, z]: Vec3): Projected {
    const rx = x * this.cosYaw - z * this.sinYaw
    const rz = x * this.sinYaw + z * this.cosYaw
    return [
      this.centerX + rx * this.scale,
      this.centerY + (rz * this.tilt - y * this.cosPitch) * this.scale,
      rz
    ]
  }

  /** projectの逆。画面上の点の下にある、高さyの床の上の位置。 */
  unproject(screenX: number, screenY: number, y: number): { x: number; z: number } {
    const rx = (screenX - this.centerX) / this.scale
    const rz = ((screenY - this.centerY) / this.scale + y * this.cosPitch) / this.tilt
    return { x: rx * this.cosYaw + rz * this.sinYaw, z: rz * this.cosYaw - rx * this.sinYaw }
  }

  zoomBy(factor: number): void {
    this.zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, this.zoom * factor))
  }

  tiltBy(delta: number): void {
    this.pitch = Math.max(MIN_PITCH, Math.min(MAX_PITCH, this.pitch + delta))
  }

  /** 回転の向きは残し、拡大と傾きだけを初めに戻す。 */
  reset(): void {
    this.zoom = 1
    this.pitch = DEFAULT_PITCH
  }
}

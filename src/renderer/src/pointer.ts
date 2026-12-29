/** 動かせるカメラ。 */
export interface Steerable {
  yaw: number
  zoomBy(factor: number): void
  tiltBy(delta: number): void
}

/** これ以上動いたら、タップではなくドラッグと見なす(ピクセル)。 */
const TAP_LIMIT = 6
/** 動かした後、これより長く止めてから離したら、勢いを残さない(ミリ秒)。 */
const HOLD_TIME = 100

/** 機器をつかんでいる間の処理。 */
export interface Grab {
  move(x: number, y: number): void
  drop(): void
  cancel(): void
}

/**
 * ドラッグで回転と傾き、ホイールとピンチで拡大、動かさずに離したらタップ。
 * onGrabがnull以外を返したときは、回転の代わりに、つかんだものを動かす。
 */
export class PointerControl {
  private readonly pointers = new Map<number, [x: number, y: number]>()
  private dragFrom: [x: number, y: number] | null = null
  private moved = 0
  private pinchLength = 0
  /** 指を離した後も回り続ける勢い。 */
  private spin = 0
  private movedAt = 0
  private grab: Grab | null = null
  /** 触っていない間の自動回転を止めるか。 */
  paused = false

  constructor(
    canvas: HTMLCanvasElement,
    private readonly camera: Steerable,
    private readonly onTap: (x: number, y: number) => void,
    onGrab: (x: number, y: number) => Grab | null = () => null
  ) {
    canvas.addEventListener('pointerdown', (e) => {
      canvas.setPointerCapture(e.pointerId)
      this.pointers.set(e.pointerId, [e.clientX, e.clientY])
      this.dragFrom = [e.clientX, e.clientY]
      this.moved = 0
      this.spin = 0
      this.pinchLength = 0
      this.grab?.cancel() // 2本目の指が触れたら、拡大に切り替える
      this.grab = this.pointers.size === 1 ? onGrab(e.clientX, e.clientY) : null
    })
    canvas.addEventListener('pointermove', (e) => this.move(e))
    canvas.addEventListener('pointerup', (e) => this.release(e))
    canvas.addEventListener('pointercancel', (e) => this.release(e))
    canvas.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault()
        camera.zoomBy(Math.exp(-e.deltaY * 0.001))
      },
      { passive: false }
    )
  }

  /** 押したまま動かしているところか。 */
  get dragging(): boolean {
    return this.dragFrom !== null && this.moved > TAP_LIMIT
  }

  /** 触っていない間の自動回転。secondsは前のコマからの経過時間。 */
  autoRotate(seconds: number): void {
    if (this.paused) this.spin = 0 // 再開したときに、急に回り出さないようにする
    if (this.dragFrom || this.paused) return
    this.camera.yaw += seconds * 0.11 + this.spin
    this.spin *= 0.94
  }

  private move(e: PointerEvent): void {
    if (!this.pointers.has(e.pointerId) || !this.dragFrom) return
    this.pointers.set(e.pointerId, [e.clientX, e.clientY])

    const [first, second] = [...this.pointers.values()]
    if (first && second) {
      const length = Math.hypot(first[0] - second[0], first[1] - second[1])
      if (this.pinchLength) this.camera.zoomBy(length / this.pinchLength)
      this.pinchLength = length
      this.moved = Infinity
      return
    }

    const dx = e.clientX - this.dragFrom[0]
    const dy = e.clientY - this.dragFrom[1]
    this.moved += Math.abs(dx) + Math.abs(dy)
    if (this.moved > TAP_LIMIT && this.grab) this.grab.move(e.clientX, e.clientY)
    else if (this.moved > TAP_LIMIT) {
      this.spin = -dx * 0.006
      this.movedAt = e.timeStamp
      this.camera.yaw += this.spin
      this.camera.tiltBy(dy * 0.005)
    }
    this.dragFrom = [e.clientX, e.clientY]
  }

  private release(e: PointerEvent): void {
    if (!this.pointers.delete(e.pointerId)) return // 図の外で押し始めたもの
    this.pinchLength = 0
    const [remaining] = [...this.pointers.values()]
    if (remaining) {
      this.dragFrom = remaining
      return
    }
    this.dragFrom = null
    if (e.timeStamp - this.movedAt > HOLD_TIME) this.spin = 0
    const grab = this.grab
    this.grab = null
    const finished = e.type === 'pointerup'
    if (finished && this.moved <= TAP_LIMIT) this.onTap(e.clientX, e.clientY)
    else if (finished) grab?.drop()
    else grab?.cancel()
  }
}

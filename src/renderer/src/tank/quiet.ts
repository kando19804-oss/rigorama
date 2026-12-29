/** 触らずにこの時間がたつと、文字と操作部を消す(秒)。 */
const WAIT = 8
/** 一覧にマウスを乗せている間は、読んでいるかもしれないので、長く待つ。 */
const READING_WAIT = 30

/** しばらく触らない間、魚だけを見せるための時計。 */
export class QuietTimer {
  quiet = false
  private idle = 0

  /** 触った。消していたら、trueを返す。 */
  wake(): boolean {
    const was = this.quiet
    this.idle = 0
    this.quiet = false
    return was
  }

  /** 消し始める瞬間だけ、trueを返す。消さずにおく間は、代わりにwakeを呼ぶ。 */
  step(seconds: number, reading: boolean): boolean {
    if (this.quiet) return false
    this.idle += seconds
    this.quiet = this.idle > (reading ? READING_WAIT : WAIT)
    return this.quiet
  }
}

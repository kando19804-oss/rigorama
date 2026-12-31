/** この間に、この回数だめなら、あきらめる(ミリ秒)。 */
const SPAN = 60_000
const LIMIT = 3
/** 次に試すまでの時間(ミリ秒)。エクスプローラーが動き出すまで、時間がかかることがある。 */
const WAITS = [3000, 20_000] as const

/** デスクトップに入れ直すか、あきらめるかを決める。 */
export class Attempts {
  private failures: number[] = []

  /** だめだったことを記録し、次に試すまでの時間を返す。もう試さないならnull。 */
  fail(now: number): number | null {
    this.failures = [...this.failures.filter((at) => now - at < SPAN), now]
    if (this.failures.length >= LIMIT) return null
    return WAITS[this.failures.length - 1]!
  }

  forget(): void {
    this.failures = []
  }
}

/** 平均を取る長さと、平均を信じるのに要る数。値は1秒に1回届く。 */
const SPAN = 60
export const FEWEST = 10

/** 1分間の平均。始めてから1分たつまでは、その時までの平均にする。 */
export class MinuteAverage {
  private values: number[] = []

  /** 取り直す。値の間が空いたときに使う。 */
  forget(): void {
    this.values = []
  }

  /** まだ測れなければ、nullを渡す。 */
  add(value: number | null): void {
    if (value !== null) this.values.push(value)
    if (this.values.length > SPAN) this.values.shift()
  }

  /** まだ数が足りなければnull。 */
  get value(): number | null {
    const { length } = this.values
    return length < FEWEST ? null : this.values.reduce((sum, value) => sum + value, 0) / length
  }
}

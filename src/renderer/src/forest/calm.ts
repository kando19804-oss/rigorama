/** 平均を取る長さと、平均を信じるのに要る数。値は1秒に1回届く。 */
const SPAN = 60
const FEWEST = 10
/** PC全体のCPU(%)の平均が、これを下回ったら鹿が出てきて、これを超えたら帰る。間では、どちらにも変えない。 */
export const CALM = 10
export const BUSY = 20

/** PCが静かかを、1分間の平均で決める。開いてから1分たつまでは、その時までの平均で見る。 */
export class CalmWatch {
  isCalm = false
  private loads: number[] = []
  /** 要注意がなくなってからの回数。 */
  private peace = FEWEST

  /** 平均を取り直す。値の間が空いたときに使う。 */
  forget(): void {
    this.loads = []
  }

  /** loadは、PC全体のCPU(%)。まだ測れなければnull。worriedは、要注意のものがあるか。 */
  update(load: number | null, worried: boolean): void {
    if (load !== null) this.loads.push(load)
    if (this.loads.length > SPAN) this.loads.shift()
    this.peace = worried ? 0 : this.peace + 1
    if (worried) this.isCalm = false
    if (worried || this.peace < FEWEST || this.loads.length < FEWEST) return
    const average = this.loads.reduce((sum, value) => sum + value, 0) / this.loads.length
    if (average < CALM) this.isCalm = true
    else if (average > BUSY) this.isCalm = false
  }
}

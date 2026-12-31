import { FEWEST, MinuteAverage } from '../tank/minute'

/** PC全体のCPU(%)の平均が、これを下回ったら鹿が出てきて、これを超えたら帰る。間では、どちらにも変えない。 */
export const CALM = 10
export const BUSY = 20

/** PCが静かかを、1分間の平均で決める。 */
export class CalmWatch {
  isCalm = false
  private readonly load = new MinuteAverage()
  /** 要注意がなくなってからの回数。 */
  private peace = FEWEST

  /** 平均を取り直す。値の間が空いたときに使う。 */
  forget(): void {
    this.load.forget()
  }

  /** loadは、PC全体のCPU(%)。まだ測れなければnull。worriedは、要注意のものがあるか。 */
  update(load: number | null, worried: boolean): void {
    this.load.add(load)
    this.peace = worried ? 0 : this.peace + 1
    if (worried) this.isCalm = false
    const { value } = this.load
    if (this.peace < FEWEST || value === null) return
    if (value < CALM) this.isCalm = true
    else if (value > BUSY) this.isCalm = false
  }
}

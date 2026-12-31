import { MinuteAverage } from '../tank/minute'

/** GPUの使用率(%)の平均が、これを超えたらオーロラが出て、これを下回ったら消える。間では、どちらにも変えない。 */
export const ROAR = 40
export const REST = 25

/** GPUががんばっているかを、1分間の平均で決める。 */
export class AuroraWatch {
  isOut = false
  private readonly load = new MinuteAverage()

  /** 平均を取り直す。値の間が空いたときに使う。 */
  forget(): void {
    this.load.forget()
  }

  /** gpuは、このアプリの分を除いた使用率。まだ測れないか、読めなければnull。 */
  update(gpu: number | null): void {
    this.load.add(gpu)
    const { value } = this.load
    if (value === null) return
    if (value > ROAR) this.isOut = true
    else if (value < REST) this.isOut = false
  }
}

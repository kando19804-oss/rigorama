/** 家全体の図と、PCの中との切り替え。1.7秒かけて寄るか引き、PCに近い側でPCの画面を重ねる。 */

const SECONDS = 1.7
const smooth = (x: number): number => x * x * (3 - 2 * x)

export type Place = 'home' | 'pc'

/** 始まりは、PCの中。 */
export class Transition {
  /** 向かっている、またはすでに居る場所。 */
  target: Place = 'pc'
  /** 家の図での寄り具合(0〜1)。 */
  dive = 1
  /** PCの画面の見え具合(0〜1)。 */
  show = 1
  /** 動き始めてから、着いたと知らせるまでの間。動く前に引き返しても、必ず着いたと知らせる。 */
  moving = false
  private progress = 1

  constructor(
    private readonly onStart: (to: Place) => void,
    private readonly onArrive: (at: Place) => void
  ) {}

  go(to: Place): void {
    if (this.target === to) return
    this.target = to
    this.moving = true
    this.onStart(to)
  }

  /** stillなら、途中の動きを見せずにすぐ切り替える。 */
  step(seconds: number, still: boolean): void {
    if (!this.moving) return
    const change = still ? 1 : seconds / SECONDS
    this.progress =
      this.goal === 1 ? Math.min(1, this.progress + change) : Math.max(0, this.progress - change)
    this.dive = smooth(this.progress)
    this.show = smooth(Math.max(0, Math.min(1, (this.progress - 0.55) / 0.45)))
    if (this.progress !== this.goal) return
    this.moving = false
    this.onArrive(this.target)
  }

  private get goal(): number {
    return this.target === 'pc' ? 1 : 0
  }
}

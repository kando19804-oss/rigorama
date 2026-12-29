/** 出たばかりと見なす時間(秒)。ほかの画面から戻ったときに、途中の輪では鳴らさない。 */
const JUST_NOW = 0.25

/** 光の輪が広がり始めた瞬間を見つける。 */
export class RingWatch {
  private last = -Infinity

  /** 図を差し替えて、時刻が始めに戻ったとき。 */
  reset(): void {
    this.last = -Infinity
  }

  /** startedは、いちばん新しい輪が出た時刻。まだならnull。新しい輪が出た瞬間だけ、trueを返す。 */
  saw(started: number | null, time: number): boolean {
    if (started === null || started <= this.last) return false
    this.last = started
    return time - started < JUST_NOW
  }
}

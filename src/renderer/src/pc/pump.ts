import type { FanPort, PumpChoice } from '../../../shared/pc'

/** 値は1秒ごとに届くが、補助プログラムが端子を読むのは約3秒ごと。2回分続くまで待つ。 */
const PATIENCE = 6

/** ポンプの回転数。1回だけの読み間違いで驚かせないように、続いたときだけ止まったと見なす。 */
export class PumpWatch {
  private shown: number | null = null
  private latest: number | null = null
  /** 同じ値が続けて届いた回数。 */
  private repeats = 0
  /** 回っている値が、続けて届いていない回数。 */
  private silence = 0

  /** 新しく届いた値を渡し、画面に出す回転数を受け取る。読めなければnull、止まっていれば0。 */
  next(rpm: number | null): number | null {
    // 0rpmと読めない値は、別々に数える
    this.repeats = rpm === this.latest ? this.repeats + 1 : 1
    this.latest = rpm
    this.silence = rpm ? 0 : this.silence + 1
    if (rpm || this.repeats >= PATIENCE) this.shown = rpm
    // どちらとも決まらないまま続いても、前の回転数で、回っているように見せ続けない
    else if (this.shown && this.silence >= PATIENCE) this.shown = null
    return this.shown
  }

  reset(): void {
    this.shown = this.latest = null
    this.repeats = this.silence = 0
  }
}

export interface PumpOption {
  /** 端子のid。「選ばない」は空文字。 */
  value: string
  text: string
}

/** 「自分のPCに合わせる」の、ポンプの選択肢。portsは今の端子で、測っていなければnull。 */
export function pumpOptions(ports: readonly FanPort[] | null, chosen: PumpChoice | null): PumpOption[] {
  if (!ports) {
    return [chosen ? { value: chosen.id, text: chosen.name } : { value: '', text: '温度を測ると選べます' }]
  }
  const listed = ports
    .filter((p) => p.rpm > 0 || p.id === chosen?.id)
    .sort((a, b) => b.rpm - a.rpm)
    .map((p) => ({ value: p.id, text: `${p.rpm > 0 ? speedText(p.rpm) : '停止'}(${p.name})` }))
  if (chosen && !listed.some((o) => o.value === chosen.id)) {
    listed.push({ value: chosen.id, text: `${chosen.name}(今は読めません)` })
  }
  return [{ value: '', text: '選ばない' }, ...listed]
}

/** 細かく変わり続けて読みにくいので、10rpm単位にする。 */
export const roundSpeed = (rpm: number): number => Math.round(rpm / 10) * 10
export const speedText = (rpm: number): string => `${roundSpeed(rpm)}rpm`

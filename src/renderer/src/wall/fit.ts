import type { Insets } from '../../../shared/wallpaper'
import type { PcMargins } from '../pc/camera'

/** 一覧の行の数の上限。多すぎると、デスクトップが文字だらけになる。 */
const MAX_ROWS = 15
/** 一覧の上の余白。wall.cssと合わせる。 */
export const LIST_TOP = 84
/** 一覧の見出し、PC全体のメモリ、行、「気になるもの」の見出しと行の高さ。style.cssと合わせる。 */
const HEAD = 42
const MEMORY = 46
const ROW = 32
const CARE_HEAD = 34
const CARE_ROW = 44
/** 一覧の下に、作った人の表示の分として空ける高さ。 */
const FOOT = 40

/** 途中で切れずに並べられる、アプリの行の数。worriesは、上に出す「気になるもの」の数。 */
export function rowsFor(height: number, { top, bottom }: Insets, worries: number): number {
  const care = worries ? CARE_HEAD + worries * CARE_ROW : 0
  const room = height - top - LIST_TOP - bottom - FOOT - HEAD - MEMORY - care
  return Math.max(1, Math.min(MAX_ROWS, Math.floor(room / ROW)))
}

/** 模型の周りの余白。下には、数字と、作った人の表示を置く。 */
export const pcMargins = ({ top, bottom }: Insets): PcMargins => ({ top: top + 36, bottom: bottom + 149, right: 0 })

/** どのPVにも共通の、拍と終わり方の時刻。 */

/** 96拍/分。12小節で、ちょうど30秒になる。 */
export const BEAT = 0.625
export const BAR = BEAT * 4
export const SECONDS = 30
export const FPS = 60

export const LOGO_AT = BAR * 10
/** 「Rig」と「Panorama」が、「Rigorama」になる。続けて、読みがなを1文字ずつ出す。 */
export const NAME_AT = LOGO_AT + BEAT * 3
export const NAME_GAP = BEAT / 4
/** 文字が動き始めてから、ぶつかるまでの時間(秒)。この瞬間に、音も鳴る。 */
export const LANDING = 0.17

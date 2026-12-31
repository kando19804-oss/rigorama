/** 5本目のPV(動く壁紙と、プロセスの森と星空)の音。node pv/wall-sound.ts 出力.wav */
import {
  ALL_AT,
  BEAT,
  COUNT_AT,
  DEER_AT,
  DOT_GAP,
  ENTER_AT,
  FOREST_AT,
  ICON_COUNT,
  ICON_GAP,
  LOGO_AT,
  NAMES_AT,
  NAMES_GAP,
  PC_AT,
  PHOTO_AT,
  PRESS_AT,
  PULL_AT,
  SKY_AT,
  TANK_AT,
  TRAIL_AT,
  TRIO,
  WALK_AT
} from './wall-timeline.ts'
import {
  beats,
  clamp,
  clap,
  dry,
  echo,
  hat,
  hz,
  impact,
  kick,
  play,
  playChords,
  playEnding,
  pluck,
  reverb,
  TAU,
  whoosh,
  writeMix
} from './synth.ts'

playChords([
  { at: 0, bars: 1, root: 29, notes: [53, 57, 60, 67, 72], tone: [2600, 4600], level: 0.95 }, // Fadd9。オーロラ
  { at: 1, bars: 1.25, root: 34, notes: [53, 57, 60, 62, 69], tone: [1700, 3000], level: 0.8 }, // B♭maj9。デスクトップ
  { at: 2.25, bars: 0.375, root: 36, notes: [55, 60, 62, 64, 67], tone: [3400, 3800], level: 0.88 }, // C9。水槽
  { at: 2.625, bars: 0.375, root: 38, notes: [53, 57, 60, 64, 69], tone: [3800, 4200], level: 0.9 }, // Dm9。PCの中身
  { at: 3, bars: 0.75, root: 34, notes: [53, 57, 60, 62, 65], tone: [3200, 1400], level: 0.85 }, // B♭maj9。森
  { at: 3.75, bars: 0.8125, root: 31, notes: [53, 58, 62, 65, 69], tone: [900, 1500], level: 0.7, slow: true, bass: 0.12 }, // Gm9
  { at: 4.5625, bars: 0.4375, root: 38, notes: [53, 57, 60, 64, 65], tone: [700, 1300], level: 0.7, slow: true, bass: 0.11 }, // Dm9。鹿
  { at: 5, bars: 0.5, root: 36, notes: [55, 57, 60, 62, 65], tone: [1200, 3800], level: 0.76, bass: 0.13 }, // C9sus4
  { at: 5.5, bars: 1, root: 41, notes: [53, 57, 60, 64, 67], tone: [3200, 3600], level: 0.84 }, // Fmaj9。星座
  { at: 6.5, bars: 0.5, root: 38, notes: [53, 57, 60, 64, 65], tone: [900, 2000], level: 0.78 }, // Dm9。早送り
  { at: 7, bars: 0.5, root: 34, notes: [53, 57, 60, 62, 65], tone: [1900, 3000], level: 0.84 }, // B♭maj9
  { at: 7.5, bars: 0.5, root: 36, notes: [55, 60, 62, 64, 67], tone: [2800, 6000], level: 0.9 }, // C9
  { at: 8, bars: 1, root: 41, notes: [53, 57, 60, 64, 67, 72], tone: [5200, 3200], level: 0.98 }, // Fmaj9。写真
  { at: 9, bars: 0.25, root: 38, notes: [53, 57, 60, 64, 69], tone: [4200, 4200], level: 0.9 }, // Dm9。水槽
  { at: 9.25, bars: 0.25, root: 34, notes: [53, 57, 60, 62, 65], tone: [4200, 4200], level: 0.9 }, // B♭maj9。森
  { at: 9.5, bars: 0.5, root: 36, notes: [55, 57, 60, 62, 65], tone: [4600, 5400], level: 0.95 }, // C9sus4。星空
  { at: 10, bars: 2, root: 29, notes: [53, 57, 60, 67, 69, 72], tone: [5200, 1500], level: 1 } // Fadd9
])

let seed = 11
/** 毎回同じ並びになる、0から1の数。 */
const dice = (): number => {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
  return seed / 2 ** 32
}

function click(at: number, level = 1, pan = -0.35): void {
  hat(at, 1.1 * level)
  pluck(at, 86, 0.42 * level, pan, 16, 0.6)
}

/** 泡が1つ、ぷくっと鳴る。 */
function blub(at: number, note: number, level: number, pan: number): void {
  const f = hz(note)
  play([[dry, 0.2 * level], [reverb, 0.14 * level], [echo, 0.05 * level]], at, 0.16, pan, (t) => {
    const phase = f * t + f * 3.2 * t * t
    return Math.sin(TAU * phase) * clamp(t / 0.004) * Math.exp(-t * 30)
  })
}

/** 木をたたくような、短い音。 */
function wood(at: number, note: number, level: number, pan: number): void {
  const f = hz(note)
  play([[dry, 0.24 * level], [reverb, 0.13 * level]], at, 0.22, pan, (t) =>
    (Math.sin(TAU * f * t) + 0.5 * Math.sin(TAU * f * 2.76 * t) * Math.exp(-t * 40)) * clamp(t / 0.0015) * Math.exp(-t * 26)
  )
}

/** 空に広がる、うねる光の音。 */
function aurora(at: number, seconds: number, level: number): void {
  for (const [i, note] of [72, 79, 84].entries()) {
    const f = hz(note)
    play([[dry, 0.018 * level], [reverb, 0.06 * level]], at, seconds, i - 1, (t) => {
      const u = t / seconds
      const swell = Math.sin(Math.PI * clamp(u)) ** 0.6 * (0.6 + 0.4 * Math.sin(TAU * (0.7 + i * 0.23) * t + i))
      return (Math.sin(TAU * f * t + 0.8 * Math.sin(TAU * 4.6 * t)) + 0.4 * Math.sin(TAU * f * 1.004 * t)) * swell
    })
  }
}

const drive = (from: number, to: number, level = 0.9): void =>
  beats(from, to).forEach((at, i) => {
    kick(at, level)
    if (i % 2) clap(at, 0.6)
    hat(at + BEAT / 2, 0.85, true)
    for (const q of [0.25, 0.75]) hat(at + q * BEAT, 0.38)
  })

/** きらきらした刻み。 */
function shimmer(from: number, to: number, notes: readonly number[], level: number): void {
  beats(from, to).forEach((at, i) => {
    for (const q of [0, 0.25, 0.5, 0.75]) {
      const k = i * 4 + q * 4
      pluck(at + q * BEAT, notes[k % notes.length]!, level * (q ? 0.8 : 1), ((k * 3) % 7) / 3.5 - 0.9, 5)
    }
  })
}

// ---- いきなり、オーロラ ----
impact(0, 1)
aurora(0, 5.2, 1.3)
shimmer(0, PULL_AT - BEAT, [72, 79, 84, 81, 77, 84, 88, 84], 0.75)
drive(0, PULL_AT - BEAT)
whoosh(PULL_AT - 0.5, 0.95, 4800, 260, 0.9, 0.35)

// ---- 引くと、デスクトップ: アイコンが1つずつ置かれる ----
impact(PULL_AT + 0.35, 0.85)
for (let i = 0; i < ICON_COUNT; i++) {
  const at = PULL_AT + 0.33 + i * ICON_GAP
  pluck(at, [72, 74, 77, 79, 84][i]!, 1, -0.7, 5)
  wood(at, 76 + i * 2, 0.5, -0.6)
}
for (const at of beats(PULL_AT + BEAT * 2, TANK_AT)) {
  kick(at, 0.6)
  hat(at + BEAT / 2, 0.6, true)
}
click(PRESS_AT, 1.2, -0.6)
pluck(PRESS_AT + 0.04, 84, 0.8, -0.5, 4)
whoosh(TANK_AT - 0.4, 0.42, 500, 5600, 0.6, 0.96)

// ---- 壁紙を替える ----
drive(TANK_AT, ENTER_AT, 0.9)
impact(TANK_AT, 0.55)
for (let i = 0; i < 12; i++) blub(TANK_AT + i * 0.06 + dice() * 0.04, 66 + i * 1.6 + dice() * 6, 0.85, dice() * 1.4 - 0.7)
impact(PC_AT, 0.55)
whoosh(PC_AT, 0.8, 900, 3000, 0.7, 0.4)
for (const [i, note] of [62, 69, 74, 77].entries()) pluck(PC_AT + (i * BEAT) / 4, note, 1, i * 0.4 - 0.6, 4, 1.8)
impact(FOREST_AT, 0.55)
for (const [i, note] of [65, 69, 72, 77].entries()) wood(FOREST_AT + (i * BEAT) / 4, note + 7, 1, 0.6 - i * 0.4)

for (const [i, note] of [72, 77, 81].entries()) pluck(COUNT_AT + i * 0.06, note, 0.8, 0.3 - i * 0.2, 3)
impact(ALL_AT, 0.7)
for (const [i, note] of [65, 72, 77, 81, 84].entries()) pluck(ALL_AT + i * 0.05, note, 1.15, i * 0.3 - 0.6, 2.2, 1.2)

// ---- 森: 刻みを抜いて、静かにする ----
whoosh(ENTER_AT - 0.2, 1.6, 2400, 280, 0.45, 0.2)
/** 虫の声。 */
for (let at = ENTER_AT + 0.4; at < SKY_AT - 0.9; at += 0.47 + dice() * 0.32) {
  const [pan, note] = [dice() * 1.6 - 0.8, 101 + Math.round(dice() * 3)]
  for (let i = 0; i < 4; i++) pluck(at + i * 0.045, note, 0.09 + dice() * 0.06, pan, 26, 0.2)
}
;[65, 69, 72, 76].forEach((note, i) => {
  const at = NAMES_AT + i * NAMES_GAP
  pluck(at, note, 1.05, i * 0.4 - 0.5, 3)
  wood(at, note + 12, 0.6, i * 0.4 - 0.5)
})
/** 鹿の足音。近づくほど、はっきり聞こえる。 */
for (let at = WALK_AT + 0.7, i = 0; at < SKY_AT - 1.1; at += i % 2 ? 0.3 : 0.24, i++) {
  wood(at, 45 + (i % 4) * 2, 0.35 + ramped(at, WALK_AT, SKY_AT - 1) * 0.55, 0.65 - ramped(at, WALK_AT, SKY_AT) * 0.4)
}
for (const [n, note] of [[0, 69], [1, 72], [2, 77], [2.75, 76], [3.25, 72]] as const) pluck(DEER_AT + n * BEAT, note, 1.15, 0.2 - n * 0.1, 1.8, 0.7)
whoosh(SKY_AT - 0.95, 0.98, 260, 6400, 0.8, 0.96)

// ---- 星座: 星が1つずつ灯る ----
impact(SKY_AT, 0.9)
for (let i = 0; i < 22; i++) {
  pluck(SKY_AT + 0.1 + i * DOT_GAP, [77, 81, 84, 88, 91, 89, 86, 84, 93][i % 9]!, 0.95 - i * 0.025, ((i * 5) % 9) / 4.5 - 0.9, 4.5, 1.2)
}
drive(SKY_AT, TRAIL_AT - BEAT, 0.8)
whoosh(TRAIL_AT - 0.35, 0.4, 600, 4200, 0.5, 0.95)

// ---- 今日の軌跡: 巻き戻して、だんだん速く刻む ----
play([[dry, 0.13], [reverb, 0.1]], TRAIL_AT, 0.62, 0, (t) => {
  // テープを巻き戻すように、きゅるっと鳴らす
  const phase = 900 * t - 480 * t * t + 6 * Math.sin(TAU * 13 * t)
  return Math.sin(TAU * phase) * clamp(t / 0.02) * clamp((0.62 - t) / 0.12) * (0.55 + 0.45 * Math.sin(TAU * 26 * t))
})
const START = TRAIL_AT + 0.7
const SPAN = PHOTO_AT - START
const RISE = [60, 62, 64, 65, 67, 69, 72, 74, 76, 77, 79, 81, 84, 86, 88, 89, 91, 93]
for (let at = START, i = 0; at < PHOTO_AT - 0.08; i++) {
  const u = (at - START) / SPAN
  hat(at, 0.45 + u * 0.4)
  const note = RISE[Math.min(RISE.length - 1, Math.floor(u * RISE.length) + [0, 2, 4, 2][i % 4]!)]!
  pluck(at, note, 0.6 + u * 0.45, ((i * 3) % 7) / 3.5 - 0.9, 6)
  at += BEAT * (u < 0.3 ? 0.5 : u < 0.86 ? 0.25 : 0.125)
}
const RISING = beats(TRAIL_AT + BEAT * 2, PHOTO_AT)
for (const at of RISING) kick(at, 0.75)
whoosh(PHOTO_AT - 1.7, 1.72, 240, 7600, 0.95, 0.97)

// ---- 写真になる ----
impact(PHOTO_AT, 1)
clap(PHOTO_AT, 1.1)
hat(PHOTO_AT, 1.6)
hat(PHOTO_AT + 0.075, 1.4, true) // シャッターの、閉じて開く音
;[65, 69, 72, 76, 77, 81, 84, 88].forEach((note, i) => pluck(PHOTO_AT + (i * BEAT) / 8, note, 1.05, 0.7 - i * 0.2, 2.2, 1.2))
for (const at of beats(PHOTO_AT + BEAT, TRIO[0])) hat(at + BEAT / 2, 0.5, true)

// ---- 水槽、森、星空 ----
for (const [i, at] of TRIO.entries()) {
  whoosh(at - 0.22, 0.26, 700, 5200, 0.55, 0.95, i - 1)
  impact(at, 0.8)
  kick(at, 1)
  clap(at, 0.8)
  for (const note of [[62, 69], [65, 72], [67, 74, 79]][i]!) pluck(at, note, 1.3, i - 1, 2.4, 1.4)
}
for (let i = 0; i < 6; i++) blub(TRIO[0] + 0.05 + i * 0.05, 72 + i * 3, 0.8, -0.8)
for (let i = 0; i < 3; i++) wood(TRIO[1] + i * 0.09, 72 + i * 4, 1, 0)
for (let i = 0; i < 8; i++) pluck(TRIO[2] + i * 0.05, 84 + [0, 3, 5, 7, 12, 9, 7, 12][i]!, 0.8, 0.8 - i * 0.05, 5)
drive(TRIO[2] + BEAT, LOGO_AT - BEAT * 0.5, 0.8)

function ramped(at: number, from: number, to: number): number {
  return clamp((at - from) / (to - from))
}

playEnding()
writeMix(process.argv[2]!, [
  ...beats(0, PULL_AT - BEAT),
  ...beats(PULL_AT + BEAT * 2, ENTER_AT),
  ...beats(SKY_AT, TRAIL_AT - BEAT),
  ...RISING,
  ...TRIO,
  ...beats(TRIO[2] + BEAT, LOGO_AT - BEAT * 0.5)
])

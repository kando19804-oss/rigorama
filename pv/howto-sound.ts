/** 2本目のPV(使い方)の音。node pv/howto-sound.ts 出力.wav */
import {
  BEAT,
  CHANGES,
  DRAG_AT,
  DROP_AT,
  EDIT_AT,
  GRAB_AT,
  HOME_AT,
  KEPT_AT,
  KIND_AT,
  LOGO_AT,
  NAME,
  OVER_AT,
  PICK_AT,
  PULL_AT,
  PULL_SECONDS,
  RESCAN_AT,
  TAP_AT,
  TYPE_AT,
  TYPE_GAP
} from './howto-timeline.ts'
import {
  beats,
  clap,
  hat,
  impact,
  kick,
  playChords,
  playEnding,
  pluck,
  whoosh,
  writeMix
} from './synth.ts'

playChords([
  { at: 0, bars: 0.75, root: 38, notes: [50, 57, 60, 64, 65], tone: [700, 1700], level: 0.95, bass: 0.13 }, // Dm9
  { at: 0.75, bars: 0.75, root: 34, notes: [50, 53, 57, 60, 65], tone: [2400, 3200], level: 0.86 }, // B♭maj7
  { at: 1.5, bars: 1, root: 36, notes: [52, 55, 60, 62, 67], tone: [2800, 4600], level: 0.88 }, // C9
  { at: 2.5, bars: 0.75, root: 33, notes: [52, 55, 57, 62, 64], tone: [4200, 500], level: 0.78 }, // A7sus4
  { at: 3.25, bars: 1.25, root: 41, notes: [53, 57, 60, 64, 67], tone: [900, 1500], level: 0.8, bass: 0.15 }, // Fmaj9
  { at: 4.5, bars: 1, root: 40, notes: [55, 60, 62, 64, 67], tone: [1300, 2200], level: 0.8, bass: 0.15 }, // C/E
  { at: 5.5, bars: 0.5, root: 38, notes: [50, 53, 57, 60, 64], tone: [1800, 2600], level: 0.82 }, // Dm9
  { at: 6, bars: 1, root: 34, notes: [53, 57, 60, 62, 65], tone: [1400, 4600], level: 0.82 }, // B♭maj9。つなぐ前のため
  { at: 7, bars: 0.75, root: 41, notes: [53, 57, 60, 64, 67], tone: [5200, 4200], level: 0.92 }, // Fmaj9。つながる
  { at: 7.75, bars: 0.75, root: 40, notes: [55, 60, 62, 64, 67], tone: [4000, 3400], level: 0.86 }, // C/E
  { at: 8.5, bars: 0.5, root: 38, notes: [53, 57, 60, 64, 69], tone: [3000, 4200], level: 0.88 }, // Dm9
  { at: 9, bars: 1, root: 36, notes: [55, 57, 60, 62, 65], tone: [2600, 4800], level: 0.84 }, // C9sus4
  { at: 10, bars: 2, root: 29, notes: [53, 57, 60, 67, 69, 72], tone: [5200, 1500], level: 1 } // Fadd9
])

/** 欄やボタンを押す、小さい音。 */
function click(at: number, level = 1, pan = -0.35): void {
  hat(at, 1.1 * level)
  pluck(at, 86, 0.42 * level, pan, 16, 0.6)
}

// ---- 構成: 最初の1つでためて、あとは1拍に1つずつ、音が上がっていく ----
const [first, ...rest] = CHANGES
pluck(0, 81, 1, 0.2, 2.2, 1.4)
pluck(0, 69, 0.95, -0.2, 2, 1.2)
for (const [n, level] of [[0, 0.75], [0.5, 0.45], [2, 0.75]] as const) kick(n * BEAT, level)
for (const [n, note] of [[1, 72], [1.5, 76], [2.25, 77]] as const) pluck(n * BEAT, note, 0.8, n % 2 ? 0.4 : -0.4, 3.4, 1.3)
whoosh(first!.at - 0.7, 0.74, 400, 5600, 0.55, 0.94)
impact(first!.at, 0.75)
click(first!.at)
for (const [i, note] of [74, 77, 81].entries()) pluck(first!.at + (i * BEAT) / 4, note, 1.05, 0.3, 3)
rest.forEach(({ at }, i) => {
  click(at)
  const note = [72, 74, 76, 79, 81][i]!
  pluck(at, note, 1.15, 0.35, 3.4, 1.2)
  pluck(at + BEAT / 4, note + 7, 0.6, 0.5, 5)
})
beats(first!.at, PULL_AT).forEach((at, i) => {
  kick(at, 0.95)
  if (i % 2) clap(at, 0.75)
  hat(at + BEAT / 2, 0.95, true)
  for (const q of [0.25, 0.75]) hat(at + q * BEAT, 0.42)
})

// ---- 引く ----
whoosh(PULL_AT - 0.05, 1.1, 3800, 260, 0.8, 0.12)
whoosh(PULL_AT + 0.5, PULL_SECONDS - 0.5, 260, 6200, 0.8, 0.96)

// ---- 直し方: 軽い刻みにして、押す音と打つ音を聞かせる ----
impact(HOME_AT, 0.55)
beats(HOME_AT, DRAG_AT).forEach((at, i) => {
  if (i % 2 === 0) kick(at, 0.7)
  else hat(at, 0.8, true)
  hat(at + BEAT / 2, 0.45)
})
click(TAP_AT)
for (const [i, note] of [77, 72].entries()) pluck(TAP_AT + i * 0.14, note, 1, 0.3, 3)
click(EDIT_AT - 0.12)
pluck(EDIT_AT, 81, 0.9, 0.2, 3)
click(TYPE_AT - BEAT / 2, 0.7)
;[...NAME].forEach((_, i) => {
  hat(TYPE_AT + i * TYPE_GAP, 0.95)
  pluck(TYPE_AT + i * TYPE_GAP, [72, 74, 76, 77, 79, 77, 79, 81][i % 8]!, 0.5, -0.3 + i * 0.05, 11, 0.7)
})
click(KIND_AT)
click(PICK_AT)
for (const [i, note] of [74, 79, 83].entries()) pluck(PICK_AT + i * 0.09, note, 0.95, 0.35, 3)
whoosh(PICK_AT, 0.9, 1800, 420, 0.4, 0.3, 0.4) // 階が変わる

// ---- つなぐ: 刻みを抜いてため、離した瞬間に開く ----
for (const at of beats(DRAG_AT, OVER_AT)) hat(at, 0.6)
kick(DRAG_AT, 0.6)
click(GRAB_AT)
whoosh(GRAB_AT + 0.1, DROP_AT - GRAB_AT - 0.08, 300, 6800, 0.75, 0.97, 0.2)
for (const n of [0, 0.5, 0.75]) pluck(OVER_AT + n * BEAT, 77, 0.7, 0.4, 7)
impact(DROP_AT, 0.95)
click(DROP_AT)
;[65, 69, 72, 76, 77, 81, 84].forEach((note, i) => pluck(DROP_AT + (i * BEAT) / 4, note, 1, 0.5 - i * 0.12, 3.4))
beats(DROP_AT, LOGO_AT - BEAT * 2).forEach((at, i) => {
  kick(at, 0.92)
  if (i % 2) clap(at, 0.75)
  hat(at + BEAT / 2, 0.95, true)
  for (const q of [0, 0.25, 0.75]) hat(at + q * BEAT, 0.4)
})

// ---- 調べ直す: 機器が次々に出てきて、直した機器で止まる ----
click(RESCAN_AT)
impact(RESCAN_AT, 0.6)
const scale = [65, 67, 69, 72, 74, 77, 79, 81, 84]
const found = Math.floor((KEPT_AT - RESCAN_AT - 0.35) / (BEAT / 4))
for (let i = 0; i < found; i++) {
  const note = scale[[0, 3, 5, 2, 4, 6, 3, 5, 7][i % 9]!]!
  pluck(RESCAN_AT + 0.35 + (i * BEAT) / 4, note, 0.8, ((i * 5) % 7) / 3.5 - 0.9, 4.4)
}
for (const [delay, note] of [[0, 77], [0.12, 84]] as const) pluck(KEPT_AT + delay, note, 1.3, 0.1, 2.4)

playEnding()
writeMix(process.argv[2]!, [...beats(first!.at, PULL_AT), ...beats(DROP_AT, LOGO_AT - BEAT * 2)])

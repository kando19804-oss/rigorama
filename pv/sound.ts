/** 1本目のPVの音。node pv/sound.ts 出力.wav */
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
  writeMix,
  type Chord
} from './synth.ts'
import {
  ALERT_AT,
  ARRIVALS,
  BAR,
  BEAT,
  BUILD_AT,
  CLOSE_AT,
  GAME_AT,
  PULL_AT,
  PULL_SECONDS,
  ROUTE_AT,
  UNKNOWN_AT,
  UNKNOWN_ID
} from './timeline.ts'

const CHORDS: readonly Chord[] = [
  { at: 0, bars: 2, root: 38, notes: [50, 57, 60, 64, 65], tone: [620, 2000], level: 0.95, slow: true, bass: 0.13 }, // Dm9
  { at: 2, bars: 1, root: 34, notes: [50, 53, 57, 60, 65], tone: [1500, 2400], level: 0.84 }, // B♭maj7
  { at: 3, bars: 1, root: 36, notes: [52, 55, 60, 62, 67], tone: [2400, 4200], level: 0.86 }, // C9
  { at: 4, bars: 1, root: 33, notes: [52, 55, 57, 62, 64], tone: [4200, 420], level: 0.78 }, // A7sus4
  { at: 5, bars: 1, root: 41, notes: [53, 57, 60, 64, 67], tone: [5200, 4000], level: 0.9 }, // Fmaj9
  { at: 6, bars: 1, root: 40, notes: [55, 60, 62, 64, 67], tone: [4000, 4800], level: 0.88 }, // C/E
  { at: 7, bars: 0.5, root: 38, notes: [50, 53, 57, 60, 64], tone: [420, 700], level: 0.7 }, // Dm9。知らない機器
  { at: 7.5, bars: 0.5, root: 38, notes: [53, 57, 60, 64, 69], tone: [3000, 4200], level: 0.86 },
  { at: 8, bars: 0.5, root: 34, notes: [53, 57, 60, 62, 65], tone: [4200, 4800], level: 0.88 }, // B♭maj9
  { at: 8.5, bars: 0.5, root: 31, notes: [50, 53, 57, 58, 62], tone: [1500, 380], level: 0.6 }, // Gm9
  { at: 9, bars: 1, root: 36, notes: [55, 57, 60, 62, 65], tone: [800, 2400], level: 0.74, slow: true }, // C9sus4
  { at: 10, bars: 2, root: 29, notes: [53, 57, 60, 67, 69, 72], tone: [5200, 1500], level: 1 } // Fadd9
]

playChords(CHORDS)

// ---- 始まり: 鼓動 ----
pluck(0, 81, 1.1, 0.2, 2.2, 1.4)
pluck(0, 69, 1, -0.2, 2, 1.2)
for (const bar of [0, 1]) {
  kick(bar * BAR, 0.62)
  kick(bar * BAR + BEAT * 0.5, 0.4)
  kick(bar * BAR + BEAT * 2, 0.62)
  kick(bar * BAR + BEAT * 2.5, 0.4)
}
for (const [beat, note] of [[1.5, 76], [3, 72], [4.5, 77], [5.5, 76], [6.5, 72]] as const) {
  pluck(beat * BEAT, note, 0.85, beat % 2 ? 0.4 : -0.4, 3, 1.4)
}
whoosh(GAME_AT - 1.1, 1.15, 300, 5200, 0.62, 0.92)

// ---- 熱くなる: 刻みが細かく、明るくなっていく ----
impact(GAME_AT, 0.7)
const steps = Math.round((PULL_AT - GAME_AT) / (BEAT / 4))
for (let i = 0; i < steps; i++) {
  const chord = CHORDS[i < steps / 2 ? 1 : 2]!
  const note = chord.notes[[0, 2, 4, 3, 1, 4, 2, 3][i % 8]!]! + 12
  const heat = i / steps
  pluck(GAME_AT + (i * BEAT) / 4, note, 0.5 + heat * 0.4, i % 2 ? 0.55 : -0.55, 11 - heat * 4, 0.5 + heat * 1.6)
}
for (let beat = 0; beat < 8; beat++) {
  const at = GAME_AT + beat * BEAT
  if (beat % 2 === 0 || beat === 7) kick(at, 0.9)
  if (beat % 2 === 1) clap(at, 0.55 + beat * 0.05)
  for (const half of [0, 0.5]) hat(at + half * BEAT, half ? 0.9 : 0.5)
  if (beat >= 4) for (const q of [0.25, 0.75]) hat(at + q * BEAT, 0.45)
}

// ---- 引く: 太鼓を抜いて、吸い込んでから開く ----
whoosh(PULL_AT - 0.05, 1.3, 3800, 240, 0.85, 0.12)
whoosh(PULL_AT + 0.7, PULL_SECONDS - 0.7, 260, 7600, 1, 0.97)
play([[dry, 0.045], [reverb, 0.04]], PULL_AT + 0.4, PULL_SECONDS - 0.4, 0, (t) => {
  const u = t / (PULL_SECONDS - 0.4)
  return Math.sin(TAU * (180 * t + (u * u * 420 * (PULL_SECONDS - 0.4)) / 3)) * u * u
})

// ---- 家が組み上がる ----
impact(BUILD_AT, 1)
for (const [from, to] of [[BUILD_AT, UNKNOWN_AT], [ROUTE_AT, CLOSE_AT]] as const) {
  beats(from, to).forEach((at, i) => {
    kick(at, 0.95)
    if (i % 2) clap(at, 0.8)
    hat(at + BEAT / 2, 1, true)
    for (const q of [0, 0.25, 0.75]) hat(at + q * BEAT, 0.42)
  })
}
// 機器が光るたびに、音を1つ。和音の中の音を、下から上へ
const scale = [65, 67, 69, 72, 74, 77, 79, 81, 84]
ARRIVALS.filter((a) => a.id !== UNKNOWN_ID).forEach(({ at }, i) => {
  const note = scale[[0, 3, 5, 2, 4, 6, 3, 5, 1, 3, 4, 5, 2, 4, 6, 7, 4, 5, 6, 7, 8][i % 21]!]!
  pluck(at, note, 0.95, ((i * 5) % 7) / 3.5 - 0.9, 4.2)
  pluck(at, note + 12, 0.25, ((i * 5) % 7) / 3.5 - 0.9, 7)
})

// ---- 知らない機器: 曲が止まり、聞き慣れない音が2つ ----
play([[dry, 0.15], [reverb, 0.12], [echo, 0.12]], UNKNOWN_AT, 1.1, -0.3, (t) =>
  Math.sin(TAU * hz(75) * t + Math.sin(TAU * hz(75) * 1.41 * t) * 2.2 * Math.exp(-t * 5)) * Math.exp(-t * 4.2) * clamp(t / 0.003)
)
play([[dry, 0.13], [reverb, 0.12], [echo, 0.12]], UNKNOWN_AT + BEAT / 2, 1.1, -0.3, (t) =>
  Math.sin(TAU * hz(70) * t + Math.sin(TAU * hz(70) * 1.41 * t) * 2.2 * Math.exp(-t * 5)) * Math.exp(-t * 4.2) * clamp(t / 0.003)
)
kick(UNKNOWN_AT, 0.8)
whoosh(ROUTE_AT - 0.62, 0.64, 400, 5600, 0.6, 0.94)
// インターネットまでの道が光る
impact(ROUTE_AT, 0.45)
;[69, 72, 76, 77, 81, 84].forEach((note, i) => pluck(ROUTE_AT + (i * BEAT) / 4, note, 0.95, -0.5 + i * 0.2, 3.6))
;[65, 69, 72, 77].forEach((note, i) => pluck(ROUTE_AT + BEAT * 2 + (i * BEAT) / 2, note + 12, 0.55, 0.4 - i * 0.25, 4))

// ---- 窓が閉じて、通知が出る ----
whoosh(CLOSE_AT - 0.02, 0.9, 4200, 320, 0.8, 0.25, 0.45)
pluck(CLOSE_AT + 0.8, 62, 0.9, 0.6, 9, 0.4)
for (const [delay, note] of [[0, 76], [0.14, 81], [0.28, 79]] as const) pluck(ALERT_AT + delay, note, 1.35, 0.45, 2.6)
for (let i = 0; i < 4; i++) kick(ALERT_AT + i * BEAT, i % 2 ? 0.25 : 0.42)

playEnding()
writeMix(process.argv[2]!, [
  ...beats(GAME_AT, PULL_AT).filter((_, i) => i % 2 === 0),
  ...beats(BUILD_AT, UNKNOWN_AT),
  ...beats(ROUTE_AT, CLOSE_AT)
])

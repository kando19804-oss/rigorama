/** 3本目のPV(ディスクの街)の音。node pv/city-sound.ts 出力.wav */
import {
  BEAT,
  CITY_AT,
  FIND_AT,
  GROW_SPEED,
  LOGO_AT,
  PC_AT,
  PICK_AT,
  PRESS_AT,
  SHOTS,
  TALL_AT,
  WHOLE_AT,
  type ShotName
} from './city-timeline.ts'
import {
  beats,
  clamp,
  clap,
  dry,
  echo,
  hat,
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
  { at: 0, bars: 1, root: 38, notes: [53, 57, 60, 64, 69], tone: [3200, 4600], level: 0.95 }, // Dm9。いきなり開いておく
  { at: 1, bars: 0.875, root: 34, notes: [50, 53, 57, 60, 65], tone: [1100, 500], level: 0.72, bass: 0.13 }, // B♭maj7
  { at: 1.875, bars: 1.375, root: 36, notes: [52, 55, 60, 62, 67], tone: [420, 3400], level: 0.84, slow: true }, // C9。生えていくほど明るく
  { at: 3.25, bars: 1.25, root: 41, notes: [53, 57, 60, 64, 67], tone: [3000, 5200], level: 0.9 }, // Fmaj9
  { at: 4.5, bars: 0.5, root: 38, notes: [53, 57, 60, 64, 69], tone: [4600, 4200], level: 0.92 }, // Dm9
  { at: 5, bars: 0.5, root: 34, notes: [53, 57, 60, 62, 65], tone: [3600, 3400], level: 0.88 }, // B♭maj9
  { at: 5.5, bars: 0.5, root: 41, notes: [53, 57, 60, 64, 67], tone: [4400, 4200], level: 0.9 }, // Fmaj9
  { at: 6, bars: 0.5, root: 40, notes: [55, 60, 62, 64, 67], tone: [3000, 2800], level: 0.86 }, // C/E
  { at: 6.5, bars: 0.5, root: 34, notes: [50, 53, 57, 60, 65], tone: [2800, 1200], level: 0.86 }, // B♭maj7
  { at: 7, bars: 0.5, root: 33, notes: [52, 55, 57, 62, 64], tone: [800, 1000], level: 0.74, bass: 0.13 }, // A7sus4
  { at: 7.5, bars: 1, root: 34, notes: [53, 57, 60, 62, 65], tone: [1300, 4800], level: 0.82, bass: 0.15 }, // B♭maj9。引く前のため
  { at: 8.5, bars: 0.75, root: 41, notes: [53, 57, 60, 64, 67], tone: [5200, 4600], level: 0.95 }, // Fmaj9
  { at: 9.25, bars: 0.75, root: 36, notes: [55, 57, 60, 62, 65], tone: [3400, 5000], level: 0.88 }, // C9sus4
  { at: 10, bars: 2, root: 29, notes: [53, 57, 60, 67, 69, 72], tone: [5200, 1500], level: 1 } // Fadd9
])

/** ボタンを押す、小さい音。 */
function click(at: number, level = 1, pan = -0.35): void {
  hat(at, 1.1 * level)
  pluck(at, 86, 0.42 * level, pan, 16, 0.6)
}

/** 潜水艦のソナー。高さと長さは、アプリの src/renderer/src/sonar.ts と同じ。 */
function sonar(at: number, level: number): void {
  play([[dry, 0.3 * level], [reverb, 0.34 * level], [echo, 0.12 * level]], at, 0.9, 0, (t) => {
    const pitch = 1420 * t - 27 * t * t
    return (Math.sin(TAU * pitch) + 0.05 * Math.sin(TAU * 2 * pitch)) * clamp(t / 0.012) * Math.exp(-t * 7.5)
  })
}

/** 当たりが出たときのような、駆け上がる鈴。 */
function jackpot(at: number, notes: readonly number[], gap: number, level: number): void {
  notes.forEach((note, i) => {
    pluck(at + i * gap, note, level, (i % 2 ? 0.5 : -0.5) * 0.9, 4.2, 1.7)
    hat(at + i * gap, 0.5 * level)
  })
}

const drive = (from: number, to: number, level = 0.95): void =>
  beats(from, to).forEach((at, i) => {
    kick(at, level)
    if (i % 2) clap(at, 0.75)
    hat(at + BEAT / 2, 0.95, true)
    for (const q of [0.25, 0.75]) hat(at + q * BEAT, 0.42)
  })

// ---- いきなり、カジノの大写し ----
impact(0, 0.95)
jackpot(0, [69, 72, 77, 81, 84, 81, 84, 88], BEAT / 4, 1)
jackpot(BEAT * 2, [77, 81, 84, 89], BEAT / 4, 0.75)
drive(0, PC_AT - BEAT)
whoosh(PC_AT - 0.5, 0.55, 5200, 320, 0.7, 0.2)

// ---- PCの画面: 静かにして、押す音を聞かせる ----
for (const [n, note] of [[0, 77], [1, 72], [1.5, 74]] as const) pluck(PC_AT + n * BEAT, note, 0.8, n % 2 ? 0.4 : -0.3, 3.2)
for (const at of beats(PC_AT, PRESS_AT)) hat(at + BEAT / 2, 0.45)
kick(PC_AT, 0.7)
click(PRESS_AT)
whoosh(PRESS_AT + 0.02, CITY_AT - PRESS_AT + 0.1, 380, 5200, 0.7, 0.9)

// ---- 街が生える: ソナーが鳴って、ビルの数だけ音が増え、上がっていく ----
impact(CITY_AT, 0.6)
sonar(CITY_AT + 0.35 / GROW_SPEED, 1)
const born = CITY_AT + 1.35 / GROW_SPEED
const scale = [60, 62, 64, 67, 69, 72, 74, 76, 79, 81, 84]
const last = SHOTS[0]!.at - BEAT
for (let i = 0; born + (i * BEAT) / 4 < last; i++) {
  const p = (i * BEAT) / 4 / (last - born)
  const note = scale[Math.min(scale.length - 1, Math.floor(p * 7) + [0, 2, 1, 3][i % 4]!)]!
  pluck(born + (i * BEAT) / 4, note, 0.62 + p * 0.4, ((i * 5) % 7) / 3.5 - 0.9, 5)
}
beats(born, TALL_AT).forEach((at, i) => {
  kick(at, 0.55 + i * 0.08)
  hat(at + BEAT / 2, 0.7)
})
impact(TALL_AT, 0.8)
jackpot(TALL_AT, [77, 81, 84], BEAT / 4, 0.9)
drive(TALL_AT, last + BEAT / 2)
whoosh(SHOTS[0]!.at - 0.65, 0.68, 320, 6800, 0.8, 0.96)

// ---- 種類ごとの大写し: それぞれの街の音 ----
const MOTIFS: Record<ShotName, (at: number) => void> = {
  game: (at) => jackpot(at, [81, 84, 88, 93, 88, 93], BEAT / 4, 1.05),
  video: (at) => {
    for (let i = 0; i < 16; i++) hat(at + (i * BEAT) / 8, 0.55) // 映写機
    for (const [i, note] of [65, 72, 77].entries()) pluck(at + (i * BEAT) / 2, note, 1.1, 0.3 - i * 0.3, 2.4)
  },
  music: (at) => [77, 81, 79, 84, 81, 86, 84, 89].forEach((note, i) => pluck(at + (i * BEAT) / 4, note, 0.95, i / 4 - 0.9, 6, 1.2)),
  tool: (at) => {
    for (const n of [0, 0.75, 1, 1.75]) pluck(at + n * BEAT, 52, 1.2, n % 1 ? 0.5 : -0.4, 9, 3.2) // 鉄を打つ
    whoosh(at + 0.1, 0.9, 1400, 900, 0.35, 0.3, 0.4) // 蒸気
  },
  store: (at) => [0, 0.5, 1, 1.5].forEach((n, i) => (kick(at + n * BEAT, 0.5), pluck(at + n * BEAT, 53 + i * 4, 1.05, i / 3 - 0.4, 4))) // 箱を積む
}
for (const { at, name } of SHOTS) {
  impact(at, 0.62)
  MOTIFS[name](at)
}
drive(SHOTS[0]!.at, FIND_AT)
whoosh(FIND_AT - 0.4, 0.5, 4800, 380, 0.6, 0.2)

// ---- 犯人を押す: 刻みを抜いてためる ----
impact(FIND_AT, 0.5)
for (const at of beats(FIND_AT, WHOLE_AT - BEAT)) hat(at + BEAT / 2, 0.55)
for (const n of [0, 1]) pluck(FIND_AT + n * BEAT, 69 + n * 3, 0.8, n ? 0.3 : -0.3, 3.4)
click(PICK_AT)
kick(PICK_AT, 0.9)
for (const [i, note] of [77, 81, 84].entries()) pluck(PICK_AT + i * 0.1, note, 1.15, 0.3, 2.8)
for (const i of [0, 1, 2]) pluck(PICK_AT + BEAT + i * 0.12, 72 + i * 2, 0.6, -0.4, 7) // 棒が3本伸びる
whoosh(WHOLE_AT - 0.95, 0.98, 260, 7000, 0.85, 0.96)

// ---- 街の全体 ----
impact(WHOLE_AT, 1)
;[65, 69, 72, 76, 77, 81, 84, 88].forEach((note, i) => pluck(WHOLE_AT + (i * BEAT) / 4, note, 1, 0.5 - i * 0.13, 3.4, 1.3))
sonar(WHOLE_AT + BEAT * 2, 0.7)
drive(WHOLE_AT, LOGO_AT - BEAT * 2, 0.92)

playEnding()
writeMix(process.argv[2]!, [
  ...beats(0, PC_AT - BEAT),
  ...beats(TALL_AT, last + BEAT / 2),
  ...beats(SHOTS[0]!.at, FIND_AT),
  ...beats(WHOLE_AT, LOGO_AT - BEAT * 2)
])

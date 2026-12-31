/** 5本目のPV(PCの状態を映す壁紙)の音。node pv/wall-sound.ts 出力.wav */
import {
  ALL_AT,
  ASK_AT,
  AURORA_AT,
  BEAT,
  DEER_AT,
  DOT_GAP,
  FOREST_AT,
  CHIEF_AT,
  LOGO_AT,
  NAMES_AT,
  NAMES_GAP,
  OPEN_AT,
  OPEN_PRESS,
  PC_AT,
  PLAY_AT,
  PLAY_PRESS,
  QUIET_AT,
  SKY_AT,
  STARS_AT,
  TANK_AT,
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
  { at: 0, bars: 1, root: 29, notes: [53, 57, 60, 67, 72], tone: [2600, 4200], level: 0.95 }, // Fadd9。オーロラの壁紙
  { at: 1, bars: 0.625, root: 34, notes: [53, 57, 60, 62, 69], tone: [3600, 1600], level: 0.85 }, // B♭maj9
  { at: 1.625, bars: 0.4375, root: 38, notes: [53, 57, 60, 64, 65], tone: [900, 1500], level: 0.7, bass: 0.12 }, // Dm9。アプリを開くと
  { at: 2.0625, bars: 1.1875, root: 41, notes: [53, 57, 60, 64, 67], tone: [3200, 2600], level: 0.86 }, // Fmaj9。星が増える
  { at: 3.25, bars: 0.5625, root: 31, notes: [53, 58, 62, 65, 69], tone: [800, 2600], level: 0.74, bass: 0.12 }, // Gm9。ゲームを始めると
  { at: 3.8125, bars: 0.5625, root: 34, notes: [53, 57, 60, 62, 65, 72], tone: [4200, 5000], level: 0.96 }, // B♭maj9。オーロラ
  { at: 4.375, bars: 0.5, root: 36, notes: [55, 60, 62, 64, 67], tone: [5000, 2200], level: 0.92 }, // C9
  { at: 4.875, bars: 0.75, root: 31, notes: [53, 58, 62, 65, 69], tone: [900, 1200], level: 0.68, slow: true, bass: 0.11 }, // Gm9。静かだと
  { at: 5.625, bars: 0.625, root: 38, notes: [53, 57, 60, 64, 65], tone: [1000, 1600], level: 0.74, slow: true, bass: 0.12 }, // Dm9。鹿
  { at: 6.25, bars: 0.5, root: 36, notes: [55, 57, 60, 62, 65], tone: [1400, 4200], level: 0.8, bass: 0.13 }, // C9sus4
  { at: 6.75, bars: 0.375, root: 41, notes: [53, 57, 60, 64, 67], tone: [3800, 3800], level: 0.9 }, // Fmaj9。星空
  { at: 7.125, bars: 0.375, root: 36, notes: [55, 60, 62, 64, 67], tone: [3800, 3800], level: 0.9 }, // C9。水槽
  { at: 7.5, bars: 0.375, root: 38, notes: [53, 57, 60, 64, 69], tone: [4000, 4200], level: 0.9 }, // Dm9。PCの中身
  { at: 7.875, bars: 0.25, root: 34, notes: [53, 57, 60, 62, 65], tone: [3600, 4600], level: 0.9 }, // B♭maj9。森
  { at: 8.125, bars: 0.875, root: 41, notes: [53, 57, 60, 64, 67, 72], tone: [5200, 3200], level: 0.98 }, // Fmaj9。全部
  { at: 9, bars: 0.5, root: 34, notes: [53, 57, 60, 62, 69], tone: [2400, 3000], level: 0.82 }, // B♭maj9。あなたのPCは
  { at: 9.5, bars: 0.5, root: 36, notes: [55, 57, 60, 62, 65], tone: [3000, 5200], level: 0.88 }, // C9sus4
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

/** アイコンを2回続けて押し、窓が開く。 */
function launch(at: number): void {
  click(at, 1.2, -0.6)
  click(at + 0.13, 1.1, -0.6)
  whoosh(at + 0.1, 0.3, 500, 2600, 0.4, 0.5, -0.4)
  wood(at + 0.16, 72, 0.7, -0.4)
}

// ---- いきなり、オーロラの壁紙 ----
impact(0, 1)
aurora(0, 4.4, 1.3)
shimmer(0, OPEN_AT - BEAT / 2, [72, 79, 84, 81, 77, 84, 88, 84], 0.7)
drive(0, OPEN_AT - BEAT / 2, 0.85)
for (const [i, note] of [77, 81, 84, 86].entries()) pluck(NAMES_AT + i * NAMES_GAP, note, 1.1, i * 0.4 - 0.4, 3)
whoosh(OPEN_AT - 0.3, 0.6, 4200, 320, 0.7, 0.4)

// ---- アプリを開くと: 刻みを抜いて待ち、星が1つずつ灯る ----
for (const at of beats(OPEN_AT, STARS_AT - BEAT / 2)) hat(at + BEAT / 2, 0.4)
launch(OPEN_PRESS)
impact(STARS_AT, 0.8)
for (let i = 0; i < 13; i++) {
  pluck(STARS_AT + i * DOT_GAP, [77, 79, 81, 84, 86, 88, 89, 91, 93, 91, 93, 96, 96][i]!, 1.15 - i * 0.03, ((i * 5) % 9) / 4.5 - 0.9, 3.6, 1.2)
}
pluck(STARS_AT + 13 * DOT_GAP + 0.1, 84, 1.2, 0.2, 1.8)
const TWINKLE = beats(STARS_AT + BEAT * 1.75, PLAY_AT - BEAT / 2)
for (const [i, at] of TWINKLE.entries()) {
  kick(at, 0.7)
  hat(at + BEAT / 2, 0.6, true)
  if (i % 2) clap(at, 0.45)
}

// ---- ゲームを始めると: ためてから、オーロラを大きく広げる ----
whoosh(PLAY_AT - 0.2, 0.5, 2600, 400, 0.4, 0.3)
launch(PLAY_PRESS)
pluck(CHIEF_AT, 89, 1.5, 0.4, 1.6, 1.4)
pluck(CHIEF_AT + 0.05, 77, 1.2, 0.2, 1.8)
whoosh(AURORA_AT - 1.1, 1.12, 240, 6800, 0.85, 0.97)
impact(AURORA_AT, 1)
aurora(AURORA_AT, QUIET_AT - AURORA_AT + 0.4, 1.7)
;[65, 72, 77, 81, 84, 89].forEach((note, i) => pluck(AURORA_AT + (i * BEAT) / 6, note, 1.15, i * 0.3 - 0.7, 2.2, 1.2))
drive(AURORA_AT, QUIET_AT - BEAT, 0.95)
whoosh(QUIET_AT - 0.4, 1.5, 3000, 260, 0.6, 0.2)

// ---- 静かだと: 虫の声と、鹿の足音だけにする ----
for (let at = QUIET_AT + 0.3; at < SKY_AT - 0.9; at += 0.47 + dice() * 0.32) {
  const [pan, note] = [dice() * 1.6 - 0.8, 101 + Math.round(dice() * 3)]
  for (let i = 0; i < 4; i++) pluck(at + i * 0.045, note, 0.09 + dice() * 0.06, pan, 26, 0.2)
}
/** 近づくほど、はっきり聞こえる足音。 */
for (let at = WALK_AT + 0.5, i = 0; at < WALK_AT + 2.8; at += i % 2 ? 0.3 : 0.24, i++) {
  const near = clamp((at - WALK_AT) / 2.8)
  wood(at, 45 + (i % 4) * 2, 0.35 + near * 0.55, 0.6 - near * 0.4)
}
for (const [n, note] of [[0, 69], [1, 72], [2, 77], [2.75, 76], [3.25, 72]] as const) pluck(DEER_AT + n * BEAT, note, 1.15, 0.2 - n * 0.1, 1.8, 0.7)
whoosh(SKY_AT - 0.95, 0.98, 260, 6400, 0.8, 0.96)

// ---- 星空、水槽、PCの中身、森: 替わるたびに、違う音を鳴らす ----
drive(SKY_AT, ASK_AT - BEAT / 2, 0.9)
impact(SKY_AT, 0.75)
;[77, 84, 88, 91].forEach((note, i) => pluck(SKY_AT + (i * BEAT) / 4, note, 1, i * 0.4 - 0.6, 4))
impact(TANK_AT, 0.55)
for (let i = 0; i < 12; i++) blub(TANK_AT + i * 0.06 + dice() * 0.04, 66 + i * 1.6 + dice() * 6, 0.85, dice() * 1.4 - 0.7)
impact(PC_AT, 0.55)
whoosh(PC_AT, 0.8, 900, 3000, 0.7, 0.4)
for (const [i, note] of [62, 69, 74, 77].entries()) pluck(PC_AT + (i * BEAT) / 4, note, 1, i * 0.4 - 0.6, 4, 1.8)
impact(FOREST_AT, 0.55)
for (const [i, note] of [65, 69, 72, 77].entries()) wood(FOREST_AT + (i * BEAT) / 8, note + 7, 1, 0.6 - i * 0.4)
impact(ALL_AT, 1)
for (const [i, note] of [65, 69, 72, 77, 81, 84, 88].entries()) pluck(ALL_AT + i * 0.05, note, 1.15, i * 0.25 - 0.7, 2.2, 1.2)

// ---- たずねる: 静かに、上がって終わる ----
impact(ASK_AT, 0.6)
for (const [n, note] of [[0, 72], [0.75, 77], [1.5, 79], [2, 84]] as const) pluck(ASK_AT + n * BEAT, note, 1.2, n * 0.3 - 0.4, 2, 0.9)
for (let i = 0; i < 10; i++) blub(ASK_AT + 0.2 + dice() * 1.8, 72 + dice() * 20, 0.4, dice() * 1.6 - 0.8)
for (const at of beats(ASK_AT, LOGO_AT - BEAT)) hat(at + BEAT / 2, 0.45, true)

playEnding()
writeMix(process.argv[2]!, [
  ...beats(0, OPEN_AT - BEAT / 2),
  ...TWINKLE,
  ...beats(AURORA_AT, QUIET_AT - BEAT),
  ...beats(SKY_AT, ASK_AT - BEAT / 2)
])

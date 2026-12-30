/** 4本目のPV(プロセスの水槽)の音。node pv/tank-sound.ts 出力.wav */
import {
  BEAT,
  CLOSE_AT,
  CLOSINGS,
  DIVE_GAP,
  LAUNCHES,
  LOGO_AT,
  PC_AT,
  PICK_AT,
  POP_GAP,
  PRESS_AT,
  PUFF_AT,
  PUFF_TIME,
  SHOTS,
  TANK_AT,
  WHOLE_AT,
  type ShotName
} from './tank-timeline.ts'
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
  { at: 0, bars: 1, root: 34, notes: [53, 57, 60, 62, 69], tone: [2400, 4200], level: 0.92 }, // B♭maj9。水の中から始まる
  { at: 1, bars: 0.875, root: 38, notes: [53, 57, 60, 64, 65], tone: [1000, 460], level: 0.7, bass: 0.13 }, // Dm9
  { at: 1.875, bars: 0.625, root: 41, notes: [53, 57, 60, 64, 67], tone: [3400, 3000], level: 0.86 }, // Fmaj9。水槽が開く
  { at: 2.5, bars: 0.75, root: 36, notes: [55, 60, 62, 64, 67], tone: [3200, 4600], level: 0.88 }, // C9
  { at: 3.25, bars: 0.75, root: 34, notes: [53, 57, 60, 62, 65], tone: [3000, 2000], level: 0.8, slow: true }, // B♭maj9。泡が上っていく
  { at: 4, bars: 0.5, root: 31, notes: [53, 58, 62, 65, 69], tone: [1800, 3800], level: 0.8 }, // Gm9
  { at: 4.5, bars: 0.5, root: 38, notes: [53, 57, 60, 64, 69], tone: [4200, 3600], level: 0.92 }, // Dm9。ゲーム
  { at: 5, bars: 0.5, root: 34, notes: [53, 57, 60, 62, 65], tone: [4200, 4200], level: 0.88 }, // B♭maj9。群れ
  { at: 5.5, bars: 0.5, root: 41, notes: [53, 57, 60, 64, 67], tone: [2200, 2400], level: 0.82 }, // Fmaj9。エビ
  { at: 6, bars: 0.5, root: 36, notes: [55, 60, 62, 64, 67], tone: [3600, 5600], level: 0.92 }, // C9。速い
  { at: 6.5, bars: 0.5, root: 37, notes: [52, 55, 58, 61, 64], tone: [2600, 240], level: 0.8, bass: 0.12 }, // C♯dim7。固まる
  { at: 7, bars: 0.75, root: 38, notes: [53, 57, 60, 64, 65], tone: [500, 1500], level: 0.76, bass: 0.13 }, // Dm9
  { at: 7.75, bars: 0.875, root: 34, notes: [53, 57, 60, 62, 65], tone: [1400, 4600], level: 0.82, bass: 0.15 }, // B♭maj9
  { at: 8.625, bars: 0.75, root: 41, notes: [53, 57, 60, 64, 67, 72], tone: [5000, 4400], level: 0.95 }, // Fmaj9。全体
  { at: 9.375, bars: 0.625, root: 36, notes: [55, 57, 60, 62, 65], tone: [3400, 5000], level: 0.88 }, // C9sus4
  { at: 10, bars: 2, root: 29, notes: [53, 57, 60, 67, 69, 72], tone: [5200, 1500], level: 1 } // Fadd9
])

let seed = 7
/** 毎回同じ並びになる、0から1の数。 */
const dice = (): number => {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
  return seed / 2 ** 32
}

function click(at: number, level = 1, pan = -0.35): void {
  hat(at, 1.1 * level)
  pluck(at, 86, 0.42 * level, pan, 16, 0.6)
}

/** 泡が1つ、ぷくっと鳴る。小さい泡ほど高い。 */
function blub(at: number, note: number, level: number, pan: number): void {
  const f = hz(note)
  play([[dry, 0.2 * level], [reverb, 0.14 * level], [echo, 0.05 * level]], at, 0.16, pan, (t) => {
    const phase = f * t + f * 3.2 * t * t
    return Math.sin(TAU * phase) * clamp(t / 0.004) * Math.exp(-t * 30)
  })
}

/** 水面から飛び込む音。大きいものほど低い。 */
function splash(at: number, size: number, pan: number): void {
  whoosh(at - 0.02, 0.32 + size * 0.3, 4200 - size * 1700, 700 - size * 350, 0.42 + size * 0.5, 0.08, pan)
  blub(at + 0.05, 66 - size * 14, 0.8 + size * 0.7, pan)
  for (let i = 0; i < 2 + size * 5; i++) blub(at + 0.14 + dice() * 0.4, 74 + dice() * 20, 0.35, clamp(pan + dice() - 0.5, -1, 1))
}

/** 大きな魚の、遠くまで響く低い声。 */
function whale(at: number, seconds: number, from: number, to: number, level: number): void {
  play([[dry, 0.06 * level], [reverb, 0.1 * level], [echo, 0.05 * level]], at, seconds, 0.2, (t) => {
    const u = t / seconds
    const glide = from * (to / from) ** u
    const phase = glide * t + Math.sin(t * 9) * 0.5
    return (Math.sin(TAU * phase) + 0.6 * Math.sin(TAU * 2 * phase) + 0.3 * Math.sin(TAU * 3 * phase)) * Math.sin(Math.PI * u) ** 0.7
  })
}

const drive = (from: number, to: number, level = 0.9): void =>
  beats(from, to).forEach((at, i) => {
    kick(at, level)
    if (i % 2) clap(at, 0.6)
    hat(at + BEAT / 2, 0.85, true)
    for (const q of [0.25, 0.75]) hat(at + q * BEAT, 0.38)
  })

/** 水の中の、きらきらした刻み。 */
function shimmer(from: number, to: number, notes: readonly number[], level: number): void {
  beats(from, to).forEach((at, i) => {
    for (const q of [0, 0.25, 0.5, 0.75]) {
      const k = i * 4 + q * 4
      pluck(at + q * BEAT, notes[k % notes.length]!, level * (q ? 0.8 : 1), ((k * 3) % 7) / 3.5 - 0.9, 5)
    }
  })
}

// ---- いきなり、大きな魚 ----
impact(0, 0.95)
whale(0, 2.2, 74, 110, 1)
shimmer(0, PC_AT - BEAT, [69, 72, 76, 81, 77, 84, 81, 76], 0.72)
drive(0, PC_AT - BEAT)
whoosh(PC_AT - 0.5, 0.55, 5200, 320, 0.7, 0.2)

// ---- PCの画面: 静かにして、押す音を聞かせる ----
for (const [n, note] of [[0, 77], [1, 72], [1.5, 74]] as const) pluck(PC_AT + n * BEAT, note, 0.8, n % 2 ? 0.4 : -0.3, 3.2)
for (const at of beats(PC_AT, PRESS_AT)) hat(at + BEAT / 2, 0.45)
kick(PC_AT, 0.7)
click(PRESS_AT)
whoosh(PRESS_AT + 0.02, TANK_AT - PRESS_AT + 0.1, 380, 4200, 0.7, 0.9)

// ---- 飛び込む: 1匹、数匹、群れ ----
impact(TANK_AT, 0.55)
const [single, few, school] = LAUNCHES
// 水面の上から落ちてくるので、少し遅れて水に入る
const FALL = 0.13
splash(single.at + FALL, 1, 0.35)
for (let i = 0; i < few.count; i++) splash(few.at + FALL + i * DIVE_GAP, 0.45, 0.1 + dice() * 0.8)
for (let i = 0; i < school.count; i++) {
  const at = school.at + FALL + i * DIVE_GAP
  splash(at, 0.05, dice() * 1.4 - 0.5)
  pluck(at, [69, 72, 74, 76, 79, 81, 84][i % 7]! + (i > 11 ? 12 : 0), 0.55, dice() - 0.4, 5)
}
drive(TANK_AT + BEAT / 2, CLOSE_AT - BEAT / 2, 0.8)

// ---- 閉じると、泡になる: 刻みを抜いて、泡だけを聞かせる ----
whoosh(CLOSE_AT - 0.1, 0.8, 3000, 500, 0.4, 0.2)
function pop(at: number, amount: number, pan: number): void {
  for (let i = 0; i < amount; i++) {
    const p = i / amount
    blub(at + p * 0.75 + dice() * 0.06, 62 + p * 26 + dice() * 7, 1 - p * 0.5, clamp(pan + dice() * 0.8 - 0.4, -1, 1))
  }
}
const [first, second, third] = CLOSINGS
pop(first.at, 16, 0.35)
pluck(first.at, 72, 1, 0.3, 2.6)
for (let i = 0; i < few.count; i++) pop(second.at + i * POP_GAP, 7, 0.5)
pluck(second.at, 77, 1, -0.2, 2.6)
for (let i = 0; i < school.count; i++) {
  pop(third.at + i * POP_GAP, 4, dice() - 0.2)
  if (i % 2 === 0) pluck(third.at + i * POP_GAP, 76 + (i % 7) * 2, 0.6, dice() - 0.5, 5)
}
for (const at of beats(CLOSE_AT, SHOTS[0]!.at - BEAT)) hat(at + BEAT / 2, 0.4)
whoosh(SHOTS[0]!.at - 0.65, 0.68, 320, 6800, 0.8, 0.96)

// ---- 種類や様子ごとの大写し ----
const MOTIFS: Record<ShotName, (at: number) => void> = {
  game: (at) => {
    whale(at, 1.5, 62, 98, 1.3)
    for (const [i, note] of [57, 64, 69].entries()) pluck(at + i * BEAT * 0.5, note, 1, 0.3 - i * 0.3, 2)
  },
  school: (at) => {
    for (let i = 0; i < 16; i++) pluck(at + (i * BEAT) / 8, [81, 84, 86, 89, 88, 84, 86, 81][i % 8]!, 0.62, i / 8 - 1, 8)
  },
  shrimp: (at) => {
    for (const n of [0, 0.25, 0.75, 1, 1.25, 1.5, 1.75]) {
      hat(at + n * BEAT, 0.9)
      pluck(at + n * BEAT, 88 + Math.round(dice() * 8), 0.5, dice() * 1.6 - 0.8, 18, 0.5) // 脚がかちかち鳴る
    }
    for (const n of [0, 1]) pluck(at + n * BEAT, 53, 1.1, 0, 4)
  },
  fast: (at) => {
    whoosh(at, 0.95, 700, 5200, 1, 0.55, -0.4)
    ;[72, 74, 76, 79, 81, 84, 88, 91].forEach((note, i) => pluck(at + (i * BEAT) / 8, note, 0.95, i / 4 - 0.9, 6, 1.2))
  },
  hung: (at) => {
    for (const [i, note] of [64, 61, 58].entries()) pluck(at + i * 0.16, note, 1.1 - i * 0.2, 0.2, 2.2, 0.5)
    // 回転が落ちていくように、下がって止まる
    play([[dry, 0.16], [reverb, 0.2]], at + 0.1, 0.8, 0, (t) => Math.sin(TAU * (330 * t - 170 * t * t)) * clamp(t / 0.02) * clamp((0.8 - t) / 0.5))
  }
}
for (const { at, name } of SHOTS) {
  impact(at, name === 'hung' ? 0.35 : 0.62)
  MOTIFS[name](at)
}
const HUNG_AT = SHOTS.find((s) => s.name === 'hung')!.at
drive(SHOTS[0]!.at, HUNG_AT, 0.95)

// ---- フグ: ふくらむ音のあとに、押す ----
impact(PUFF_AT, 0.6)
play([[dry, 0.17], [reverb, 0.12], [echo, 0.05]], PUFF_AT + 0.12, PUFF_TIME + 0.05, 0.25, (t) => {
  // 風船をふくらませるように、きゅうっと上がる
  const u = t / PUFF_TIME
  const phase = 120 * t + 150 * t * u + Math.sin(t * 34) * 0.35
  return (Math.sin(TAU * phase) + 0.4 * Math.sin(TAU * 2.01 * phase)) * clamp(t / 0.05) * clamp((PUFF_TIME + 0.05 - t) / 0.05) * (0.4 + 0.6 * u)
})
pluck(PUFF_AT + PUFF_TIME + 0.15, 65, 1.5, 0.3, 5, 2.2)
kick(PUFF_AT + PUFF_TIME + 0.15, 0.8)
for (const at of beats(PUFF_AT, WHOLE_AT - BEAT)) hat(at + BEAT / 2, 0.5)
click(PICK_AT)
kick(PICK_AT, 0.85)
for (const [i, note] of [77, 81, 84].entries()) pluck(PICK_AT + i * 0.1, note, 1.1, 0.3, 2.8)
whoosh(WHOLE_AT - 0.95, 0.98, 260, 7000, 0.85, 0.96)

// ---- 水槽の全体 ----
impact(WHOLE_AT, 1)
whale(WHOLE_AT + 0.2, 2.6, 66, 104, 0.9)
;[65, 69, 72, 76, 77, 81, 84, 88].forEach((note, i) => pluck(WHOLE_AT + (i * BEAT) / 4, note, 1, 0.5 - i * 0.13, 3.4, 1.3))
shimmer(WHOLE_AT + BEAT * 2, LOGO_AT - BEAT * 1.5, [81, 77, 84, 81, 88, 84, 89, 84], 0.7)
drive(WHOLE_AT, LOGO_AT - BEAT * 1.5, 0.9)
for (let i = 0; i < 14; i++) blub(WHOLE_AT + 0.5 + dice() * 2.6, 70 + dice() * 22, 0.4, dice() * 1.6 - 0.8)

playEnding()
writeMix(process.argv[2]!, [
  ...beats(0, PC_AT - BEAT),
  ...beats(TANK_AT + BEAT / 2, CLOSE_AT - BEAT / 2),
  ...beats(SHOTS[0]!.at, HUNG_AT),
  ...beats(WHOLE_AT, LOGO_AT - BEAT * 1.5)
])

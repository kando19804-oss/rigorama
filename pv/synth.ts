/** PVの音を作る部品。波形を計算で作るので、曲や音の素材は使っていない。 */
import { writeFileSync } from 'node:fs'
import { BAR, BEAT, LANDING, LOGO_AT, NAME_AT, NAME_GAP, SECONDS } from './clock.ts'

const RATE = 48_000
const TOTAL = SECONDS * RATE
export const TAU = Math.PI * 2

type Stereo = [Float32Array, Float32Array]
const bus = (): Stereo => [new Float32Array(TOTAL), new Float32Array(TOTAL)]
/** キックに合わせて沈む音、沈まない音、響かせる音、やまびこにする音。 */
export const [music, dry, reverb, echo] = [bus(), bus(), bus(), bus()]

/** MIDIの音の高さ(69=ラ)を、周波数にする。 */
export const hz = (note: number): number => 440 * 2 ** ((note - 69) / 12)
export const clamp = (v: number, min = 0, max = 1): number => Math.max(min, Math.min(max, v))

let seed = 1
const noise = (): number => {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
  return seed / 2 ** 31 - 1
}

/** 時刻atから、長さsecondsの音を足す。panは-1が左、1が右。 */
export function play(
  to: readonly [Stereo, number][],
  at: number,
  seconds: number,
  pan: number,
  wave: (t: number) => number
): void {
  const start = Math.round(at * RATE)
  const end = Math.min(TOTAL, start + Math.round(seconds * RATE))
  const left = Math.cos(((pan + 1) * Math.PI) / 4)
  const right = Math.sin(((pan + 1) * Math.PI) / 4)
  for (let i = Math.max(0, start); i < end; i++) {
    const v = wave((i - start) / RATE)
    for (const [[l, r], amount] of to) {
      l[i]! += v * left * amount
      r[i]! += v * right * amount
    }
  }
}

/** 低い音だけ、または高い音だけを通す(状態変数フィルター)。 */
function filter(resonance = 0.7): (v: number, cutoff: number) => { low: number; band: number; high: number } {
  let [a, b] = [0, 0]
  const k = 1 / resonance
  return (v, cutoff) => {
    const g = Math.tan((Math.PI * Math.min(cutoff, 20_000)) / RATE)
    const h = 1 / (1 + g * (g + k))
    const band = h * (a + g * (v - b))
    const low = b + g * band
    a = 2 * band - a
    b = 2 * low - b
    return { low, band, high: v - k * band - low }
  }
}

/** 角の取れたのこぎり波。折り返しの雑音が出ないように、つなぎ目をならす。 */
function saw(frequency: number, phase: number): () => number {
  const step = frequency / RATE
  let p = phase
  return () => {
    p += step
    if (p >= 1) p -= 1
    let v = 2 * p - 1
    if (p < step) v -= -((p / step - 1) ** 2)
    else if (p > 1 - step) v -= ((p - 1) / step + 1) ** 2
    return v
  }
}

export interface Chord {
  at: number
  bars: number
  root: number
  notes: readonly number[]
  /** 音の明るさ(ヘルツ)。始まりから終わりへ変わる。 */
  tone: readonly [number, number]
  level: number
  /** ゆっくり立ち上がるか。 */
  slow?: boolean
  /** 低音の強さ。 */
  bass?: number
}

const LOGO_BAR = LOGO_AT / BAR

/** 曲。ロゴの小節の和音は、そのまま消えていく。 */
export function playChords(chords: readonly Chord[]): void {
  for (const { at, bars, root, notes, tone, level, slow, bass = 0.18 } of chords) {
    const seconds = bars * BAR
    const last = at === LOGO_BAR
    const release = last ? 0.01 : 0.35
    const envelope = (t: number): number =>
      clamp(t / (slow ? 0.5 : 0.03)) *
      (last ? Math.exp(-t * 0.42) * clamp((seconds - t) / 0.9) : clamp((seconds + release - t) / release))
    notes.forEach((note, i) => {
      for (const side of [-1, 1]) {
        const wave = [saw(hz(note) * (1 + side * 0.0028), (i * 0.37 + side * 0.11 + 1) % 1), saw(hz(note) * (1 + side * 0.0009), (i * 0.61 + 0.3) % 1)]
        const pass = filter(0.75)
        play([[music, 0.026 * level], [reverb, 0.013 * level]], at * BAR, seconds + release, side * 0.75, (t) => {
          const cutoff = tone[0] * (tone[1] / tone[0]) ** clamp(t / seconds)
          return pass.call(null, wave[0]!() + wave[1]!(), cutoff).low * envelope(t)
        })
      }
    })
    // 低音
    const pass = filter(0.8)
    const wave = saw(hz(root), 0.2)
    play([[music, last ? 0.16 : bass * level]], at * BAR, seconds + 0.05, 0, (t) => {
      const shape = clamp(t / 0.012) * clamp((seconds + 0.05 - t) / 0.05) * (last ? Math.exp(-t * 0.5) : 1)
      return (Math.sin(TAU * hz(root) * t) + pass(wave(), 190 + tone[1] * 0.05).low * 0.7) * shape
    })
  }
}

export function kick(at: number, level: number): void {
  play([[dry, 0.62 * level]], at, 0.42, 0, (t) => {
    const phase = 47 * t + (118 / 34) * (1 - Math.exp(-34 * t))
    return Math.sin(TAU * phase) * Math.exp(-t * 8.5) + noise() * Math.exp(-t * 420) * 0.25
  })
}

export function hat(at: number, level: number, open = false): void {
  const pass = filter(0.9)
  play([[dry, 0.15 * level]], at, open ? 0.24 : 0.06, 0.25, (t) => pass(noise(), 8200).high * Math.exp(-t * (open ? 17 : 85)))
}

export function clap(at: number, level: number): void {
  const pass = filter(1.4)
  play([[dry, 0.26 * level], [reverb, 0.1 * level]], at, 0.3, -0.08, (t) => {
    const hands = t < 0.024 ? 1 - ((t * 125) % 1) * 0.7 : Math.exp(-(t - 0.024) * 21)
    return pass(noise(), 1750).band * hands
  })
}

/** 鈴のような、はじく音。 */
export function pluck(at: number, note: number, level: number, pan: number, decay = 5, bright = 1): void {
  const f = hz(note)
  play([[dry, 0.13 * level], [reverb, 0.075 * level], [echo, 0.06 * level]], at, 7 / decay, pan, (t) => {
    const ring = Math.sin(TAU * f * 2.005 * t) * Math.exp(-t * decay * 2.6) * 1.5 * bright
    return Math.sin(TAU * f * t + ring) * Math.exp(-t * decay) * clamp(t / 0.002)
  })
}

/** 風のような音。高さが、始めから終わりへ変わる。 */
export function whoosh(at: number, seconds: number, from: number, to: number, level: number, peak: number, pan = 0): void {
  for (const side of [-1, 1]) {
    const pass = filter(1.6)
    play([[dry, 0.2 * level], [reverb, 0.09 * level]], at, seconds, clamp(pan + side * 0.6, -1, 1), (t) => {
      const u = t / seconds
      const shape = u < peak ? (u / peak) ** 2.2 : ((1 - u) / (1 - peak)) ** 1.6
      return pass(noise(), from * (to / from) ** u).band * shape
    })
  }
}

/** 場面が開くときの、低くて大きい音。 */
export function impact(at: number, level: number): void {
  play([[dry, 0.62 * level], [reverb, 0.05 * level]], at, 1.8, 0, (t) => {
    const phase = 34 * t + (52 / 9) * (1 - Math.exp(-9 * t))
    return Math.sin(TAU * phase) * Math.exp(-t * 2.6)
  })
  const pass = filter(0.7)
  play([[dry, 0.16 * level], [reverb, 0.24 * level]], at, 0.9, 0, (t) =>
    pass(noise(), 5200 * Math.exp(-t * 4) + 300).low * Math.exp(-t * 5.5)
  )
}

export const beats = (from: number, to: number): number[] =>
  Array.from({ length: Math.round((to - from) / BEAT) }, (_, i) => from + i * BEAT)

/** 名前: 読みがなの4文字に、4つの音。 */
export function playEnding(): void {
  whoosh(LOGO_AT - 0.75, 0.77, 260, 7200, 0.95, 0.96)
  impact(LOGO_AT, 1)
  pluck(LOGO_AT, 77, 0.8, 0, 1.6)
  ;[72, 77, 79, 84].forEach((note, i) => {
    const at = NAME_AT + i * NAME_GAP + LANDING // 2つの言葉がぶつかる瞬間から
    pluck(at, note, 1.5, -0.45 + i * 0.3, i === 3 ? 1.3 : 2.4)
    pluck(at, note - 12, 0.7, -0.45 + i * 0.3, 2.4)
  })
  kick(NAME_AT + LANDING, 0.9)
  whoosh(NAME_AT - 0.42, 0.6, 500, 5200, 0.5, 0.96)
  kick(NAME_AT + NAME_GAP * 3 + LANDING, 0.75)
}

/** 響きを足して混ぜ、WAVに書く。kicksのたびに、曲を沈ませる。 */
export function writeMix(path: string, kicks: readonly number[]): void {
  /** 付点8分ずつ、左右に跳ね返るやまびこ。 */
  {
    const delay = Math.round(BEAT * 0.75 * RATE)
    const [l, r] = echo
    for (let i = delay; i < TOTAL; i++) {
      const [a, b] = [l[i - delay]!, r[i - delay]!]
      l[i]! += b * 0.44
      r[i]! += a * 0.44
    }
  }

  /** 部屋の響き。長さの違う遅れを混ぜ合わせ、回るたびに高い音を減らす。 */
  const wet = bus()
  {
    const lengths = [1687, 1949, 2297, 2621, 3049, 3511, 4019, 4583]
    const lines = lengths.map((n) => new Float32Array(n))
    const lows = lengths.map(() => 0)
    const decay = lengths.map((n) => 10 ** ((-3 * n) / (2.7 * RATE)))
    const out = new Float32Array(8)
    for (let i = 0; i < TOTAL; i++) {
      let sum = 0
      for (let k = 0; k < 8; k++) {
        const v = lines[k]![i % lengths[k]!]!
        lows[k] = lows[k]! + (v - lows[k]!) * 0.52
        out[k] = lows[k]! * decay[k]!
        sum += out[k]!
      }
      const [inL, inR] = [reverb[0][i]! + echo[0][i]! * 0.35, reverb[1][i]! + echo[1][i]! * 0.35]
      for (let k = 0; k < 8; k++) lines[k]![i % lengths[k]!] = (k % 2 ? inR : inL) + out[k]! - sum / 4
      wet[0][i] = (out[0]! + out[2]! - out[4]! + out[6]!) * 0.62
      wet[1][i] = (out[1]! - out[3]! + out[5]! + out[7]!) * 0.62
    }
  }

  /** キックのたびに、曲を沈ませる深さ。 */
  const duck = new Float32Array(TOTAL).fill(1)
  for (const at of kicks) {
    const start = Math.round(at * RATE)
    for (let i = 0; i < 0.34 * RATE && start + i < TOTAL; i++) {
      const t = i / RATE
      duck[start + i] = Math.min(duck[start + i]!, 1 - 0.62 * Math.min(1, t / 0.006) * (1 - t / 0.34) ** 1.6)
    }
  }

  const mixed = bus()
  let peak = 0
  for (const side of [0, 1]) {
    const cut = filter(0.7)
    const air = filter(0.6)
    for (let i = 0; i < TOTAL; i++) {
      const v = music[side]![i]! * duck[i]! + dry[side]![i]! + echo[side]![i]! * 0.8 + wet[side]![i]! * (0.55 + 0.45 * duck[i]!)
      const fade = clamp((TOTAL - i) / (0.5 * RATE)) * clamp(i / 96)
      // 小さなスピーカーで濁る低すぎる音を切り、大きすぎるところは丸める
      mixed[side]![i] = Math.tanh((cut(v, 30).high + air(v, 2600).high * 0.7) * 1.3) * fade
      peak = Math.max(peak, Math.abs(mixed[side]![i]!))
    }
  }

  const wav = Buffer.alloc(44 + TOTAL * 4)
  wav.write('RIFF', 0)
  wav.writeUInt32LE(36 + TOTAL * 4, 4)
  wav.write('WAVEfmt ', 8)
  wav.writeUInt32LE(16, 16)
  wav.writeUInt16LE(1, 20)
  wav.writeUInt16LE(2, 22)
  wav.writeUInt32LE(RATE, 24)
  wav.writeUInt32LE(RATE * 4, 28)
  wav.writeUInt16LE(4, 32)
  wav.writeUInt16LE(16, 34)
  wav.write('data', 36)
  wav.writeUInt32LE(TOTAL * 4, 40)
  for (let i = 0; i < TOTAL; i++) {
    for (const side of [0, 1]) wav.writeInt16LE(Math.round((mixed[side]![i]! / peak) * 0.9 * 32767), 44 + i * 4 + side * 2)
  }
  writeFileSync(path, wav)
  console.log(`音 ${SECONDS}秒 山 ${peak.toFixed(2)}`)
}

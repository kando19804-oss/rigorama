import type { Creature, ProcessStatus } from '../../../shared/processes'
import { clamp, type Rgb } from '../color'
import type { Worry } from './worry'

/** 名前から決まる姿。起動し直しても変わらない。 */
export interface Look {
  color: Rgb
  /** 体の高さの半分。長さに対する割合。 */
  girth: number
  /** 尾びれの形。0=二股、1=丸い、2=深い二股。 */
  tail: 0 | 1 | 2
  /** 背びれの形。0=短い、1=高い、2=長い。 */
  dorsal: 0 | 1 | 2
  stripes: number
  /** ふだん泳ぐ高さ(0〜1)。 */
  level: number
  /** 群れが初めにいる、左右の位置(-1〜1)。 */
  side: number
}

/** 実行ファイルの名前が同じプロセスの集まり。 */
export interface App {
  key: string
  name: string
  kind: Creature
  look: Look
  /** 動いているプロセスの数と、その合計。 */
  count: number
  memory: number
  /** 1コアを使い切ると100。まだ測れなければnull。 */
  cpu: number | null
  /** CPUを使い続けている、知らせの回数。1秒に1回届く。 */
  busyFor: number
  /** 群れの忙しさ(0〜1)。 */
  activity: number
  /** 泳いでいる魚。エビなら空。 */
  fish: Fish[]
  /** 群れの、見えない先頭。1匹だけならnull。 */
  guide: Swimmer | null
}

/** 水の中を泳ぐもの。 */
export interface Swimmer {
  x: number
  y: number
  z: number
  /** 向き。0なら右、πなら左、π/2なら奥。 */
  yaw: number
  pitch: number
  /** 向きが変わる速さ。体の曲がりにもなる。 */
  turn: number
  speed: number
  /** 休んで漂っているか。moodが0になると替わる。 */
  resting: boolean
  mood: number
  goal: { x: number; y: number; z: number } | null
  /** 1匹ごとの癖(0〜1)。 */
  own: number
}

interface Inhabitant extends Swimmer {
  key: string
  app: App
  /** この1匹が表すプロセス。 */
  members: ProcessStatus[]
  memory: number
  cpu: number | null
  /** CPUの使い方(0〜1)。急には変えない。 */
  activity: number
  length: number
  goalLength: number
  /** 尾びれや脚の、動きの進み具合。 */
  phase: number
  fade: number
  /** 要注意の理由。なければnull。 */
  worry: Worry | null
  /** オレンジの光の強さと、固まって色が抜けた度合い(0〜1)。急には変えない。 */
  alarm: number
  chill: number
}

export interface Fish extends Inhabitant {
  type: 'fish'
  /** 尾を振る幅。 */
  beat: number
  /** メモリが増え続けて、フグのようにふくらんだ度合い(0〜1)。 */
  puff: number
  /** ほかの魚から離れる速さ。 */
  push: { x: number; y: number; z: number }
  /** 群れの中の位置。 */
  slot: { x: number; y: number; z: number }
  /** 飛び込む動きの残り(秒)と、飛び込むまでの順番待ち(秒)。 */
  diving: number
  waiting: number
}

export interface Shrimp extends Inhabitant {
  type: 'shrimp'
  /** 歩く向きと、描く向き。振り向く間は、間の値になる。 */
  side: 1 | -1
  face: number
  /** 底から泳ぎ出している度合い(0〜1)。 */
  rise: number
  walking: boolean
  /** 驚いて跳ねる勢い。 */
  flick: number
}

export type Dweller = Fish | Shrimp

/** この使い方を続けているアプリを、働き続けていると見なす。1コアの半分。 */
export const BUSY_CPU = 50
/** 続けて届いた回数がこれを超えたら、名札を付ける。およそ3秒。 */
export const BUSY_COUNT = 3

const MB = 2 ** 20
/** 差が極端なので、3MBから9GBまでを対数で縮める。 */
const memoryShare = (bytes: number): number =>
  clamp(Math.log(Math.max(1, bytes / MB) / 3) / Math.log(3000))

/** 体の長さ。小さくても見え、大きくても画面をふさがないようにする。 */
export function lengthOf(kind: Creature, memory: number): number {
  const share = memoryShare(memory)
  if (kind === 'small') return 0.5 + 0.55 * share
  if (kind === 'big') return 3 + 3.1 * share
  return kind === 'shrimp' ? 0.42 + 0.3 * share : 0.5 + 2.35 * share ** 1.55
}

/** 泳ぐ速さの元(0〜1)。PC全体に対する割合では決めない。1コアを使い切れば、はっきり速く見える。 */
export const activityOf = (cpu: number | null): number =>
  cpu === null || cpu <= 0 ? 0 : 1 - Math.exp(-((cpu / 45) ** 0.7))

function hash(text: string): number {
  let h = 2166136261
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619)
  h = Math.imul(h ^ (h >>> 13), 1540483477)
  return (h ^ (h >>> 15)) >>> 0
}

function fromHsl(hue: number, saturation: number, lightness: number): Rgb {
  const channel = (n: number): number => {
    const k = (n + hue / 30) % 12
    return 255 * (lightness - saturation * Math.min(lightness, 1 - lightness) * Math.max(-1, Math.min(k - 3, 9 - k, 1)))
  }
  return [channel(0), channel(8), channel(4)]
}

export function lookOf(name: string, kind: Creature): Look {
  const key = name.toLowerCase()
  const h = hash(key)
  const third = (shift: number): 0 | 1 | 2 => ((h >>> shift) % 3) as 0 | 1 | 2
  return {
    // 赤とオレンジは、警告とボタンに使っているので避ける
    color: fromHsl(50 + (h % 2880) / 10, 0.74 + ((h >>> 12) % 20) / 100, 0.66 + ((h >>> 17) % 9) / 100),
    girth: kind === 'small' ? 0.085 : kind === 'big' ? 0.125 : 0.125 + ((h >>> 4) % 100) / 1000,
    tail: third(7),
    dorsal: third(9),
    stripes: kind === 'fish' ? [0, 0, 3, 4, 5][(h >>> 15) % 5]! : 0,
    level: ((h >>> 20) % 100) / 100,
    side: (hash(`${key}/`) % 1000) / 500 - 1
  }
}

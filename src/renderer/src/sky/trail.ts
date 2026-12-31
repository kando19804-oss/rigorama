import type { App } from '../tank/creature'

/** 空は、本物と同じく、1時間に15度回る。 */
export const TURN = Math.PI / 12
/** 見せる長さの上限(時間)。ちょうど1周になる。 */
export const DAY = 24
/** くっきり描く数。メモリの多いものと、後から始めたものも合わせた上限。 */
const CLEAR = 12
export const MAX_CLEAR = 20
/** サインインからこれだけたってから始まったものを、後から始めたものとする(時間)。Windowsと一緒に始まるものは、数分遅れる。 */
const LATE = 5 / 60

/** 巻き戻し、間、早送りにかける時間(秒)。 */
export const REWIND = 1.6
export const PAUSE = 0.5
export const PLAY = 11

/** 線を引くアプリ。押したときのまま変えない。 */
export interface TrailLine {
  key: string
  app: App
  /** 動いている長さ(時間)。見せる長さを上限にする。 */
  hours: number
  /** 後から始めたか。始めた時刻を添える。 */
  late: boolean
  /** くっきり描くか。 */
  clear: boolean
  /** 線の太さを決める、メモリ(バイト)。 */
  memory: number
}

export interface Trail {
  /** 押した時刻。 */
  now: Date
  /** 見せる長さ(時間)と、サインインしてからの長さ(時間)。 */
  span: number
  signedIn: number
  lines: TrailLine[]
}

/** 線を引く候補。ageは、動いている長さ(秒)。読めなければnull。 */
export interface TrailSource {
  key: string
  app: App
  age: number | null
}

/** 今動いているアプリから、軌跡を作る。長さを読めないものには、線を引かない。signedInの単位は秒。 */
export function planTrail(sources: readonly TrailSource[], signedIn: number | null, heavy: number, now: Date): Trail {
  const known = sources.flatMap(({ key, app, age }) => (age === null ? [] : [{ key, app, age: age / 3600 }]))
  // サインインの時刻を読めなければ、いちばん長く動いているアプリに合わせる
  const since = signedIn === null ? Math.max(0, ...known.map(({ age }) => age)) : signedIn / 3600
  const span = Math.min(DAY, since)
  const all = known
    .map(({ key, app, age }) => ({
      ...{ key, app, memory: app.memory, clear: false },
      ...{ hours: Math.min(span, age), late: age < Math.min(DAY, since - LATE) }
    }))
    .sort((a, b) => b.memory - a.memory || (a.key < b.key ? -1 : 1))
  const chosen = [...all.slice(0, CLEAR), ...all.slice(CLEAR).filter((line) => line.late && line.memory > heavy)]
  for (const line of chosen.slice(0, MAX_CLEAR)) line.clear = true
  return { now, span, signedIn: since, lines: all }
}

export type Stage = 'rewind' | 'play' | 'photo'

/** 押してからの時間(秒)に、何時間前の空を見せるか。 */
export function showingAt(time: number, span: number): { stage: Stage; ago: number } {
  if (time < REWIND) {
    const t = time / REWIND
    return { stage: 'rewind', ago: span * t * t * (3 - 2 * t) }
  }
  const t = Math.max(0, (time - REWIND - PAUSE) / PLAY)
  return t < 1 ? { stage: 'play', ago: span * (1 - eased(t)) } : { stage: 'photo', ago: 0 }
}

/** 始めと終わりをゆっくりにする。サインインの直後に多くが始まるので、始めは特にゆっくりにする。 */
const eased = (t: number): number => (t < 0.5 ? 2.1 * t * t : 1 - 0.475 * ((1 - t) / 0.5) ** 1.9)

/** ago時間前の時刻。「9:05」の形。 */
export function clockText(now: Date, ago: number): string {
  const at = new Date(now.getTime() - ago * 3600_000)
  return `${at.getHours()}:${String(at.getMinutes()).padStart(2, '0')}`
}

/** 「3日と4時間」「7時間12分」「8分」の形。 */
export function spanText(hours: number): string {
  const minutes = Math.floor(hours * 60 + 1e-6)
  const [h, m] = [Math.floor(minutes / 60), minutes % 60]
  if (h >= DAY) return `${Math.floor(h / DAY)}日${h % DAY ? `と${h % DAY}時間` : ''}`
  return h ? `${h}時間${m ? `${m}分` : ''}` : `${m}分`
}

/** 輪の大きさを、間がgap以上になるまで、少しずつずらす。並びの順は変えない。 */
export function separate(rings: readonly number[], gap: number): number[] {
  const order = rings.map((ring, i) => ({ ring, i })).sort((a, b) => a.ring - b.ring || a.i - b.i)
  // 押し合うものをまとめて、まとまりの真ん中を動かさずに、等しく広げる
  const groups: { sum: number; members: number[] }[] = []
  const startOf = ({ sum, members }: { sum: number; members: number[] }): number =>
    sum / members.length - ((members.length - 1) * gap) / 2
  for (const { ring, i } of order) {
    let last = { sum: ring, members: [i] }
    for (let before = groups.at(-1); before && startOf(before) + before.members.length * gap > startOf(last); before = groups.at(-1)) {
      groups.pop()
      last = { sum: before.sum + last.sum, members: [...before.members, ...last.members] }
    }
    groups.push(last)
  }
  const result = [...rings]
  for (const group of groups) {
    const start = Math.max(gap, startOf(group))
    group.members.forEach((i, n) => (result[i] = start + n * gap))
  }
  return result
}

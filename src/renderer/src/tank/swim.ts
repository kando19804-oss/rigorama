import type { Creature } from '../../../shared/processes'
import { clamp } from '../color'
import type { Bubbles } from './bubbles'
import { activityOf, BUSY_COUNT, type App, type Dweller, type Fish, type Shrimp, type Swimmer } from './creature'
import { approach, between, type Random } from './dice'
import { DEPTH, SURFACE, type TankSpace } from './space'

/** 動きの計算に使う、周りのもの。 */
export interface Tank {
  space: TankSpace
  water: Bubbles
  random: Random
  /** 水槽を開いてからの時間(秒)。 */
  time: number
}

/** 1コアを使い切ったあたりの速さ(1秒あたり)。 */
const PACE: Record<Creature, number> = { small: 4.2, big: 2.4, fish: 6, shrimp: 4.2 }
/** 休んでいる間に漂う速さと、ふだんの速さ。 */
const DRIFT = 0.07
const CRUISE = 0.42
/** 魚が動いてよい高さ。 */
const LOWEST = 1.2
const HIGHEST = 8.9
/** ゲームの魚は大きいので、手前だけを泳がせる。 */
const BIG_DEPTH = 4.5
/** これより忙しければ、休まない。 */
const AWAKE = 0.1
const MAX_SPEED = 7
/** 近くの魚を探す、升目の大きさ。 */
const CELL = 2

/** 飛び込む速さと、水平になるまでの時間(秒)。 */
export const DIVE_SPEED = 7.5
export const DIVE_TIME = 1.7

/** 近いほうの回り方で、向きの差を求める(-π〜π)。 */
const turnBetween = (from: number, to: number): number => Math.atan2(Math.sin(to - from), Math.cos(to - from))

/** 曲がりながら、目標へ向かう。 */
function steer(s: Swimmer, goal: { x: number; y: number; z: number }, rate: number, seconds: number): void {
  const [dx, dy, dz] = [goal.x - s.x, goal.y - s.y, goal.z - s.z]
  const turn = clamp(turnBetween(s.yaw, Math.atan2(dz, dx)) * 2.2, -rate, rate)
  s.turn = approach(s.turn, turn, 4.5, seconds)
  s.yaw += s.turn * seconds
  s.pitch = approach(s.pitch, clamp(Math.atan2(dy, Math.hypot(dx, dz) + 0.6), -0.55, 0.55), 1.8, seconds)
}

/** 休んでいる間は、横を向いて漂う。 */
function drift(s: Swimmer, seconds: number): void {
  const lean = s.own * 0.7 - 0.35
  const goal = Math.cos(s.yaw) >= 0 ? lean : Math.PI - lean
  s.turn = approach(s.turn, clamp(turnBetween(s.yaw, goal) * 0.8, -0.35, 0.35), 2, seconds)
  s.yaw += s.turn * seconds
  s.pitch = approach(s.pitch, 0, 1, seconds)
}

function advance(s: Swimmer, seconds: number): void {
  const flat = Math.cos(s.pitch) * s.speed * seconds
  s.x += Math.cos(s.yaw) * flat
  s.z += Math.sin(s.yaw) * flat
  s.y += Math.sin(s.pitch) * s.speed * seconds
}

interface Habit {
  kind: Creature
  length: number
  /** ふだん泳ぐ高さ。 */
  level: number
  activity: number
  /** いちばん忙しいときの速さ。 */
  pace: number
}

/** 休んだり、反対側へ泳いだりを繰り返す。出したい速さを返す。 */
function wander(
  s: Swimmer,
  { kind, length, level, activity, pace }: Habit,
  { space, random }: Tank,
  seconds: number
): number {
  s.mood -= seconds
  if (s.mood < 0) {
    s.resting = !s.resting
    s.mood = s.resting ? between(random, 6, 17) : between(random, 4, 9)
  }
  const big = kind === 'big'
  if (!s.goal || Math.hypot(s.goal.x - s.x, s.goal.z - s.z) < 1 + length * 0.5) {
    const z = clamp(s.z + between(random, -4.5, 4.5), 0.5, big ? BIG_DEPTH : DEPTH - 0.5)
    const x = (s.x > 0 ? -1 : 1) * between(random, 0.45, 0.99) * space.reach(z, length)
    s.goal = { x, y: clamp(level + between(random, -1.4, 1.4), LOWEST, HIGHEST), z }
  }
  if (s.resting && activity < AWAKE) {
    drift(s, seconds)
    return DRIFT
  }
  steer(s, s.goal, big ? 0.55 + activity * 0.5 : 0.8 + activity * 2.6, seconds)
  return CRUISE + activity * pace
}

const levelOf = (app: App): number => 1.4 + app.look.level * 7.4
const guideLevelOf = (app: App): number => 1.9 + app.look.level * 6.4
/** 群れの広がり。数が増えるほど広いが、差は縮める。 */
const spreadOf = (app: App): number => Math.cbrt(app.fish.length)

export function newGuide(app: App, { space, random }: Tank): Swimmer {
  const z = between(random, 1.5, DEPTH - 2.5)
  return {
    x: app.look.side * 0.86 * space.reach(z),
    y: clamp(guideLevelOf(app), 1.9, 8.3),
    z,
    yaw: random() < 0.5 ? 0 : Math.PI,
    pitch: 0,
    turn: 0,
    speed: 0.3,
    resting: random() < 0.5,
    mood: between(random, 2, 12),
    goal: null,
    own: app.look.level
  }
}

/** 群れの、見えない先頭を動かす。 */
export function lead(app: App, tank: Tank, seconds: number): void {
  const busiest = app.fish.reduce((most, f) => Math.max(most, f.activity), 0)
  app.activity = approach(app.activity, busiest * (app.kind === 'small' ? 0.75 : 0.55), 1.5, seconds)
  const { guide } = app
  if (!guide) return
  const length = spreadOf(app)
  const { kind, activity } = app
  const wish = wander(guide, { kind, length, level: guideLevelOf(app), activity, pace: PACE[kind] * 0.8 }, tank, seconds)
  guide.speed = approach(guide.speed, wish, 1.2, seconds)
  advance(guide, seconds)
  const reach = tank.space.reach(guide.z, length * 1.4)
  guide.x = clamp(guide.x, -reach, reach)
  guide.y = clamp(guide.y, 1.6, 8.4)
  guide.z = clamp(guide.z, 1, DEPTH - 1)
}

/** 群れの中の自分の位置へ、先頭と同じ向きで泳ぐ。出したい速さを返す。 */
function follow(f: Fish, guide: Swimmer, seconds: number): number {
  const spread = spreadOf(f.app)
  const radius = spread * (f.app.kind === 'small' ? 1.02 : 1.35) * (0.55 + f.goalLength * 0.45)
  const x = guide.x + f.slot.x * radius
  const y = clamp(guide.y + f.slot.y * radius * 0.42, 1.3, HIGHEST)
  const z = clamp(guide.z + f.slot.z * radius * 0.8, 0.3, DEPTH - 0.3)
  const [ahead, deep] = [Math.cos(guide.yaw), Math.sin(guide.yaw)]
  const away = Math.hypot(x - f.x, y - f.y, z - f.z)
  if (guide.resting && f.app.activity < AWAKE && away < radius * 0.9 + 0.6) {
    drift(f, seconds)
    return DRIFT
  }
  const view = 2.4 + spread * 0.5
  steer(f, { x: x + ahead * view, y, z: z + deep * view }, 1.3 + f.activity * 2.6, seconds)
  const behind = (x - f.x) * ahead + (z - f.z) * deep
  const pace = guide.speed * (1 + 0.4 * clamp(behind, -1.4, 2.4)) + (away > radius + 1 ? 0.5 : 0)
  return clamp(pace, 0.12, MAX_SPEED) + f.activity * PACE[f.app.kind] * 0.35
}

function dive(f: Fish, { water, random }: Tank, seconds: number): boolean {
  const above = f.y > SURFACE
  f.diving -= seconds
  advance(f, seconds)
  if (f.y >= SURFACE) return false
  f.speed = approach(f.speed, 0.9, 1.9, seconds)
  f.pitch = approach(f.pitch, 0, f.y < 4 ? 3.2 : 1.3, seconds)
  if (random() < seconds * 26) water.add(f.x + between(random, -0.2, 0.2), f.y, f.z, between(random, 0.03, 0.09))
  return above
}

/** これだけ増えたら、いちばんふくらむ(バイト)。 */
const FULL = 900 * 2 ** 20

/** 要注意の姿の、行き着く先。 */
export const moodOf = ({ worry }: Dweller): { alarm: number; chill: number; puff: number } => ({
  alarm: worry ? 1 : 0,
  chill: worry?.kind === 'hung' ? 1 : 0,
  puff: worry?.kind === 'memory' ? clamp(worry.grown / FULL) : 0
})

function fret(d: Dweller, seconds: number): void {
  const mood = moodOf(d)
  d.alarm = approach(d.alarm, mood.alarm, 1.6, seconds)
  d.chill = approach(d.chill, mood.chill, 1.5, seconds)
  if (d.type === 'fish') d.puff = approach(d.puff, mood.puff, 0.8, seconds)
}

/** 1匹を動かす。水面を通り抜けた瞬間だけ、trueを返す。 */
export function swim(f: Fish, tank: Tank, seconds: number): boolean {
  if (f.waiting > 0) {
    f.waiting -= seconds
    return false
  }
  const { space, water, random, time } = tank
  const { app } = f
  const length = f.length * space.fit
  f.fade = Math.min(1, f.fade + seconds / 1.2)
  f.activity = approach(f.activity, activityOf(f.cpu), 1.4, seconds)
  f.length = approach(f.length, f.goalLength, 0.9, seconds)
  fret(f, seconds)
  const loose = 1 - f.chill // 固まったものは、流されもしない

  let entered = false
  if (f.diving > 0) entered = dive(f, tank, seconds)
  else {
    const { kind } = app
    const own = { kind, length: f.length, level: levelOf(app), activity: f.activity, pace: PACE[kind] }
    const { yaw } = f
    const wish = app.guide ? follow(f, app.guide, seconds) : wander(f, own, tank, seconds)
    f.yaw = yaw + (f.yaw - yaw) * loose
    const habit = (kind === 'big' ? 1 : 0.9 + 0.2 * f.own) * (1 - f.puff * 0.75) * loose
    f.speed = approach(f.speed, wish * habit, f.activity > 0.3 ? 2.6 : 1.1, seconds)
    f.turn *= loose
    f.pitch = approach(f.pitch, -0.24, f.chill, seconds)
    advance(f, seconds)
  }

  f.x += f.push.x * loose * seconds
  f.z += f.push.z * loose * seconds
  f.y += f.push.y * loose * seconds
  if (f.diving <= 0) f.y += Math.sin(time * 0.7 + f.own * 20) * 0.05 * loose * seconds
  f.z = clamp(f.z, 0.15, DEPTH)
  const reach = space.reach(f.z, length)
  if (Math.abs(f.x) >= reach && f.goal && f.goal.x * f.x > 0) f.goal = null // 端に着いたら、引き返す
  f.x = clamp(f.x, -reach, reach)
  if (f.diving <= 0) f.y = clamp(f.y, 0.9 + length * 0.12, SURFACE - 0.5 - length * 0.1)

  // 尾びれの速さと振る幅は、泳ぐ速さで決まる
  const strides = f.speed / length
  f.phase += seconds * Math.min(27, 1.7 + strides * 4.6) * loose
  f.beat = approach(f.beat, 0.13 + 0.5 * clamp(strides / 2.6) + (f.diving > 0 ? 0.15 : 0), 2.5, seconds)
  if (f.activity > 0.6 && f.diving <= 0 && random() < seconds * 5) {
    water.add(f.x - Math.cos(f.yaw) * length * 0.5, f.y, f.z, between(random, 0.02, 0.05))
  }
  return entered
}

/** 端より外のものを、中に散らばるように折り返す。端に寄せると、1か所に固まる。 */
export const foldInto = (x: number, reach: number): number => x - reach * 2 * Math.round(x / (reach * 2))

/** エビは底を歩く。働き続けたら、底から泳ぎ出す。 */
export function crawl(s: Shrimp, tank: Tank, seconds: number): void {
  const { space, water, random } = tank
  const busy = s.app.busyFor > BUSY_COUNT
  const loose = 1 - s.chill // 固まったものは、泳いでいる途中でも、その場で止まる
  s.fade = Math.min(1, s.fade + seconds / 1.5)
  fret(s, seconds)
  s.activity = approach(s.activity, activityOf(s.cpu), 1.4, seconds)
  s.length = approach(s.length, s.goalLength, 0.9, seconds)
  s.rise = approach(s.rise, busy ? 1 : 0, (busy ? 0.7 : 0.9) * loose, seconds)
  if (s.rise < 0.01) s.rise = 0
  s.flick = Math.max(0, s.flick - seconds * 2.2)

  if (s.rise > 0.05) {
    const { kind } = s.app
    const own = { kind, length: 1, level: 5.2, activity: Math.max(0.12, s.activity), pace: PACE[kind] }
    const { yaw } = s
    s.speed = approach(s.speed, wander(s, own, tank, seconds) * s.rise * loose, 1.6 + s.chill * 4, seconds)
    s.yaw = yaw + (s.yaw - yaw) * loose
    advance(s, seconds)
    s.y = busy ? clamp(s.y, 0.1, 8.6) : approach(s.y, 0, 1.1 * loose, seconds)
    s.side = Math.cos(s.yaw) >= 0 ? 1 : -1
    if (random() < seconds * 5 * s.activity) water.add(s.x, s.y, s.z, between(random, 0.02, 0.05))
  } else walk(s, random, seconds)

  s.z = clamp(s.z, 0.2, DEPTH)
  const reach = space.reach(s.z)
  if (Math.abs(s.x) > reach + 0.3) s.x = foldInto(s.x, reach) // 窓が狭くなった
  if (Math.abs(s.x) > reach) {
    s.x = clamp(s.x, -reach, reach)
    if (s.rise <= 0.05) s.side = s.x > 0 ? -1 : 1
  }
  s.face = approach(s.face, s.side, 6, seconds)
  s.phase += seconds * (1.2 + s.speed * 13 + s.rise * 14) * loose
}

function walk(s: Shrimp, random: Random, seconds: number): void {
  s.y = approach(s.y, 0, 3, seconds)
  s.yaw = s.side > 0 ? 0 : Math.PI
  s.pitch = s.turn = 0
  if (s.chill < 0.5) s.mood -= seconds
  if (s.mood < 0) {
    s.walking = !s.walking
    s.mood = s.walking ? between(random, 1, 3.5) : between(random, 9, 34)
    if (random() < 0.35) s.side = s.side > 0 ? -1 : 1
  }
  const wish = s.activity > 0.05 ? 0.25 + s.activity * 1.7 : s.walking ? 0.16 : 0
  s.speed = approach(s.speed, wish * (1 - s.chill), 3, seconds)
  s.x += s.side * (s.speed - s.flick * 5) * seconds
}

/** 近すぎる魚から離れる。近くの升目だけを見るので、数が増えても急には重くならない。 */
export function spreadOut(fish: Iterable<Fish>, fit: number, seconds: number): void {
  const cells = new Map<number, Fish[]>()
  const at = (v: number): number => Math.floor(v / CELL)
  const key = (x: number, y: number, z: number): number => ((x + 512) * 32 + y + 4) * 32 + z + 4
  const all = [...fish].filter((f) => f.waiting <= 0)
  for (const f of all) {
    const cell = key(at(f.x), at(f.y), at(f.z))
    const found = cells.get(cell)
    if (found) found.push(f)
    else cells.set(cell, [f])
  }
  for (const f of all) {
    let [x, y, z] = [0, 0, 0]
    const [cx, cy, cz] = [at(f.x), at(f.y), at(f.z)]
    for (let i = -1; i <= 1; i++) {
      for (let j = -1; j <= 1; j++) {
        for (let k = -1; k <= 1; k++) {
          for (const o of cells.get(key(cx + i, cy + j, cz + k)) ?? []) {
            if (o === f) continue
            const [dx, dy, dz] = [f.x - o.x, (f.y - o.y) * 1.5, f.z - o.z]
            const apart = Math.hypot(dx, dy, dz) + 0.01
            const room = (f.length + o.length) * 0.42 * fit + 0.12
            if (apart >= room) continue
            // 小さい魚ほど、大きい魚をよける
            const force = ((1 - apart / room) * 1.7 * Math.min(1.6, o.length / f.length)) / apart
            x += dx * force
            y += dy * force
            z += dz * force
          }
        }
      }
    }
    f.push.x = approach(f.push.x, clamp(x, -2, 2), 3, seconds)
    f.push.y = approach(f.push.y, clamp(y, -1.4, 1.4), 3, seconds)
    f.push.z = approach(f.push.z, clamp(z, -2, 2), 3, seconds)
  }
}

/** 飛び込んできた魚を、周りの魚がよける。 */
export function startle(diver: Fish, fish: Iterable<Fish>, shrimps: Iterable<Shrimp>, random: Random): void {
  const reach = 2.4 + diver.length * 0.8
  for (const f of fish) {
    if (f === diver || f.diving > 0 || f.waiting > 0) continue
    const [dx, dy, dz] = [f.x - diver.x, f.y - SURFACE + 1.6, f.z - diver.z]
    const apart = Math.hypot(dx, dy, dz) + 0.1
    if (apart >= reach) continue
    const near = 1 - apart / reach
    const force = (near * (3 + diver.length * 0.7)) / apart
    f.push.x += dx * force
    f.push.y += Math.min(-0.2, dy * force * 0.4)
    f.push.z += dz * force
    f.speed += near * 1.4
  }
  if (diver.length < 2.4) return
  for (const s of shrimps) if (Math.abs(s.x - diver.x) < 4 && random() < 0.4) s.flick = 1
}

import { clamp } from '../color'
import { LEGS, type Deer } from './gait'

/** 鹿の体の形。gait.tsと同じく、肩の高さを1とし、描く部品の場所を森の座標で返す。 */

export type Point3 = readonly [x: number, y: number, d: number]
/** 丸い断面をつないだ部品の、断面の場所と太さ。 */
export type Ring = readonly [x: number, y: number, d: number, radius: number]
export type Tube = readonly Ring[]

export interface Figure {
  /** 左右それぞれの足と角と耳。0が左。 */
  legs: readonly [Tube[], Tube[]]
  antlers: readonly [Point3[][], Point3[][]]
  ears: readonly [Point3[], Point3[]]
  eyes: readonly [Point3, Point3]
  body: Tube[]
  tail: Tube
  /** 背中の白い点。normalは、体の外を向く向き。 */
  spots: { at: Point3; normal: Point3; radius: number }[]
  nose: Point3
}

/** 胴。前から順に、前後の場所、高さ、太さ。 */
const TRUNK = [
  [0.385, 0.835, 0.138],
  [0.27, 0.825, 0.172],
  [0.11, 0.835, 0.176],
  [-0.07, 0.858, 0.16],
  [-0.24, 0.868, 0.162],
  [-0.375, 0.862, 0.155],
  [-0.455, 0.85, 0.112]
] as const
/** 白い点の、前後の場所、背中から回り込む角度、大きさ。 */
const SPOTS = Array.from({ length: 27 }, (_, n) => [Math.floor(n / 3), n % 3] as const)
  .filter(([i, k]) => (i * 7 + k * 5) % 11 !== 0)
  .map(([i, k]) => [
    0.27 - i * 0.082 - (k % 2) * 0.04,
    0.62 + k * 0.34 + ((i * 13 + k * 7) % 5) * 0.02,
    0.0125 + ((i * 5 + k * 3) % 4) * 0.0022
  ] as const)
/** 角の枝。頭からの、前後、上下、左右。 */
const ANTLER = [
  [[-0.015, 0.07, 0.03], [-0.085, 0.19, 0.095], [-0.105, 0.34, 0.175], [-0.055, 0.47, 0.205], [0.015, 0.56, 0.195]],
  [[-0.055, 0.135, 0.065], [0.035, 0.185, 0.085], [0.085, 0.275, 0.09]],
  [[-0.1, 0.29, 0.15], [-0.015, 0.345, 0.165], [0.035, 0.435, 0.16]],
  [[-0.085, 0.41, 0.195], [-0.115, 0.49, 0.225], [-0.105, 0.575, 0.235]]
] as const
const DEGREE = Math.PI / 180

const blend = (from: number, to: number, share: number): number => from + (to - from) * share

/** 2本の骨をつなぐ関節の場所。前に曲げる。 */
function joint(ax: number, ay: number, bx: number, by: number, upper: number, lower: number): [number, number] {
  let [dx, dy] = [bx - ax, by - ay]
  let length = Math.hypot(dx, dy)
  const most = (upper + lower) * 0.9985
  if (length > most) {
    dx *= most / length
    dy *= most / length
    length = most
  }
  const along = (upper ** 2 - lower ** 2 + length ** 2) / (2 * length)
  const out = Math.sqrt(Math.max(0, upper ** 2 - along ** 2))
  return [ax + (dx / length) * along - (dy / length) * out, ay + (dy / length) * along + (dx / length) * out]
}

export function figureOf(deer: Deer): Figure {
  const { x: ox, d: od, yaw, graze } = deer
  const [c, s] = [Math.cos(yaw), Math.sin(yaw)]
  const lean = deer.pitch - graze * 0.055
  const [cl, sl] = [Math.cos(lean), Math.sin(lean)]
  /** 体の座標(前、上、右)を、森の座標に直す。 */
  const at = (x: number, y: number, z: number): Point3 => {
    const along = x * cl - (y - 0.8) * sl
    const up = 0.8 + x * sl + (y - 0.8) * cl + deer.rise - graze * 0.045 * clamp(0.5 + x)
    return [ox + c * along - s * z, up, od + s * along + c * z]
  }
  const ring = (x: number, y: number, z: number, radius: number): Ring => [...at(x, y, z), radius]

  const legs: [Tube[], Tube[]] = [[], []]
  LEGS.forEach(({ hind, side }, i) => {
    const foot = deer.feet[i]!
    const [fx, fd] = [foot.x - ox, foot.d - od]
    const [footX, footY, footZ] = [fx * c + fd * s, foot.h, -fx * s + fd * c]
    const top = at(hind ? -0.345 : 0.3, hind ? 0.815 : 0.7, side * 0.08)
    const hipX = (top[0] - ox) * c + (top[2] - od) * s
    const hipY = top[1] + (hind ? 0 : graze * 0.062)
    const flex = foot.swinging ? Math.sin(Math.PI * clamp(foot.progress) ** 0.75) : 0
    /** 足の付け根から足先へ、左右の位置を少しずつ寄せる。 */
    const put = (x: number, y: number, radius: number): Ring => {
      const z = blend(side * 0.08, footZ, clamp((hipY - y) / hipY))
      return [ox + c * x - s * z, y, od + s * x + c * z, radius]
    }
    const out = legs[side < 0 ? 0 : 1]
    if (hind) {
      const [ankleX, ankleY] = [footX - 0.04 - flex * 0.055, footY + 0.088 - flex * 0.018]
      const tilt = clamp((hipX - footX) * 0.62 - 0.15, -0.55, 0.55) + flex * 0.62
      const size = Math.hypot(tilt, 1)
      const [hockX, hockY] = [ankleX + (tilt / size) * 0.285, ankleY + 0.285 / size]
      const [kneeX, kneeY] = joint(hipX, hipY, hockX, hockY, 0.262, 0.282)
      out.push(
        [put(hipX - 0.02, hipY + 0.03, 0.125), put(blend(hipX, kneeX, 0.55), blend(hipY, kneeY, 0.55), 0.105), put(kneeX, kneeY, 0.066)],
        [put(kneeX, kneeY, 0.066), put(hockX, hockY, 0.0275)],
        [put(hockX, hockY, 0.0275), put(ankleX, ankleY, 0.0185)],
        [put(ankleX, ankleY, 0.02), put(footX, footY + 0.012, 0.0235)]
      )
    } else {
      const elbowX = hipX + clamp((footX - hipX) * 0.22, -0.07, 0.07)
      const [ankleX, ankleY] = [footX - 0.034 - flex * 0.075, footY + 0.088 - flex * 0.024]
      const [kneeX, kneeY] = joint(elbowX, hipY - 0.02, ankleX, ankleY, 0.31, 0.285)
      out.push(
        [put(hipX - 0.03, hipY + 0.12, 0.105), put(elbowX, hipY - 0.01, 0.06)],
        [put(elbowX, hipY - 0.02, 0.057), put(kneeX, kneeY, 0.0275)],
        [put(kneeX, kneeY, 0.0275), put(ankleX, ankleY, 0.018)],
        [put(ankleX, ankleY, 0.0195), put(footX, footY + 0.012, 0.023)]
      )
    }
  })

  // 首と頭。歩く、草を食べる、警戒する、の間をなめらかにつなぐ
  const stroll = clamp(deer.speed / 0.6) * (1 - graze)
  const nod = Math.sin(deer.phase * Math.PI * 4 + 0.9) * stroll * 2.2
  const mood = (walking: number, grazing: number, alert: number): number =>
    blend(blend(walking, grazing, graze), alert, deer.alert * (1 - graze))
  const base = mood(46, -46, 66) + nod + (deer.running ? -8 : 0)
  const curl = mood(16, -34, 14)
  const tilt = mood(-26, -74, -14) + nod * 0.6 + (graze > 0.85 ? Math.sin(deer.chew * 7) * 1.6 : 0)
  const joints = 5
  const step = blend(0.56, 0.63, graze) / joints
  const neck: Ring[] = [ring(0.3, 0.865, 0, 0.15)]
  let [x, y, z] = [0.4, 0.915, 0]
  for (let i = 0; i < joints; i++) {
    const angle = (base + curl * (i / (joints - 1) - 0.5)) * DEGREE
    const turn = (deer.look * 0.45 * (i + 1)) / joints
    x += Math.cos(angle) * Math.cos(turn) * step
    y += Math.sin(angle) * step
    z += Math.cos(angle) * Math.sin(turn) * step
    neck.push(ring(x, y, z, blend(0.112, 0.062, (i + 1) / joints)))
  }
  const [cLook, sLook] = [Math.cos(deer.look), Math.sin(deer.look)]
  /** 頭の座標(前、上、右)から。extraは、余分に傾ける角度。 */
  const head = (u: number, v: number, w: number, extra = 0): Point3 => {
    const angle = tilt * DEGREE + extra
    const [along, up] = [Math.cos(angle) * u - Math.sin(angle) * v, Math.sin(angle) * u + Math.cos(angle) * v]
    return at(x + along * cLook - w * sLook, y + up, z + along * sLook + w * cLook)
  }
  const skull = (u: number, v: number, radius: number): Ring => [...head(u, v, 0), radius]
  const muzzle = [skull(0, 0.018, 0.074), skull(0.1, 0.01, 0.063), skull(0.215, -0.012, 0.038), skull(0.268, -0.016, 0.031)]
  const back = deer.running ? 0.05 : 0
  const both = <T>(make: (side: number) => T): [T, T] => [make(-1), make(1)]
  const up = deer.flag

  return {
    legs,
    body: [TRUNK.map(([along, high, radius]) => ring(along, high, 0, radius)), neck, muzzle],
    tail: [
      ring(-0.545, 0.915, 0, 0.036),
      ring(-0.595 - 0.03 * up, blend(0.82, 1.02, up), 0, 0.04),
      ring(-0.585 - 0.06 * up, blend(0.745, 1.1, up), 0, 0.02)
    ],
    nose: head(0.292, -0.004, 0),
    eyes: both((side) => head(0.075, 0.03, side * 0.056)),
    ears: both((side) => {
      const twitch = side * (0.075 + 0.03 * Math.sin(deer.ear * side))
      return [head(-0.045, 0.05, side * 0.05), head(-0.115 - back, 0.105, side * 0.125 + twitch * 0.12), head(-0.185 - back * 1.6, 0.125, side * 0.2)]
    }),
    antlers: both((side) => ANTLER.map((branch) => branch.map(([u, v, w]) => head(u, v, w * side, 20 * DEGREE)))),
    spots: SPOTS.flatMap(([along, angle, radius]) => {
      const i = Math.min(TRUNK.length - 2, Math.max(0, TRUNK.findIndex((part) => part[0] <= along) - 1))
      const [front, behind] = [TRUNK[i]!, TRUNK[i + 1]!]
      const share = clamp((front[0] - along) / (front[0] - behind[0]))
      const [high, thick] = [blend(front[1], behind[1], share), blend(front[2], behind[2], share)]
      return [-1, 1].map((side) => ({
        at: at(along, high + Math.cos(angle) * thick, side * Math.sin(angle) * thick),
        normal: [-s * side * Math.sin(angle), Math.cos(angle), c * side * Math.sin(angle)] as const,
        radius
      }))
    })
  }
}

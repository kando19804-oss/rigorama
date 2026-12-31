/** 4本目のPV(プロセスの水槽)の絵。魚は、アプリの水槽をそのまま動かす。写すのは架空のデータだけ。 */
import { formatBytes } from '../src/renderer/src/bytes'
import { clamp, type Rgb } from '../src/renderer/src/color'
import { ICE } from '../src/renderer/src/pc/heat'
import { SamplePc } from '../src/renderer/src/pc/model'
import { PcView } from '../src/renderer/src/pc/view'
import { easeInOut, easeOut, easeOutBack } from '../src/renderer/src/scene/geometry'
import { lookOf, type Dweller, type Fish } from '../src/renderer/src/tank/creature'
import { TankModel } from '../src/renderer/src/tank/model'
import { TankNames } from '../src/renderer/src/tank/names'
import { sampleDetail, SampleProcesses } from '../src/renderer/src/tank/sample'
import { TankSpace } from '../src/renderer/src/tank/space'
import { TankView } from '../src/renderer/src/tank/view'
import { APP_NAME, COPYRIGHT } from '../src/shared/app'
import { DEFAULT_CASE } from '../src/shared/pc'
import type { Creature, ProcessStatus } from '../src/shared/processes'
import {
  CLOSE_AT,
  CLOSINGS,
  FPS,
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
} from './tank-timeline'
import {
  DIM,
  drawArrow,
  drawEnding,
  drawGrain,
  drawIcon,
  drawLine,
  drawShade,
  FONT,
  HEIGHT,
  INK,
  LEFT,
  lerp,
  loadFonts,
  LOGO,
  ramp,
  RATIO,
  ring,
  SCENE,
  TEXT_ROOM,
  WIDTH,
  YELLOW,
  type Caption,
  type G,
  type Movie
} from './parts'

const MB = 2 ** 20
const HOT = '#ff6a55'
const LINE = '#24434b'
const ORANGE: Rgb = [255, 140, 115]
const GRAY: Rgb = [176, 190, 194]
const GAME = 'starharbor'
/** メモリが増え続ける役。 */
const EATER = 'chatterbox'

const colorOf = (name: string, kind: Creature) => (): Rgb => lookOf(name, kind).color
const SHOT_LINES: Record<ShotName, Pick<Caption, 'lines' | 'mark'>> = {
  game: { lines: ['ゲームは、', '大きな魚。'], mark: { text: '大きな魚', color: colorOf(GAME, 'big') } },
  school: { lines: ['ブラウザーは、', '小魚の群れ。'], mark: { text: '小魚の群れ', color: colorOf('webfox', 'small') } },
  shrimp: { lines: ['Windowsの裏方は、', '底のエビ。'], mark: { text: '底のエビ', color: () => [150, 214, 224] } },
  fast: { lines: ['忙しいほど、', '速く泳ぐ。'], mark: { text: '速く', color: () => YELLOW } },
  hung: { lines: ['固まると、', '色が抜ける。'], mark: { text: '色が抜ける', color: () => GRAY } }
}

const CAPTIONS: readonly Caption[] = [
  { from: -1, to: PC_AT - 0.3, lines: ['これ、ぜんぶ', '動いてるアプリ。'], mark: { text: '動いてるアプリ', color: () => YELLOW } },
  { from: PC_AT, to: TANK_AT - 0.1, lines: ['このボタンを、', '押すと。'] },
  { from: TANK_AT + 0.1, to: CLOSE_AT - 0.3, lines: ['アプリを開くと、', '飛び込んでくる。'] },
  { from: CLOSE_AT, to: SHOTS[0]!.at - 0.25, lines: ['閉じると、', '泡になる。'] },
  ...SHOTS.map(({ at, name }, i): Caption => ({ from: at - 0.05, to: (SHOTS[i + 1]?.at ?? PUFF_AT) - 0.12, ...SHOT_LINES[name] })),
  { from: PUFF_AT, to: WHOLE_AT - 0.3, lines: ['メモリを食い続ける', '犯人は、フグに。'], mark: { text: 'フグ', color: () => ORANGE } },
  { from: WHOLE_AT, to: LOGO_AT - 0.65, lines: ['つい、', '眺めてしまう。'], mark: { text: '眺めて', color: () => YELLOW } }
]

/** 毎回同じ並びになる乱数。分けて同時に描いても、つなぎ目が合うようにする。 */
export function dice(seed: number): () => number {
  let state = seed
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let v = Math.imul(state ^ (state >>> 15), state | 1)
    v ^= v + Math.imul(v ^ (v >>> 7), v | 61)
    return ((v ^ (v >>> 14)) >>> 0) / 2 ** 32
  }
}

interface PoolOptions {
  seed: number
  /** いちばん寄るときの倍率。その分だけ、細かく描いておく。 */
  zoom: number
  /** 初めは居ないアプリ。 */
  without?: readonly string[]
  /** 眺めて楽しいように、動かしておく魚の割合と、そのCPU。 */
  lively?: number
  cpu?: number
}

/** 1つの場面で使う、見本のプロセスの入った水槽。 */
export class Pool {
  readonly canvas = document.createElement('canvas')
  readonly space = new TankSpace()
  readonly view: TankView
  readonly model: TankModel
  readonly random: () => number
  private readonly ratio: number
  private readonly sample: SampleProcesses
  /** 名札を付けるアプリ。なければ、要注意のものだけに付ける。 */
  tagged: string | null = null
  /** 場面のために足したもの。 */
  extras: ProcessStatus[] = []
  private base: ProcessStatus[] = []
  private readonly busy = new Map<number, number>()
  private lastId = 100_000
  private clock = 0

  constructor(private readonly options: PoolOptions) {
    const { seed, zoom } = options
    this.random = dice(seed)
    this.ratio = Math.min(5, SCENE.ratio * zoom)
    this.view = new TankView(this.canvas, this.space, new TankNames())
    this.view.resize(SCENE.width, SCENE.height, this.ratio)
    this.model = new TankModel(this.space, this.random)
    this.sample = new SampleProcesses(this.random)
    this.read()
    this.receive(true)
    this.run(12)
  }

  private get all(): ProcessStatus[] {
    return [...this.base, ...this.extras]
  }

  private receive(quietly: boolean, missed = quietly): void {
    this.model.receive(this.all, quietly, missed)
    this.model.busiest = [...this.model.apps.values()].find((app) => app.name === this.tagged) ?? null
  }

  private read(): void {
    const { without = [], lively = 0.16, cpu = 32 } = this.options
    this.base = this.sample.next().processes!.filter((p) => !without.includes(p.name))
    for (const p of this.base) {
      if (!this.busy.has(p.id)) this.busy.set(p.id, p.kind !== 'shrimp' && this.random() < lively ? cpu * (0.2 + this.random() * 0.8) : 0)
      p.cpu = this.busy.get(p.id)!
    }
  }

  /** 見せる前に、進めておく(秒)。 */
  run(seconds: number): void {
    for (let i = 0; i < seconds * FPS; i++) this.step()
  }

  step(): void {
    this.model.step(1 / FPS)
    this.clock += 1 / FPS
    if (this.clock < 1) return
    this.clock -= 1
    this.read()
    this.receive(false)
  }

  /** プロセスを足す。quietlyなら、初めから泳いでいたことにする。 */
  add(name: string, kind: Creature, count: number, megabytes: number, cpu: number, quietly: boolean): Fish[] {
    const added = Array.from({ length: count }, (): ProcessStatus => {
      const memory = megabytes * MB * (count > 1 ? 0.6 + this.random() * 0.9 : 1)
      return { id: ++this.lastId, name, kind, memory, cpu, hung: false, age: null }
    })
    this.extras.push(...added)
    // 2回続けて見えたら、飛び込む
    if (!quietly) this.receive(false)
    this.receive(quietly, false)
    return this.fishOf(name)
  }

  remove(gone: (p: ProcessStatus) => boolean): void {
    this.extras = this.extras.filter((p) => !gone(p))
    this.receive(false)
  }

  refresh(): void {
    this.receive(true, false)
  }

  tag(name: string | null): void {
    this.tagged = name
    this.refresh()
  }

  fishOf(name: string): Fish[] {
    return [...this.model.fish.values()].filter((f) => f.app.name === name)
  }

  at({ x, y, z }: { x: number; y: number; z: number }): [number, number] {
    return [this.space.screenX(x, z), this.space.screenY(y, z)]
  }

  /** 水槽の中の場所focusが、画面のtoに来るように寄って写す。水槽の外は写さない。 */
  show(g: G, zoom: number, focus: readonly [number, number], to: readonly [number, number]): (x: number, y: number) => [number, number] {
    const [width, height] = [SCENE.width / zoom, SCENE.height / zoom]
    const left = clamp(focus[0] - to[0] / zoom, 0, SCENE.width - width)
    const top = clamp(focus[1] - to[1] / zoom, 0, SCENE.height - height)
    this.view.draw(this.model, false, [left + 430 / zoom, left + width - 6])
    const { ratio } = this
    g.drawImage(this.canvas, left * ratio, top * ratio, width * ratio, height * ratio, 0, 0, WIDTH, HEIGHT)
    const scale = (WIDTH / SCENE.width) * zoom
    return (x, y) => [(x - left) * scale, (y - top) * scale]
  }
}

/** 場面。始まる時刻に作り、終わったら捨てる。 */
interface Scene {
  from: number
  to: number
  create(): Pool
  /** 1コマごとの、場面だけの動き。sinceは、始まってからの秒。 */
  act?(pool: Pool, t: number, since: number): void
  draw(film: TankFilm, pool: Pool, t: number, since: number): void
}

/** 泳ぐ向きと場所を決める。 */
export function put(f: Fish, x: number, y: number, z: number, right: boolean, speed: number): void {
  Object.assign(f, { x, y, z, yaw: right ? 0 : Math.PI, pitch: 0, turn: 0, speed, resting: false, mood: 99, fade: 1, diving: 0, waiting: 0 })
  f.goal = { x: right ? 40 : -40, y, z }
  f.length = f.goalLength
}

const SHOT_SCENES: Record<ShotName, Omit<Scene, 'from' | 'to'>> = {
  game: {
    create() {
      const pool = new Pool({ seed: 21, zoom: 1.75 })
      const [game] = pool.add(GAME, 'big', 1, 9000, 420, true)
      put(game!, -1.6, 5.1, 0.9, true, 1.7)
      game!.activity = 0.95
      pool.tag(GAME)
      return pool
    },
    draw(film, pool, _t, since) {
      const [x, y] = pool.at(pool.fishOf(GAME)[0]!)
      pool.show(film.g, 1.75 - since * 0.05, [x, y], [650 + since * 14, 300])
    }
  },
  school: {
    create() {
      const pool = new Pool({ seed: 5, zoom: 2, without: ['webfox'] })
      const all = pool.add('webfox', 'small', 34, 170, 30, true)
      const { app } = all[0]!
      Object.assign(app.guide!, { x: 5.2, y: 5.4, z: 2, yaw: Math.PI, speed: 2.4, resting: false, mood: 99, goal: { x: -40, y: 5.4, z: 2 } })
      app.activity = 0.5
      for (const f of all) {
        put(f, 5.2 + f.slot.x * 3, 5.4 + f.slot.y * 1.7, clamp(2 + f.slot.z * 2, 0.4, 6), false, 2.4)
        f.activity = 0.55
      }
      pool.tag('webfox')
      return pool
    },
    draw(film, pool, _t, since) {
      const all = pool.fishOf('webfox').map((f) => pool.at(f))
      const middle = (i: 0 | 1): number => all.reduce((sum, p) => sum + p[i], 0) / all.length
      pool.show(film.g, 1.9 + since * 0.06, [middle(0), middle(1)], [670 - since * 20, 300])
    }
  },
  shrimp: {
    create() {
      const pool = new Pool({ seed: 8, zoom: 2.6 })
      // 底で働いているところを、近くで見せる。働くと、色が付く
      ;[...pool.model.shrimps.values()].slice(0, 46).forEach((s, i) => {
        const [column, row] = [i % 10, Math.floor(i / 10)]
        s.x = -3.4 + column * 1.12 + pool.random() * 0.7
        s.z = 0.35 + row * 0.95 + pool.random() * 0.5
        s.goalLength = s.length = 0.62 + pool.random() * 0.1
        s.walking = true
        s.mood = 99
        s.own = pool.random()
      })
      return pool
    },
    act(pool) {
      for (const s of pool.model.shrimps.values()) if (s.mood > 50) s.activity = 0.2 + s.own * 0.7
    },
    draw(film, pool, _t, since) {
      pool.show(film.g, 2.6 - since * 0.08, [650 + since * 18, 505], [640, 400])
    }
  },
  fast: {
    create() {
      const pool = new Pool({ seed: 33, zoom: 1.45, without: ['photo-sync'], lively: 0.05 })
      const [f] = pool.add('photo-sync', 'fish', 1, 900, 100, true)
      put(f!, -4.6, 5.3, 0.8, true, 9.5)
      f!.activity = 0.95
      pool.tag('photo-sync')
      return pool
    },
    act(pool) {
      const [f] = pool.fishOf('photo-sync')
      f!.speed = 9.5
      f!.y = 5.3 + Math.sin(f!.x * 0.9) * 0.35
      for (let i = 0; i < 2; i++) {
        pool.model.water.add(f!.x - 1.1 - pool.random() * 0.5, f!.y + (pool.random() - 0.5) * 0.5, f!.z, 0.025 + pool.random() * 0.05)
      }
    },
    draw(film, pool, _t, since) {
      pool.show(film.g, 1.45, [600 + since * 40, 290], [600, 300])
    }
  },
  hung: {
    create() {
      const pool = new Pool({ seed: 14, zoom: 2, without: ['notecard'] })
      const [f] = pool.add('notecard', 'fish', 1, 1500, 4, true)
      put(f!, 3.4, 5.2, 0.7, false, 0.9)
      pool.extras[0]!.hung = true
      pool.refresh()
      return pool
    },
    act(pool, _t, since) {
      const [f] = pool.fishOf('notecard')
      f!.chill = easeInOut(ramp(since, 0.12, 0.55))
      f!.alarm = ramp(since, 0.12, 0.4)
    },
    draw(film, pool, _t, since) {
      const [x, y] = pool.at(pool.fishOf('notecard')[0]!)
      pool.show(film.g, 1.9 + since * 0.08, [x, y], [665, 300])
    }
  }
}

const SCENES: readonly Scene[] = [
  {
    from: 0,
    to: PC_AT,
    create() {
      const pool = new Pool({ seed: 3, zoom: 1.4, lively: 0.4 })
      const [game] = pool.add(GAME, 'big', 1, 9000, 420, true)
      put(game!, 4.6, 4.9, 0.9, false, 1.5)
      game!.activity = 0.95
      pool.tag(GAME)
      return pool
    },
    draw(film, pool, t) {
      const [x, y] = pool.at(pool.fishOf(GAME)[0]!)
      pool.show(film.g, 1.4 - t * 0.02, [x, y], [668 - t * 12, 292])
    }
  },
  {
    from: TANK_AT,
    to: SHOTS[0]!.at,
    create: () => new Pool({ seed: 17, zoom: 1.35, without: LAUNCHES.map((l) => l.name), lively: 0.1 }),
    act(pool, t) {
      const isNow = (at: number): boolean => t >= at && t < at + 1 / FPS - 1e-9
      for (const { at, name, count, megabytes } of LAUNCHES) {
        if (!isNow(at)) continue
        pool.tagged = name
        const all = pool.add(name, name === 'webfox' ? 'small' : 'fish', count, megabytes, name === 'webfox' ? 24 : 12, false)
        const middle = { modelroom: 3.4, chatterbox: 5.4, webfox: 2.6 }[name]
        // 言葉に重ならないように、右のほうへ飛び込ませる
        for (const f of all) {
          f.z = 1 + pool.random() * 2.4
          f.x = middle + (count > 1 ? (pool.random() - 0.5) * 6 : 0)
        }
        const guide = all[0]!.app.guide
        if (guide) Object.assign(guide, { x: middle, y: 5.6, z: 2.2, yaw: 0, speed: 0.5, resting: false, mood: 99, goal: { x: middle + 3, y: 5, z: 2.4 } })
      }
      if (isNow(CLOSE_AT)) pool.tag(null)
      for (const { at, name } of CLOSINGS) {
        const left = pool.extras.filter((p) => p.name === name)
        const total = LAUNCHES.find((l) => l.name === name)!.count
        const popped = Math.min(total, Math.floor((t - at) / POP_GAP) + 1)
        if (t < at || total - left.length >= popped) continue
        const ids = new Set(left.slice(0, popped - (total - left.length)).map((p) => p.id))
        pool.remove((p) => ids.has(p.id))
      }
    },
    draw(film, pool, t) {
      const p = easeInOut(ramp(t, TANK_AT + 1.4, 2.4))
      pool.show(film.g, lerp(1.35, 1.22, p), [590, lerp(170, 250, p)], [600, lerp(215, 290, p)])
    }
  },
  ...SHOTS.map(({ at, name }, i): Scene => ({ from: at, to: SHOTS[i + 1]?.at ?? PUFF_AT, ...SHOT_SCENES[name] })),
  {
    from: PUFF_AT,
    to: WHOLE_AT,
    create() {
      const pool = new Pool({ seed: 26, zoom: 1.9, without: [EATER], lively: 0.12, cpu: 5 })
      const [f] = pool.add(EATER, 'fish', 1, 180, 7, true)
      // 増え続けていると見なされるまで、値だけを先に届けておく
      const [eater] = pool.extras
      for (let i = 0; i < 420; i++) {
        eater!.memory += 3.4 * MB
        pool.refresh()
      }
      put(f!, 3.5, 5.3, 0.6, false, 0.5)
      return pool
    },
    act(pool, _t, since) {
      const [f] = pool.fishOf(EATER)
      pool.extras[0]!.memory += (18 * MB) / FPS
      f!.memory = pool.extras[0]!.memory
      f!.puff = easeOutBack(ramp(since, 0.15, PUFF_TIME)) * 0.98
      f!.alarm = ramp(since, 0.15, 0.7)
      f!.speed = Math.min(f!.speed, 0.16)
    },
    draw(film, pool, t, since) {
      const [f] = pool.fishOf(EATER)
      pool.view.chosen = t >= PICK_AT ? (f as Dweller) : null
      const [x, y] = pool.at(f!)
      const place = pool.show(film.g, 1.9 - Math.min(since, 2.4) * 0.05, [x, y], [690, 318])
      film.eater = { at: place(x, y), fish: f! }
    }
  },
  {
    from: WHOLE_AT,
    to: LOGO_AT,
    create() {
      const pool = new Pool({ seed: 41, zoom: 1.3, lively: 0.42 })
      const [game] = pool.add(GAME, 'big', 1, 9000, 420, true)
      put(game!, 7.6, 4.4, 2, false, 1.9)
      game!.activity = 0.95
      return pool
    },
    draw(film, pool, _t, since) {
      const p = easeInOut(ramp(since, 0, 3.4))
      pool.show(film.g, lerp(1.3, 1, p), [560, 290], [600, 300])
    }
  }
]

export class TankFilm implements Movie {
  readonly g: G
  /** 画面の中の、フグの場所。 */
  eater: { at: readonly [number, number]; fish: Fish } | null = null
  private readonly pc = new SamplePc()
  private readonly pcCanvas = document.createElement('canvas')
  private readonly pcView = new PcView(this.pcCanvas, DEFAULT_CASE)
  private stage: { scene: Scene; pool: Pool } | null = null

  static async create(canvas: HTMLCanvasElement): Promise<TankFilm> {
    const others = `${APP_NAME}${COPYRIGHT}CPUメモリプロセスの水槽を見る映像のデータは架空です。時間は縮めていますWindowsアプリ無料の試作版をGitHubで公開中応答していません増え続けています＋。と、PC全体が遅くなります保存してから開き直減ることがあサンプル通信 0123456789.,:/%()（）+×個ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz-…`
    await loadFonts(JSON.stringify(CAPTIONS) + others)
    return new TankFilm(canvas)
  }

  private constructor(canvas: HTMLCanvasElement) {
    this.g = canvas.getContext('2d')!
    this.pc.setMode('idle')
    for (let i = 0; i < 8 * FPS; i++) this.pc.step(1 / FPS, true)
    this.pcView.resize(SCENE.width, SCENE.height, SCENE.ratio, { top: 20, bottom: 20, right: 0 })
    this.pcView.camera.setLeft(TEXT_ROOM)
  }

  step(i: number): void {
    const t = i / FPS
    if (i) this.pc.step(1 / FPS, true)
    const scene = SCENES.find((s) => t >= s.from - 1e-9 && t < s.to - 1e-9) ?? null
    if (scene !== (this.stage?.scene ?? null)) this.stage = scene && { scene, pool: scene.create() }
    else this.stage?.pool.step()
    if (this.stage) this.stage.scene.act?.(this.stage.pool, t, t - this.stage.scene.from)
  }

  draw(t: number): void {
    const { g } = this
    g.setTransform(RATIO, 0, 0, RATIO, 0, 0)
    g.globalAlpha = 1
    g.textBaseline = 'alphabetic'
    if (t >= LOGO_AT) {
      drawEnding(g, t, 'Windowsアプリ　無料の試作版をGitHubで公開中')
      g.globalAlpha = 0.85 * easeOut((t - LOGO_AT - 2.6) / 0.6)
      this.write(COPYRIGHT, LOGO.x, 694, '400 17px', DIM, 'center')
      g.globalAlpha = 1
    } else {
      this.drawScene(t)
      drawShade(g)
      this.drawButton(t)
      this.drawFacts(t)
      this.drawCaptions(t)
      this.drawNote(t)
      this.drawCursor(t)
      this.drawLeaving(t)
    }
    drawGrain(g, Math.round(t * FPS))
  }

  // ---- 図 ----

  private drawScene(t: number): void {
    const { g, stage } = this
    if (stage) stage.scene.draw(this, stage.pool, t, t - stage.scene.from)
    else this.drawPc(t)
    // 場面が切り替わった瞬間に、少しだけ光らせる
    const cut = [PC_AT, TANK_AT, ...SHOTS.map((s) => s.at), PUFF_AT, WHOLE_AT].filter((at) => at <= t).at(-1)
    const flash = cut === undefined ? 0 : 1 - (t - cut) / 0.22
    if (flash <= 0) return
    g.fillStyle = `rgba(190,240,250,${flash ** 2 * 0.18})`
    g.fillRect(0, 0, WIDTH, HEIGHT)
  }

  private drawPc(t: number): void {
    const { g, pcView: view } = this
    view.camera.yaw = 0.7
    view.camera.update(this.pc.clock, 1, false)
    const [x, y] = view.camera.project(0, 0, 0)
    view.camera.centerX += 704 - x
    view.camera.centerY += 262 - y
    view.draw(this.pc, 1, false)
    const push = 1 + easeInOut(ramp(t, PRESS_AT, TANK_AT - PRESS_AT)) * 0.35
    g.save()
    g.translate(840, 360)
    g.scale(push, push)
    g.translate(-840, -360)
    g.drawImage(this.pcCanvas, 0, 0, WIDTH, HEIGHT)
    g.restore()
    g.fillStyle = `rgba(7,21,26,${easeInOut(ramp(t, PRESS_AT + 0.05, TANK_AT - PRESS_AT - 0.05))})`
    g.fillRect(0, 0, WIDTH, HEIGHT)
  }

  // ---- 文字と欄 ----

  private drawCaptions(t: number): void {
    for (const c of CAPTIONS) {
      if (t < c.from || t > c.to + 0.3) continue
      const quick = SHOTS.some((s) => Math.abs(c.from + 0.05 - s.at) < 1e-6)
      const gone = easeInOut(ramp(t, c.to, quick ? 0.12 : 0.3))
      if (gone >= 1) continue
      c.lines.forEach((line, i) => drawLine(this.g, t, c, line, 156 + i * 72, i * 0.12, gone))
    }
  }

  private write(text: string, x: number, y: number, font: string, fill: string, align: CanvasTextAlign = 'left'): void {
    const { g } = this
    g.font = `${font} ${FONT}`
    g.fillStyle = fill
    g.textAlign = align
    g.fillText(text, x, y)
  }

  /** PCの画面の、下の数字とボタン。言葉は src/renderer/index.html と合わせる。 */
  private drawButton(t: number): void {
    const { g } = this
    const alpha = easeOut((t - PC_AT) / 0.3) * (1 - ramp(t, PRESS_AT + 0.12, 0.18))
    if (alpha <= 0) return
    g.globalAlpha = alpha
    ;[
      { label: 'CPU', value: '4', unit: '%', share: 0.04 },
      { label: 'メモリ', value: '17.9', unit: 'GB', share: 0.28 }
    ].forEach(({ label, value, unit, share }, i) => {
      const x = LEFT + i * 196
      this.write(label, x, 338, '400 21px', DIM)
      this.write(value, x, 388, '600 46px', INK)
      const { width } = g.measureText(value)
      this.write(unit, x + width + 6, 388, '400 21px', DIM)
      g.fillStyle = '#17343c'
      g.fillRect(x, 404, 172, 6)
      g.fillStyle = '#62d6f0'
      g.fillRect(x, 404, 172 * share, 6)
    })
    const pressed = t >= PRESS_AT ? Math.exp(-(t - PRESS_AT) * 10) : 0
    g.beginPath()
    g.roundRect(BUTTON.x, BUTTON.y, BUTTON.width, BUTTON.height, 9)
    g.fillStyle = pressed ? HOT : '#0e252c'
    g.fill()
    g.strokeStyle = HOT
    g.lineWidth = 2
    g.stroke()
    this.write('プロセスの水槽を見る', BUTTON.x + BUTTON.width / 2, BUTTON.y + 43, '600 27px', pressed ? '#1d0603' : HOT, 'center')
    g.globalAlpha = 1
  }

  /** 押した魚の欄。言葉は src/renderer/src/tank/screen.ts と worry.ts に合わせる。 */
  private drawFacts(t: number): void {
    const { g, eater } = this
    const alpha = easeOut((t - PICK_AT) / 0.3) * (1 - ramp(t, WHOLE_AT - 0.3, 0.2))
    if (alpha <= 0 || !eater) return
    const { x, y, width, height } = FACTS
    const { memory } = eater.fish
    const detail = sampleDetail(EATER, 1)
    g.globalAlpha = alpha
    g.beginPath()
    g.roundRect(x, y, width, height, 10)
    g.fillStyle = 'rgba(5,17,21,.9)'
    g.fill()
    g.strokeStyle = LINE
    g.lineWidth = 1.5
    g.stroke()
    this.write(EATER, x + 24, y + 44, '600 27px', INK)
    this.write(detail.company ?? '', x + 24, y + 74, '400 19px', DIM)
    g.fillStyle = 'rgba(255,106,85,.12)'
    g.fillRect(x + 24, y + 94, width - 48, 138)
    g.fillStyle = HOT
    g.fillRect(x + 24, y + 94, 5, 138)
    this.write('メモリが増え続けています', x + 44, y + 126, '600 22px', '#ffb0a2')
    ;['増え続けると、PC全体が遅くなります。', '保存してから、開き直すと', '減ることがあります。'].forEach((line, i) =>
      this.write(line, x + 44, y + 158 + i * 28, '400 19px', INK)
    )
    this.write('メモリ', x + 24, y + 268, '400 19px', DIM)
    this.write(formatBytes(memory * easeOut((t - PICK_AT) / 0.6)), x + 24, y + 312, '600 40px', INK)
    g.globalAlpha = 1
  }

  private drawNote(t: number): void {
    const { g } = this
    g.save()
    g.globalAlpha = 0.85 * (1 - ramp(t, LOGO_AT - 0.6, 0.3))
    // 魚が重なっても読めるようにする
    g.shadowColor = 'rgba(4,13,17,.95)'
    g.shadowBlur = 9
    this.write('映像のデータは架空です。時間は縮めています', LEFT, 692, '400 16px', DIM)
    // アプリの画面と同じ1行
    const right = WIDTH - 28
    this.write(COPYRIGHT, right, 692, '400 15px', DIM, 'right')
    const { width } = g.measureText(COPYRIGHT)
    this.write(APP_NAME, right - width - 10, 692, '600 18px', INK, 'right')
    g.restore()
  }

  private drawCursor(t: number): void {
    const { g } = this
    const button = [BUTTON.x + BUTTON.width * 0.7, BUTTON.y + BUTTON.height * 0.62] as const
    const move = (from: readonly [number, number], to: readonly [number, number], at: number, press: number, end: number): void => {
      if (t < at || t > end) return
      const p = easeInOut(ramp(t, at + 0.15, press - at - 0.25))
      const [x, y] = [lerp(from[0], to[0], p), lerp(from[1], to[1], p)]
      const since = t - press
      if (since >= 0 && since < 0.45) ring(g, x, y, 10 + easeOut(since / 0.45) * 34, ICE, 1 - since / 0.45)
      const size = since >= 0 ? 1 - Math.exp(-since * 14) * 0.16 : 1
      drawArrow(g, x, y, 1.75 * size, Math.min(ramp(t, at, 0.2), 1 - ramp(t, end - 0.2, 0.2)))
    }
    move([760, 640], button, PC_AT + 0.2, PRESS_AT, TANK_AT)
    if (this.eater) move([1160, 650], this.eater.at, PUFF_AT + 0.9, PICK_AT, WHOLE_AT - 0.4)
  }

  /** 最後は暗くなり、水槽の中からアイコンが出てくる。 */
  private drawLeaving(t: number): void {
    const { g } = this
    const p = easeInOut(ramp(t, LOGO_AT - 0.5, 0.5))
    if (!p) return
    g.fillStyle = `rgba(7,21,26,${p})`
    g.fillRect(0, 0, WIDTH, HEIGHT)
    g.globalAlpha = clamp(p * 3)
    drawIcon(g, lerp(800, LOGO.x, p), lerp(430, LOGO.y, p), lerp(30, LOGO.size, p), 1, 1)
    g.globalAlpha = 1
  }
}

const BUTTON = { x: LEFT, y: 444, width: 368, height: 66 }
const FACTS = { x: LEFT, y: 276, width: 440, height: 336 }

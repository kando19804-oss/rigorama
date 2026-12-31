import type { Census } from '../tank/census'
import { approach } from '../tank/dice'
import type { Replay, ReplayCaption } from '../tank/habitat'
import { clockText, spanText } from '../tank/since'
import { ageOfFigure, HEAD, HEAVY, type SkyModel } from './model'
import { DAY, planTrail, separate, showingAt, type Stage, type Trail, type TrailLine } from './trail'

/** くっきり描く線どうしの間(拡大率が1のときのピクセル)。 */
const RING_GAP = 9

/** 線の場所。動かない星からの隔たりと、今の時刻の向き。 */
export interface Ring {
  line: TrailLine
  radius: number
  angle: number
}

const GUIDES: Record<Stage, string> = {
  rewind: 'サインインしたときまで、空を巻き戻しています',
  play: 'アプリが、始まった順に灯ります',
  photo: '大きく回っているほど、長く動いています。線を押すと、詳しく分かります'
}

/** 「今日の軌跡」。空を巻き戻し、早送りして、軌跡の写真にする。 */
export class SkyReplay implements Replay {
  readonly labels = ['今日の軌跡を見る', '星空に戻る'] as const
  trail: Trail | null = null
  stage: Stage = 'photo'
  /** 何時間前の空を見せているか。やめた後も、0へ戻るまで回す。 */
  ago = 0
  /** 星空から軌跡の絵へ、入れ替わった度合い(0〜1)と、名前の濃さ。 */
  shown = 0
  named = 0
  /** 線の場所を決めるたびに増える。 */
  version = 0
  rings: Ring[] = []
  /** 線の先の場所(置ける範囲の中の割合)。見ている間に終わったものの線も、窓の大きさに合わせる。 */
  private heads = new Map<string, readonly [u: number, v: number]>()
  private time = 0
  /** 巻き戻し始めたときに見せていた空。戻る途中で押しても、続きから巻き戻す。 */
  private from = 0
  private model: SkyModel | null = null
  private laidOut = -1

  get isOn(): boolean {
    return this.trail !== null
  }

  start(census: Census, still: boolean): void {
    this.model = census as SkyModel
    const sources = [...this.model.figures.values()].map((figure) => ({ key: figure.key, app: figure.app, age: ageOfFigure(figure) }))
    this.trail = planTrail(sources, this.model.signedIn, HEAVY, new Date())
    this.time = still ? Infinity : 0
    this.from = this.ago
    this.named = 0
    this.heads.clear()
    this.locate()
    this.step(0, still)
  }

  /** nowなら、空が戻るのを見せずに、すぐにやめる。 */
  stop(now = false): void {
    this.trail = null
    if (!now) return
    this.ago = this.shown = this.named = 0
    this.rings = []
    this.heads.clear()
    this.model = null
  }

  step(seconds: number, still: boolean): void {
    const { trail } = this
    const ease = (from: number, goal: number, rate: number): number => (still ? goal : approach(from, goal, rate, seconds))
    if (!trail) {
      this.ago = this.ago < 0.002 ? 0 : ease(this.ago, 0, 5)
      this.shown = this.shown < 0.01 ? 0 : ease(this.shown, 0, 2.6)
      this.named = 0
      if (!this.shown && !this.ago && this.model) this.stop(true)
      return
    }
    this.time += seconds
    const { stage, ago } = showingAt(this.time, trail.span, this.from)
    this.stage = stage
    this.ago = ago
    this.shown = ease(this.shown, stage === 'rewind' ? 0 : 1, 6)
    this.named = stage === 'photo' ? ease(this.named, 1, 2.5) : 0
    if (this.model && this.laidOut !== this.model.laidOut) this.locate()
  }

  /** 軌跡の線として出しているか。 */
  shows(key: string): boolean {
    return this.trail?.lines.some((line) => line.clear && line.key === key) ?? false
  }

  get caption(): ReplayCaption | null {
    const { trail, ago, stage } = this
    if (!trail) return null
    const { now, span, signedIn } = trail
    const isDay = span === DAY
    const since = signedIn === null ? '' : `サインインから${spanText(signedIn - ago)}`
    const note = stage !== 'photo' ? since : isDay ? `直近の24時間　${since}`.trim() : `今日の軌跡　${spanText(span)}`
    return { time: clockText(now, ago), note, guide: GUIDES[stage] }
  }

  /** 線の場所を、星座の場所から決める。くっきり描くものどうしが重なるなら、少しずらす。 */
  private locate(): void {
    const { model, trail } = this
    if (!model || !trail) return
    this.laidOut = model.laidOut
    this.version++
    const { space } = model
    const { pole, scale } = space
    for (const { key } of trail.lines) {
      const figure = model.figures.get(key)
      if (figure) this.heads.set(key, space.toShare(...model.dotAt(figure, HEAD, figure.home)))
    }
    this.rings = trail.lines.flatMap((line) => {
      const head = this.heads.get(line.key)
      if (!head) return []
      const [x, y] = space.toScreen(...head)
      return { line, radius: Math.hypot(x - pole.x, y - pole.y), angle: Math.atan2(y - pole.y, x - pole.x) }
    })
    const clear = this.rings.filter(({ line }) => line.clear)
    const apart = separate(clear.map(({ radius }) => radius), RING_GAP * scale)
    clear.forEach((ring, i) => (ring.radius = apart[i]!))
  }
}

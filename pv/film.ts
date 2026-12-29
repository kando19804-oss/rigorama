/** 1本目のPVの絵。アプリの描画の部品を使い、時刻だけで決まる絵を描く。写すのは架空のデータだけ。 */
import sampleData from '../data/sample-network.json'
import { clamp, rgba } from '../src/renderer/src/color'
import { ICE } from '../src/renderer/src/pc/heat'
import { SamplePc } from '../src/renderer/src/pc/model'
import { PcView } from '../src/renderer/src/pc/view'
import { easeInOut, easeOut } from '../src/renderer/src/scene/geometry'
import { SceneModel } from '../src/renderer/src/scene/model'
import { SceneView } from '../src/renderer/src/scene/view'
import { APP_NAME } from '../src/shared/app'
import { PROBLEM_NOTES } from '../src/shared/disk'
import { parseNetwork } from '../src/shared/network'
import { DEFAULT_CASE } from '../src/shared/pc'
import {
  along,
  DIM,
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
import {
  ALERT_AT,
  ARRIVALS,
  BEAT,
  BUILD_AT,
  CLOSE_AT,
  FPS,
  GAME_AT,
  LOGO_AT,
  PULL_AT,
  PULL_SECONDS,
  ROUTE_AT,
  UNKNOWN_AT,
  UNKNOWN_ID
} from './timeline'

const TRAY = { x: 1064, y: 688, size: 34 }
const TASKBAR_HEIGHT = 64

export class Film implements Movie {
  private readonly g: G
  private readonly pc = new SamplePc()
  private readonly pcCanvas = document.createElement('canvas')
  private readonly homeCanvas = document.createElement('canvas')
  private readonly shot = document.createElement('canvas')
  private readonly pcView = new PcView(this.pcCanvas, DEFAULT_CASE)
  private readonly homeView: SceneView
  private pcZoom = 1

  private readonly captions: readonly Caption[] = [
    { from: -1, to: GAME_AT - 0.35, lines: ['うちのPC、', '中はどうなってる？'] },
    {
      from: GAME_AT,
      to: PULL_AT - 0.3,
      lines: ['忙しさも、', '熱も、見える。'],
      mark: { text: '熱', color: () => this.pc.color }
    },
    { from: PULL_AT + 0.15, to: BUILD_AT - 0.2, lines: ['そのまま、', '外へ。'] },
    { from: BUILD_AT + 0.1, to: UNKNOWN_AT - 0.3, lines: ['家のつながりも、', '見える。'] },
    {
      from: UNKNOWN_AT,
      to: CLOSE_AT - 0.3,
      lines: ['知らない機器にも、', '気づける。'],
      mark: { text: '知らない機器', color: () => YELLOW }
    },
    { from: CLOSE_AT + 0.35, to: LOGO_AT - 0.45, lines: ['ディスクの異常も、', '知らせる。'] }
  ]

  static async create(canvas: HTMLCanvasElement): Promise<Film> {
    await loadFonts(`${JSON.stringify(sampleData)}映像のデータは架空です台を検出GPU使用率温度℃%°0123456789:^新出入口有線無線不明な機器中はどうなってる？忙しさも熱そのまま外へ知らない機器にも気づけるディスクの異常も知らせるに注意が必要です${PROBLEM_NOTES['bad-sectors']}電源メモリ`)
    return new Film(canvas)
  }

  private constructor(canvas: HTMLCanvasElement) {
    this.g = canvas.getContext('2d')!
    this.pc.setMode('idle')
    const { width, height, ratio } = SCENE
    this.pcView.resize(width, height, ratio, { top: 20, bottom: 20, right: 0 })
    this.pcView.camera.setLeft(TEXT_ROOM)
    this.homeView = new SceneView(this.homeCanvas, buildHome())
    this.homeView.resize(width, height, ratio, { top: 22, bottom: 22, labelTop: 6, labelBottom: 6 })
    this.homeView.camera.setInsets(TEXT_ROOM, 0)
    this.shot.width = canvas.width
    this.shot.height = canvas.height
  }

  /** i番目のコマまで、PCの値を進める。0から順に呼ぶ。 */
  step(i: number): void {
    if (i / FPS >= GAME_AT) this.pc.setMode('game')
    if (i) this.pc.step(1 / FPS, true)
  }

  draw(t: number): void {
    const { g } = this
    g.setTransform(RATIO, 0, 0, RATIO, 0, 0)
    g.globalAlpha = 1
    g.textBaseline = 'alphabetic'
    if (t < CLOSE_AT) this.drawScenes(g, t)
    else if (t < LOGO_AT) this.drawDesk(t)
    else drawEnding(g, t)
    if (t < LOGO_AT) {
      this.drawCaptions(t)
      this.drawNumbers(t)
      this.drawCount(t)
      this.drawNote(t)
    }
    drawGrain(g, Math.round(t * FPS))
  }

  /** PCの模型と家の図。間は、アプリと同じ動きで引く。 */
  private drawScenes(g: G, t: number): void {
    const near = 1 - ramp(t, PULL_AT, PULL_SECONDS)
    const dive = easeInOut(near)
    const show = easeInOut((near - 0.55) / 0.45)
    if (dive < 1) {
      this.drawHome(t, dive)
      g.drawImage(this.homeCanvas, 0, 0, WIDTH, HEIGHT)
    }
    if (show > 0) {
      this.drawPc(t, show)
      g.globalAlpha = Math.min(1, show * 1.6)
      g.drawImage(this.pcCanvas, 0, 0, WIDTH, HEIGHT)
      g.globalAlpha = 1
    }
    drawShade(g)
  }

  private drawPc(t: number, show: number): void {
    const { camera } = this.pcView
    camera.yaw = along(t, [[0, -0.62], [GAME_AT, 0.4], [PULL_AT + PULL_SECONDS, 0.78]])
    // CPUの寄りから始めて、引いていく。ゲームが始まる瞬間と拍に合わせて、少しだけ寄る
    const since = (t - GAME_AT) % (BEAT * 2)
    const beat = t >= GAME_AT && t < PULL_AT ? easeInOut(since / 0.09) * Math.exp(-since * 4.5) * 0.02 : 0
    const zoom = along(t, [[0, 2.7], [GAME_AT - 0.4, 1.14], [PULL_AT, 1.18]]) + beat
    camera.zoomBy(zoom / this.pcZoom)
    this.pcZoom = zoom
    camera.update(this.pc.clock, show, false)
    const away = along(t, [[0, 0], [GAME_AT - 0.4, 1]])
    const [x, y] = camera.project(-0.45 * (1 - away), 0.78 * (1 - away), -0.42 * (1 - away))
    camera.centerX += lerp(742, 688, away) - x
    camera.centerY += lerp(268, 264, away) - y
    this.pcView.draw(this.pc, show, false)
  }

  private drawHome(t: number, dive: number): void {
    const view = this.homeView
    view.selfColor = this.pc.color
    view.selectedId = t >= ROUTE_AT ? UNKNOWN_ID : null
    view.camera.yaw = 0.5 + (t - PULL_AT) * 0.055
    view.camera.zoom = along(t, [[UNKNOWN_AT - 0.6, 0.94], [UNKNOWN_AT + 0.8, 0.99]])
    view.draw(t - PULL_AT, true, dive)
  }

  private drawCaptions(t: number): void {
    for (const c of this.captions) {
      if (t < c.from || t > c.to + 0.3) continue
      const gone = easeInOut(ramp(t, c.to, 0.3))
      c.lines.forEach((line, i) => drawLine(this.g, t, c, line, 318 + i * 78, i * 0.16, gone))
    }
  }

  /** 熱くなっていくときの、大きな数字。 */
  private drawNumbers(t: number): void {
    const { g, pc } = this
    const shown = easeOut((t - GAME_AT - 0.7) / 0.5) * (1 - ramp(t, PULL_AT - 0.35, 0.3))
    if (shown <= 0) return
    const { gpu, gpuTemperature, cpuTemperature } = pc.values
    const items: [string, number, string, number][] = [
      ['CPUの温度', cpuTemperature!, '℃', cpuTemperature!],
      ['GPUの温度', gpuTemperature!, '℃', gpuTemperature!],
      ['GPUの使用率', gpu!, '%', gpu!]
    ]
    const color = rgba(pc.color, 1)
    g.textAlign = 'left'
    items.forEach(([label, value, unit, ratio], i) => {
      const x = LEFT + i * 156
      const y = 486 + (1 - shown) * 18
      g.globalAlpha = shown
      g.fillStyle = DIM
      g.font = `600 19px ${FONT}`
      g.fillText(label, x, y)
      g.fillStyle = INK
      g.font = `700 50px ${FONT}`
      const text = String(Math.round(value))
      g.fillText(text, x, y + 52)
      const width = g.measureText(text).width
      g.fillStyle = DIM
      g.font = `600 22px ${FONT}`
      g.fillText(unit, x + width + 4, y + 52)
      g.fillStyle = '#17343c'
      g.fillRect(x, y + 68, 132, 6)
      g.fillStyle = color
      g.fillRect(x, y + 68, 132 * clamp(ratio / 100), 6)
    })
    g.globalAlpha = 1
  }

  /** 見つかった台数。 */
  private drawCount(t: number): void {
    const { g } = this
    const shown = easeOut((t - BUILD_AT - 0.4) / 0.5) * (1 - ramp(t, CLOSE_AT - 0.35, 0.3))
    if (shown <= 0) return
    const count = this.homeView.foundCount(t - PULL_AT)
    const latest = Math.max(-1, ...ARRIVALS.filter((a) => a.at <= t).map((a) => a.at))
    const pop = Math.exp(-(t - latest) * 9) * 0.1
    g.globalAlpha = shown
    g.fillStyle = INK
    g.font = `700 ${Math.round(66 * (1 + pop))}px ${FONT}`
    g.textAlign = 'left'
    g.fillText(String(count), LEFT, 514)
    const width = g.measureText(String(count)).width
    g.fillStyle = DIM
    g.font = `600 26px ${FONT}`
    g.fillText('台を検出', LEFT + width + 8, 514)
    g.globalAlpha = 1
  }

  private drawNote(t: number): void {
    const { g } = this
    const onDesk = t >= CLOSE_AT
    g.globalAlpha =
      0.75 * (onDesk ? ramp(t, CLOSE_AT + 0.8, 0.3) * (1 - ramp(t, LOGO_AT - 0.5, 0.3)) : easeOut((t - 0.4) / 0.6))
    g.fillStyle = DIM
    g.font = `400 16px ${FONT}`
    g.textAlign = 'left'
    g.fillText('映像のデータは架空です', LEFT, onDesk ? TRAY.y + 6 : 676)
    g.globalAlpha = 1
  }

  /** 窓を閉じた後の画面。通知領域のアイコンから、通知が出る。 */
  private drawDesk(t: number): void {
    const { g } = this
    const back = g.createLinearGradient(0, 0, WIDTH, HEIGHT)
    back.addColorStop(0, '#0a1b22')
    back.addColorStop(1, '#14343e')
    g.fillStyle = back
    g.fillRect(0, 0, WIDTH, HEIGHT)

    const top = HEIGHT - TASKBAR_HEIGHT
    g.fillStyle = 'rgba(5,15,19,.86)'
    g.fillRect(0, top, WIDTH, TASKBAR_HEIGHT)
    g.fillStyle = 'rgba(225,245,246,.12)'
    g.fillRect(0, top, WIDTH, 1)
    g.strokeStyle = DIM
    g.lineWidth = 2.4
    g.beginPath()
    g.moveTo(1002, TRAY.y + 4)
    g.lineTo(1010, TRAY.y - 4)
    g.lineTo(1018, TRAY.y + 4)
    g.stroke()
    g.fillStyle = INK
    g.font = `600 22px ${FONT}`
    g.textAlign = 'center'
    g.fillText('21:30', 1184, TRAY.y + 8)

    const closing = ramp(t, CLOSE_AT, 0.8)
    const landed = t - CLOSE_AT - 0.8
    const alerted = t - ALERT_AT
    if (landed > -0.12) {
      const pop = landed > 0 ? Math.exp(-landed * 6) * 0.35 : 0
      const leaving = easeInOut(ramp(t, LOGO_AT - 0.5, 0.5))
      if (!leaving) drawIcon(g, TRAY.x, TRAY.y, TRAY.size * (1 + pop), 1, 1)
      if (landed > 0 && landed < 0.8) ring(g, TRAY.x, TRAY.y, 20 + easeOut(landed / 0.8) * 46, ICE, 1 - landed / 0.8)
    }
    if (closing < 1) this.drawClosing(t, closing)
    if (alerted > 0) this.drawAlert(t, alerted)

    // 最後は、アイコンが真ん中へ来てロゴになる
    const leaving = easeInOut(ramp(t, LOGO_AT - 0.5, 0.5))
    if (!leaving) return
    g.fillStyle = `rgba(7,21,26,${leaving})`
    g.fillRect(0, 0, WIDTH, HEIGHT)
    const size = lerp(TRAY.size, LOGO.size, leaving)
    drawIcon(g, lerp(TRAY.x, LOGO.x, leaving), lerp(TRAY.y, LOGO.y, leaving), size, 1, 1)
  }

  /** 窓が小さくなり、アイコンに吸い込まれる。 */
  private drawClosing(t: number, closing: number): void {
    const { g } = this
    const s = this.shot.getContext('2d')!
    s.setTransform(RATIO, 0, 0, RATIO, 0, 0)
    this.drawScenes(s, t)
    const p = closing ** 2 * (3 - 2 * closing)
    const width = lerp(WIDTH, 40, p)
    const height = lerp(HEIGHT, 24, p)
    // 下へ落ちる動きを、横より遅らせて弧を描かせる
    const x = lerp(WIDTH / 2, TRAY.x, p ** 0.85) - width / 2
    const y = lerp(HEIGHT / 2, TRAY.y, p ** 1.5) - height / 2
    g.save()
    g.globalAlpha = 1 - ramp(closing, 0.82, 0.18)
    g.beginPath()
    g.roundRect(x, y, width, height, Math.min(18, closing * 90))
    g.save()
    g.clip()
    g.drawImage(this.shot, x, y, width, height)
    g.restore()
    g.strokeStyle = `rgba(98,214,240,${0.6 * Math.min(1, closing * 5)})`
    g.lineWidth = 2
    g.stroke()
    g.restore()
  }

  private drawAlert(t: number, alerted: number): void {
    const { g } = this
    const p = easeOut(alerted / 0.5)
    const [width, height] = [586, 214]
    const x = 656 + (1 - p) * 660
    const y = 414
    g.save()
    g.globalAlpha = 1 - ramp(t, LOGO_AT - 0.55, 0.3)
    g.shadowColor = 'rgba(0,0,0,.5)'
    g.shadowBlur = 40
    g.beginPath()
    g.roundRect(x, y, width, height, 16)
    g.fillStyle = '#10262e'
    g.fill()
    g.shadowColor = 'transparent'
    g.strokeStyle = 'rgba(225,245,246,.22)'
    g.lineWidth = 1.5
    g.stroke()
    drawIcon(g, x + 40, y + 38, 30, 1, 1)
    g.textAlign = 'left'
    g.fillStyle = DIM
    g.font = `600 18px ${FONT}`
    g.fillText(APP_NAME, x + 66, y + 45)
    caution(g, x + 44, y + 90, 17)
    g.fillStyle = INK
    g.font = `700 31px ${FONT}`
    g.fillText('ディスクに注意が必要です', x + 72, y + 101)
    g.fillStyle = '#c9dde0'
    g.font = `400 22px ${FONT}`
    // 文の切れ目で改行する
    const [what, advice] = PROBLEM_NOTES['bad-sectors'].split(/(?<=。)/)
    g.fillText(`D:(HDD) ${what}`, x + 26, y + 148)
    g.fillText(advice!, x + 26, y + 181)
    g.restore()
    if (t < LOGO_AT - 0.5) caution(g, TRAY.x + 13, TRAY.y + 10, 9)
    if (alerted < 0.9) ring(g, TRAY.x, TRAY.y, 20 + easeOut(alerted / 0.9) * 60, YELLOW, 1 - alerted / 0.9)
  }
}

/** 見本の機器に、知らない機器を1台足した家。見つかる時刻は、拍に合わせる。 */
function buildHome(): SceneModel {
  const times = new Map(ARRIVALS.map((a) => [a.id, a.at - PULL_AT]))
  const network = parseNetwork(sampleData)
  const phone = network.devices.find((d) => d.id === 'ph1')!
  const devices = network.devices.map((d) => ({ ...d, foundAt: times.get(d.id) }))
  devices.push({
    ...phone,
    id: UNKNOWN_ID,
    name: '不明な機器',
    kind: 'unknown',
    ip: '192.168.1.150',
    position: { x: -2.7, z: 2.9 },
    size: { width: 0.6, height: 0.6, depth: 0.6 },
    labelPriority: 0,
    isNew: true,
    foundAt: times.get(UNKNOWN_ID)
  })
  const missing = devices.filter((d) => d.foundAt === undefined && !d.isSelf)
  if (missing.length) throw new Error(`時刻のない機器: ${missing.map((d) => d.id).join()}`)
  return SceneModel.forSample({ ...network, devices } as typeof network)
}

/** 「注意」の印。アプリと同じ、黄色い三角。 */
function caution(g: G, x: number, y: number, r: number): void {
  g.beginPath()
  g.moveTo(x, y - r)
  g.lineTo(x + r * 1.1, y + r * 0.85)
  g.lineTo(x - r * 1.1, y + r * 0.85)
  g.closePath()
  g.lineJoin = 'round'
  g.strokeStyle = '#10262e'
  g.lineWidth = r * 0.35
  g.stroke()
  g.fillStyle = rgba(YELLOW, 1)
  g.fill()
  g.fillStyle = '#1d1503'
  g.fillRect(x - r * 0.1, y - r * 0.42, r * 0.2, r * 0.68)
  g.fillRect(x - r * 0.1, y + r * 0.4, r * 0.2, r * 0.2)
}

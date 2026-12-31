/** 5本目のPVの、架空のデスクトップ。アイコン、タスクバーと、壁紙に出るアプリの一覧。 */
import { formatBytes } from '../src/renderer/src/bytes'
import { rgba, type Rgb } from '../src/renderer/src/color'
import { readouts, type PcModel } from '../src/renderer/src/pc/model'
import { easeOut, easeOutBack } from '../src/renderer/src/scene/geometry'
import type { App } from '../src/renderer/src/tank/creature'
import { PANEL_ROOM, sortApps } from '../src/renderer/src/tank/list'
import { cpuShare, type RowIcons } from '../src/renderer/src/tank/rows'
import { LIST_TOP, rowsFor } from '../src/renderer/src/wall/fit'
import { ICON_GAP, PRESS_AT, PULL_AT } from './wall-timeline'
import { DIM, drawIcon, FONT, HEIGHT, INK, ramp, SCENE, WIDTH, type G } from './parts'

export const TASKBAR = 48
const SCALE = WIDTH / SCENE.width

interface Icon {
  label: string
  color: readonly [Rgb, Rgb]
  /** 24×24の枠に描く形。 */
  shape: string
}

const ICONS: readonly Icon[] = [
  { label: 'ごみ箱', color: [[92, 120, 132], [52, 74, 84]], shape: 'M6 8h12l-1.2 12H7.2zM4.6 5.4h14.8M9.6 5.4V3.6h4.8v1.8' },
  { label: '作業', color: [[255, 196, 92], [226, 148, 44]], shape: 'M3.6 6.4h6l2 2.4h8.8v10.4H3.6z' },
  { label: '写真', color: [[120, 190, 255], [62, 112, 220]], shape: 'M4 5.4h16v13.2H4zM4 16l5-5 4 4 2.4-2.4L20 17M15.4 8.8v.1' },
  { label: 'Codepad', color: [[150, 130, 255], [92, 70, 214]], shape: 'M9 7l-5 5 5 5M15 7l5 5-5 5' },
  { label: 'スターハーバー', color: [[255, 128, 150], [196, 52, 96]], shape: 'M12 3l2.4 6.4L21 12l-6.6 2.6L12 21l-2.4-6.4L3 12l6.6-2.6z' }
]
const DOCK: readonly number[] = [1, 3, 2, 4]

const CELL = { x: 66, y: 62, gap: 112, size: 56 }
/** 押すアイコンと、その真ん中。 */
const PRESSED = 2
export const PRESSED_AT = [CELL.x + 6, CELL.y + PRESSED * CELL.gap + 4] as const

function drawGlyph(g: G, { color, shape }: Icon, x: number, y: number, size: number): void {
  g.save()
  g.translate(x - size / 2, y - size / 2)
  const back = g.createLinearGradient(0, 0, 0, size)
  back.addColorStop(0, rgba(color[0], 1))
  back.addColorStop(1, rgba(color[1], 1))
  g.fillStyle = back
  g.beginPath()
  g.roundRect(0, 0, size, size, size * 0.23)
  g.fill()
  g.scale(size / 24, size / 24)
  g.translate(12, 12)
  g.scale(0.72, 0.72)
  g.translate(-12, -12)
  g.strokeStyle = '#ffffff'
  g.lineWidth = 1.9
  g.lineCap = 'round'
  g.lineJoin = 'round'
  g.stroke(new Path2D(shape))
  g.restore()
}

function write(g: G, text: string, x: number, y: number, font: string, fill: string, align: CanvasTextAlign = 'left'): void {
  g.font = `${font} ${FONT}`
  g.fillStyle = fill
  g.textAlign = align
  g.fillText(text, x, y)
}

/** アイコンとタスクバー。shownは、出ている度合い(0〜1)。 */
export function drawDesk(g: G, t: number, shown: number): void {
  if (shown <= 0) return
  ICONS.forEach((icon, i) => {
    const p = ramp(t, PULL_AT + 0.3 + i * ICON_GAP, 0.32)
    if (p <= 0) return
    const y = CELL.y + i * CELL.gap
    const since = t - PRESS_AT
    g.save()
    g.globalAlpha = Math.min(1, p * 2.5) * shown
    if (i === PRESSED && since > -0.3) {
      // マウスを乗せると薄く、押すと濃くなる
      const strength = since < 0 ? 0.14 * ramp(since, -0.3, 0.15) : 0.3
      g.beginPath()
      g.roundRect(CELL.x - 54, y - 40, 108, 102, 6)
      g.fillStyle = `rgba(150,215,240,${strength})`
      g.fill()
      g.strokeStyle = `rgba(180,230,250,${strength * 1.8})`
      g.lineWidth = 1.2
      g.stroke()
    }
    g.shadowColor = 'rgba(0,0,0,.55)'
    g.shadowBlur = 10
    drawGlyph(g, icon, CELL.x, y, CELL.size * easeOutBack(p))
    g.shadowColor = 'rgba(0,0,0,.95)'
    g.shadowBlur = 6
    write(g, icon.label, CELL.x, y + 50, '600 15px', INK, 'center')
    g.restore()
  })

  const rise = easeOut(ramp(t, PULL_AT + 0.25, 0.5))
  const y = HEIGHT - TASKBAR * rise
  g.save()
  g.globalAlpha = shown
  g.fillStyle = 'rgba(13,27,34,.9)'
  g.fillRect(0, y, WIDTH, TASKBAR)
  g.fillStyle = 'rgba(190,235,245,.16)'
  g.fillRect(0, y, WIDTH, 1)
  const middle = y + TASKBAR / 2
  const left = WIDTH / 2 - (DOCK.length * 46) / 2
  g.strokeStyle = '#9fe6f5'
  g.lineWidth = 4
  g.beginPath()
  g.arc(left, middle, 9.5, 0, 7)
  g.stroke()
  DOCK.forEach((n, i) => drawGlyph(g, ICONS[n]!, left + 46 * (i + 1), middle, 29))
  drawIcon(g, WIDTH - 126, middle, 30, 1, 1)
  write(g, '21:30', WIDTH - 22, middle - 3, '400 15px', INK, 'right')
  write(g, '2026/12/31', WIDTH - 22, middle + 16, '400 14px', INK, 'right')
  g.restore()
}

export interface Listed {
  apps: ReadonlyMap<string, App>
  icons: RowIcons
  cores: number
}

/** 壁紙の右の、アプリの一覧。形と言葉は、src/renderer/wall.htmlとstyle.cssに合わせる。 */
export function drawList(g: G, { apps, icons, cores }: Listed, alpha: number): void {
  if (alpha <= 0) return
  const own = [...apps.values()].filter((app) => app.kind !== 'shrimp')
  const count = rowsFor(SCENE.height, { top: 0, bottom: TASKBAR / SCALE, left: 0, right: 0 }, 0)
  const rows = sortApps(own, 'memory', (app) => app.name).slice(0, count)
  const used = [...apps.values()].reduce((sum, app) => sum + app.memory, 0)
  const total = 64 * 1024 ** 3
  const width = PANEL_ROOM - 28
  g.save()
  g.globalAlpha = alpha
  g.scale(SCALE, SCALE)
  g.translate(SCENE.width - 20 - width, LIST_TOP)
  g.beginPath()
  g.roundRect(0, 0, width, 90 + rows.length * 32, 6)
  g.fillStyle = 'rgba(5,17,21,.82)'
  g.fill()
  g.strokeStyle = '#24434b'
  g.lineWidth = 1
  g.stroke()
  write(g, 'アプリ', 14, 26, '600 14px', INK)
  write(g, `${own.length}種類`, width - 14, 26, '400 13px', DIM, 'right')
  write(g, 'メモリ', 14, 60, '400 13px', DIM)
  const [value, unit] = [formatBytes(used), ` / ${formatBytes(total).replace('.0', '')}`]
  write(g, unit, width - 14, 60, '400 13px', DIM, 'right')
  const room = g.measureText(unit).width
  write(g, value, width - 14 - room, 60, '600 20px', INK, 'right')
  g.fillStyle = '#1d3a42'
  g.fillRect(14, 68, width - 28, 4)
  g.fillStyle = '#62d6f0'
  g.fillRect(14, 68, ((width - 28) * used) / total, 4)
  rows.forEach((app, i) => {
    const y = 84 + i * 32
    const busy = (app.cpu ?? 0) > 0
    g.save()
    g.translate(14, y + 6)
    g.strokeStyle = rgba(app.look.color, 1)
    g.lineWidth = 1.4
    g.lineCap = 'round'
    g.lineJoin = 'round'
    g.stroke(new Path2D(icons[app.kind]))
    g.restore()
    write(g, app.name, 39, y + 21, '400 13px', INK)
    const { width: long } = g.measureText(app.name)
    if (app.count > 1) write(g, `×${app.count}`, 45 + long, y + 21, '400 13px', DIM)
    write(g, cpuShare(app.cpu ?? 0, cores).replace('未満', ''), width - 77, y + 21, busy ? '600 13px' : '400 13px', busy ? INK : DIM, 'right')
    write(g, formatBytes(app.memory), width - 14, y + 21, '400 13px', DIM, 'right')
  })
  g.restore()
}

/** 壁紙のPCの中身の、下に並ぶ数字。 */
export function drawReadouts(g: G, pc: PcModel, alpha: number): void {
  if (alpha <= 0) return
  const all = readouts(pc, true)
  const [left, right] = [180, WIDTH - 40]
  const each = (right - left) / all.length
  g.save()
  g.globalAlpha = alpha
  all.forEach(({ label, value, unit, note, ratio, color }, i) => {
    const [x, y] = [left + i * each, HEIGHT - TASKBAR - 148]
    write(g, label, x, y, '400 17px', DIM)
    write(g, value, x, y + 40, '600 36px', INK)
    const { width } = g.measureText(value)
    write(g, unit, x + width + 4, y + 40, '400 17px', DIM)
    g.fillStyle = '#17343c'
    g.fillRect(x, y + 52, each - 26, 5)
    g.fillStyle = rgba(color, 1)
    g.fillRect(x, y + 52, ((each - 26) * ratio) / 100, 5)
    write(g, note, x, y + 78, '400 14px', DIM)
  })
  g.restore()
}

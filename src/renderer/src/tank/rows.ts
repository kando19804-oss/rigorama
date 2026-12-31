import type { Creature } from '../../../shared/processes'
import { formatBytes } from '../bytes'
import { rgba, type Rgb } from '../color'
import { create } from '../dom'
import type { App } from './creature'

/** 働いていないエビの、殻の色。 */
const SHELL: Rgb = [130, 180, 188]
/** 行の頭に付ける、生き物の形。 */
const SHAPES: Record<Creature, string> = {
  small: 'M2 10q6-3 12 0q-6 3-12 0zM14 10l4-2.6v5.2z',
  fish: 'M2 10q5-6.5 11 0q-6 6.5-11 0zM13 10l5-4v8z',
  big: 'M1 10q6-8.5 13 0q-7 8.5-13 0zM14 10l5-6.5q-1.8 6.5 0 13z',
  shrimp: 'M3 8q7-6 12 1q2 4-1 7M3 8q3 4 9 3M3 8L1 3M6 11v4M9 11.4v4'
}

/** PC全体に対する割合。 */
export function cpuShare(cpu: number, cores: number): string {
  const share = cpu / cores
  return share <= 0 ? '0%' : share < 0.1 ? '0.1%未満' : `${share.toFixed(1)}%`
}

export const put = (node: HTMLElement, text: string): void => {
  if (node.textContent !== text) node.textContent = text
}

function shapeIcon({ kind, look }: App): SVGElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  svg.setAttribute('viewBox', '0 0 20 20')
  svg.setAttribute('aria-hidden', 'true')
  svg.style.color = rgba(kind === 'shrimp' ? SHELL : look.color, 1)
  const path = document.createElementNS(svg.namespaceURI!, 'path')
  path.setAttribute('d', SHAPES[kind])
  svg.append(path)
  return svg as SVGElement
}

/** 要注意のものの行。 */
export interface CareRow {
  button: HTMLButtonElement
  name: HTMLElement
  reason: HTMLElement
}

export function careRow(app: App): CareRow {
  const [name, reason] = [create('b', ''), create('i', '')]
  return { button: create('button', '', shapeIcon(app), name, reason), name, reason }
}

/** アプリの行。 */
export interface AppRow {
  button: HTMLButtonElement
  name: HTMLElement
  count: HTMLElement
  cpu: HTMLElement
  memory: HTMLElement
}

export function appRow(app: App): AppRow {
  const row = { name: create('b', ''), count: create('i', ''), cpu: create('span', 'cpu'), memory: create('span', '') }
  const who = create('span', 'who', row.name, row.count)
  return { button: create('button', '', shapeIcon(app), who, row.cpu, row.memory), ...row }
}

/** nameは、画面に出す名前。 */
export function writeRow(row: AppRow, app: App, name: string, cores: number): void {
  put(row.name, name)
  put(row.count, app.count > 1 ? `×${app.count}` : '')
  put(row.cpu, app.cpu === null ? '―' : cpuShare(app.cpu, cores).replace('未満', ''))
  put(row.memory, formatBytes(app.memory))
  row.button.classList.toggle('working', (app.cpu ?? 0) > 0)
}

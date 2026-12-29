import type { Genre } from '../../../shared/city-genre'
import { rgba, type Rgb } from '../color'
import { create } from '../dom'
import type { Tower } from './model'

export const GENRE_LABELS: Record<Genre, string> = {
  game: 'ゲーム',
  video: '動画',
  music: '音楽',
  docs: '書類',
  tool: 'ツール',
  store: '圧縮など'
}

/** カジノのネオンの色。ビルごとに替える。 */
export const NEON: readonly [Rgb, Rgb, Rgb] = [
  [255, 84, 180],
  [172, 120, 255],
  [255, 198, 84]
]
const COLORS: Record<Exclude<Genre, 'game'>, Rgb> = {
  video: [112, 150, 255],
  music: [104, 255, 150],
  docs: [226, 236, 242],
  tool: [142, 186, 196],
  store: [206, 176, 128]
}

export const neonOf = (id: number): Rgb => NEON[id % 3]!
export const genreColor = (genre: Genre, id = 0): Rgb => (genre === 'game' ? neonOf(id) : COLORS[genre])

const ICONS: Record<Genre, string> = {
  // サイコロ
  game: 'M3.5 3.5h13v13h-13zM7 6.6a.4.4 0 1 0 .01 0zM13 6.6a.4.4 0 1 0 .01 0zM10 9.6a.4.4 0 1 0 .01 0zM7 12.6a.4.4 0 1 0 .01 0zM13 12.6a.4.4 0 1 0 .01 0z',
  video: 'M2 4h16v11H2zM8 7v5l4.5-2.5zM5 18h10',
  music: 'M3 18v-6M7 18V6M11 18v-9M15 18V3',
  docs: 'M4 19V3h12v16M7 6h2M11 6h2M7 10h2M11 10h2M7 14h2M11 14h2',
  tool: 'M2 19V9l5 3V9l5 3V9h1V2h3v7h2v10z',
  store: 'M2 19V8l8-5 8 5v11M6 19v-8h8v8M6 14h8M6 16.5h8'
}

/** 種類を表す小さい絵。 */
export function genreIcon(genre: Genre): SVGSVGElement {
  const space = 'http://www.w3.org/2000/svg'
  const icon = document.createElementNS(space, 'svg')
  const path = document.createElementNS(space, 'path')
  icon.setAttribute('viewBox', '0 0 20 20')
  icon.setAttribute('aria-hidden', 'true')
  icon.style.color = rgba(genreColor(genre), 1)
  path.setAttribute('d', ICONS[genre])
  icon.append(path)
  return icon
}

/** 建っているビルの、種類ごとの容量の合計。大きい順。 */
export function genreTotals(towers: readonly Tower[]): { genre: Genre; size: number }[] {
  const totals = new Map<Genre, number>()
  for (const { building } of towers) {
    if (building.genre) totals.set(building.genre.name, (totals.get(building.genre.name) ?? 0) + building.size)
  }
  return [...totals].map(([genre, size]) => ({ genre, size })).sort((a, b) => b.size - a.size)
}

export const genreRow = (genre: Genre, size: string): HTMLLIElement =>
  create('li', '', genreIcon(genre), create('b', '', GENRE_LABELS[genre]), create('span', '', size))

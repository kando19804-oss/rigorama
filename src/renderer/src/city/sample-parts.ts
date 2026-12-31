import type { Genre } from '../../../shared/city-genre'

/** 見本のドライブを書くための部品。 */

export interface Item {
  name: string
  gb: number
  /** 1GBあたりのファイルの数。 */
  density: number
  genre: Genre | null
  children: Item[]
}

export interface Block {
  name: string
  /** 小さいものも含めた、1つ下のフォルダーの数。 */
  folders: number
  /** ドライブ直下のファイル。 */
  root?: boolean
  locked?: boolean
  /** 中を調べず、大きさ(GB)だけを出すなら、その大きさ。 */
  sized?: number
  items: Item[]
}

/** 「名前 容量」を読点で区切ったもの。1つだけ種類が違えば、「名前 容量|種類」と書く。 */
export const items = (density: number, text: string, all: Genre | null = null): Item[] =>
  text.split('、').map((entry) => {
    const [body, own] = entry.split('|') as [string, Genre?]
    const at = body.lastIndexOf(' ')
    const [name, gb] = [body.slice(0, at), Number(body.slice(at + 1))]
    return { name, gb, density, genre: own ?? all, children: [] }
  })
export const holding = (name: string, ...children: Item[]): Item => ({ name, gb: 0, density: 0, genre: null, children })
export const block = (name: string, folders: number, ...all: Item[]): Block => ({ name, folders, items: all })
export const locked = (name: string): Block => ({ name, folders: 0, locked: true, items: [] })

/** 見本のドライブ1つ。 */
export interface SampleDrive {
  /** 調べ終わるまでの時間(秒)。 */
  seconds: number
  blocks: Block[]
}

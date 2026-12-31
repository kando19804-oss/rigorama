import type { Platform } from '../../shared/platform'
import { MAC_PAGE, wordingFor } from '../../shared/wording'
import { create } from './dom'

const { platform = 'windows' } = (globalThis as { rigorama?: { platform?: Platform } }).rigorama ?? {}

export const onMac = platform === 'mac'
/** 今のOSに合わせた文。 */
export const words = wordingFor(platform)

/** 最初に1度だけ呼ぶ。画面の最初の文を、今のOSに合わせる。 */
export function fitPage(page: Document): void {
  if (!onMac) return
  const find = (place: string): HTMLElement => {
    const found = page.querySelector<HTMLElement>(place)
    if (!found) throw new Error(`${place} がない`)
    return found
  }
  for (const [place, text] of Object.entries(MAC_PAGE.labels)) find(place).setAttribute('aria-label', text)
  for (const [place, text] of Object.entries(MAC_PAGE.texts)) find(place).textContent = text
  for (const [place, texts] of Object.entries(MAC_PAGE.lists)) {
    find(place).replaceChildren(...texts.map((text) => create('li', '', text)))
  }
  for (const place of MAC_PAGE.hidden) find(place).hidden = true
}

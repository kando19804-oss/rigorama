import { basename } from 'node:path'
import type { Creature } from '../../shared/processes'
import { isGame, type ProcessRules } from '../pc/processes'
import { isRemote, readMounts } from './mounts'

const BROWSERS = new Set([
  ...['safari', 'safari technology preview', 'google chrome', 'google chrome beta', 'google chrome canary'],
  ...['chromium', 'firefox', 'firefox developer edition', 'microsoft edge', 'brave browser', 'vivaldi', 'opera'],
  ...['arc', 'dia', 'orion', 'zen', 'floorp', 'librewolf', 'waterfox', 'duckduckgo', 'tor browser']
])

/** macOSが使う場所。最初から入っているアプリ(/System/Applications)は、ふつうのアプリと同じに扱う。 */
const SYSTEM_PLACES = ['/System/', '/usr/', '/sbin/', '/bin/', '/Library/Apple/']
/** /usrの下でも、本人が入れたもの。 */
const OWN_PLACES = ['/System/Applications/', '/usr/local/']

/** 場所を、いちばん外側のアプリ(.app)までにする。アプリの中のものでなければ、そのまま返す。 */
export const bundleOf = (path: string): string => /^.*?\/[^/]+\.app(?=\/)/i.exec(path)?.[0] ?? path

export const isBundle = (path: string): boolean => /\.app$/i.test(path)

/** 画面に出す名前。 */
export const nameOf = (path: string): string => basename(path).replace(/\.app$/i, '')

export function creatureOf(name: string, path: string | null): Creature | null {
  if (BROWSERS.has(name.toLowerCase())) return 'small'
  if (!path) return null
  const isIn = (places: readonly string[]): boolean => places.some((place) => path.startsWith(place))
  if (isIn(SYSTEM_PLACES) && !isIn(OWN_PLACES)) return 'shrimp'
  return isGame(name.toLowerCase(), path.toLowerCase().split('/').slice(0, -1)) ? 'big' : 'fish'
}

export const MAC_RULES: ProcessRules = {
  ignored: new Set(),
  kindOf: creatureOf,
  isProgram: (path, { name }) => nameOf(path) === name,
  isLocal: (path) => path.startsWith('/') && !isRemote(path, readMounts())
}

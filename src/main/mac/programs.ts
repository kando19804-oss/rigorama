import { join } from 'node:path'
import type { Programs, VersionInfo } from '../pc/programs'
import { isBundle } from './apps'
import { readCommand } from './command'
import { parsePlist, textField, type Plist } from './plist'

const PLIST_TOOL = '/usr/bin/plutil'
const TIMEOUT = 8000
const MAX_COMPANY = 60

/** App Storeの分類。アプリが、自分で名乗っている。 */
const CATEGORIES: Readonly<Record<string, string>> = {
  business: 'ビジネス',
  'developer-tools': '開発ツール',
  education: '教育',
  entertainment: 'エンターテインメント',
  finance: 'ファイナンス',
  games: 'ゲーム',
  'graphics-design': 'グラフィックとデザイン',
  'healthcare-fitness': 'ヘルスケアとフィットネス',
  lifestyle: 'ライフスタイル',
  medical: 'メディカル',
  music: 'ミュージック',
  news: 'ニュース',
  photography: '写真',
  productivity: '仕事効率化',
  reference: '辞書と参考資料',
  'social-networking': 'ソーシャルネットワーキング',
  sports: 'スポーツ',
  travel: '旅行',
  utilities: 'ユーティリティ',
  video: 'ビデオ',
  weather: '天気'
}

/** 著作権の表示から、会社名だけを取り出す。短くまとまらなければnull。 */
export function companyIn(copyright: string): string | null {
  const year = String.raw`(?:19|20)\d\d(?:\s*[-–—,]\s*(?:(?:19|20)?\d\d|present))*`
  const name = copyright
    .split(/[\r\n]/)[0]!
    .replace(/^.*?(?=copyright|©|\(c\))/i, '') // 前に、版の番号が付いていることがある
    .replace(/copyright|©|\(c\)/gi, ' ')
    .replace(new RegExp(`${year},?`, 'gi'), ' ')
    .replace(/[.,]?\s*all rights reserved.*$/i, ' ')
    .replace(/^\s*by\s/i, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[\s,.\-–—]+|[\s,\-–—]+$/g, '')
  return name && name.length <= MAX_COMPANY ? name : null
}

export function describeApp(info: Plist | null): VersionInfo {
  const category = textField(info, 'LSApplicationCategoryType')?.replace(/^public\.app-category\./, '') ?? ''
  const isGame = category.endsWith('-games')
  const copyright = textField(info, 'NSHumanReadableCopyright') ?? textField(info, 'CFBundleGetInfoString')
  return {
    description: CATEGORIES[isGame ? 'games' : category] ?? null,
    company: copyright && /copyright|©|\(c\)/i.test(copyright) ? companyIn(copyright) : null
  }
}

/** pathOfは、番号からアプリか実行ファイルの場所を調べる口。 */
export const openPrograms = (pathOf: (pid: number) => string | null): Programs => ({
  pathOf,
  services: () => new Map(),
  servicePath: () => null,
  async versionOf(path) {
    if (!isBundle(path)) return null
    const file = join(path, 'Contents/Info.plist')
    return describeApp(parsePlist(await readCommand(PLIST_TOOL, ['-convert', 'xml1', '-o', '-', '--', file], TIMEOUT)))
  }
})

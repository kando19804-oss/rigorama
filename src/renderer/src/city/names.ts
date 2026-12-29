import type { CityBlock, CityBuilding } from '../../../shared/city'
import { REST_NAME, ROOT_BLOCK_NAME } from '../../../shared/city-tally'

/** どのPCにもある名前。隠している間も、これだけは残す。ここにないものは、すべて隠す。 */
const COMMON_NAMES = new Set(
  [
    // ドライブのいちばん上
    ...['Program Files', 'Program Files (x86)', 'ProgramData', 'Users', 'Windows', 'Windows.old'],
    ...['PerfLogs', 'Recovery', 'System Volume Information', '$Recycle.Bin', '$WinREAgent', 'inetpub'],
    ...['hiberfil.sys', 'pagefile.sys', 'swapfile.sys', 'DumpStack.log', 'DumpStack.log.tmp'],
    // Windowsの中
    ...['assembly', 'Boot', 'CSC', 'Fonts', 'Globalization', 'INF', 'Installer', 'Logs', 'Microsoft.NET'],
    ...['Panther', 'Prefetch', 'servicing', 'SoftwareDistribution', 'Speech', 'Speech_OneCore', 'System32'],
    ...['SystemApps', 'SystemTemp', 'SysWOW64', 'Temp', 'Web', 'WinSxS'],
    // アプリと、使う人のフォルダー
    ...['Common Files', 'Microsoft', 'Package Cache', 'Packages', 'Windows Defender', 'WindowsApps'],
    ...['AppData', 'Local', 'LocalLow', 'Roaming', 'Default', 'Public', 'OneDrive'],
    ...['Contacts', 'Desktop', 'Documents', 'Downloads', 'Favorites', 'Music', 'Pictures', 'Videos'],
    ...[REST_NAME, ROOT_BLOCK_NAME]
  ].map((name) => name.toLowerCase())
)

const isCommon = (name: string): boolean => COMMON_NAMES.has(name.toLowerCase())

/** 街に出す名前。隠している間は、「フォルダー 1」のような呼び名に変える。 */
export class CityNames {
  masked = false
  /** 種類ごとの、名前と呼び名の番号。 */
  private readonly numbers = new Map<string, Map<string, number>>()

  /** 別の街に移るときに、呼び名の番号を1から振り直す。 */
  forget(): void {
    this.numbers.clear()
  }

  block({ id, name }: CityBlock): string {
    return this.show('街区', String(id), name)
  }

  building({ id, kind, name }: CityBuilding): string {
    // 分かれたビルは番号を引き継ぐが、中身は別のフォルダーになるので、呼び名も変える
    const shown = this.show(kind === 'file' ? 'ファイル' : 'フォルダー', `${id} ${name}`, name)
    return kind === 'files' ? `${shown}の直下` : shown
  }

  /** ビルの中の、大きいもの。 */
  item(name: string, index: number): string {
    return this.masked && !isCommon(name) ? `中のもの ${index + 1}` : name
  }

  private show(label: string, key: string, name: string): string {
    if (!this.masked || isCommon(name)) return name
    let known = this.numbers.get(label)
    if (!known) this.numbers.set(label, (known = new Map()))
    let number = known.get(key)
    if (number === undefined) known.set(key, (number = known.size + 1))
    return `${label} ${number}`
  }
}

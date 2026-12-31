import type { CityBlock, CityBuilding } from '../../../shared/city'
import { REST_NAME, ROOT_BLOCK_NAME } from '../../../shared/city-tally'
import { NameMask } from '../name-mask'
import { onMac } from '../os'

/** どのWindowsにもある名前。 */
const WINDOWS_NAMES = [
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
  ...['Contacts', 'Desktop', 'Documents', 'Downloads', 'Favorites', 'Music', 'Pictures', 'Videos']
]

/** どのMacにもある名前。 */
const MAC_NAMES = [
  ...['macOS', 'Applications', 'Library', 'System', 'Users', 'Shared', 'Volumes', 'private', 'opt', 'usr', 'cores'],
  ...['.DocumentRevisions-V100', '.Spotlight-V100', '.fseventsd', '.TemporaryItems', '.Trashes', '.Trash'],
  ...['.PreviousSystemInformation', 'MobileSoftwareUpdate', 'var', 'tmp', 'etc', 'Utilities'],
  ...['Desktop', 'Documents', 'Downloads', 'Movies', 'Music', 'Pictures', 'Public', 'Developer'],
  ...['Application Support', 'Audio', 'Caches', 'Containers', 'Group Containers', 'Mobile Documents', 'CloudStorage'],
  ...['Fonts', 'Frameworks', 'Logs', 'Mail', 'Messages', 'Metadata', 'Photos', 'Preferences', 'Printers', 'Updates'],
  ...['Mail.app', 'Safari.app', 'Notes.app', 'Photos.app']
]

/** 街に出す名前。隠している間は、「フォルダー 1」のような呼び名に変える。 */
export class CityNames extends NameMask {
  constructor() {
    super([...(onMac ? MAC_NAMES : WINDOWS_NAMES), REST_NAME, ROOT_BLOCK_NAME])
  }

  /** Macでは、本人が付けた名前なので隠す。Windowsでは「C:」のような、どのPCにもある名前。 */
  drive(name: string): string {
    return onMac && this.masked ? 'ディスク' : name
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
    return this.hides(name) ? `中のもの ${index + 1}` : name
  }
}

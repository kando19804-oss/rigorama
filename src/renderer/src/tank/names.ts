import { APP_NAME } from '../../../shared/app'
import { NameMask } from '../name-mask'
import type { App } from './creature'

/** Windowsの裏方。どのPCにもあるので、名前を見せても、使っているアプリは分からない。 */
const WINDOWS_NAMES = [
  ...['System', 'svchost', 'services', 'smss', 'csrss', 'wininit', 'winlogon', 'lsass', 'LsaIso', 'fontdrvhost'],
  ...['dwm', 'explorer', 'sihost', 'taskhostw', 'ctfmon', 'conhost', 'dllhost', 'RuntimeBroker', 'spoolsv'],
  ...['SearchIndexer', 'SearchHost', 'SearchProtocolHost', 'SearchFilterHost', 'audiodg', 'WmiPrvSE', 'WUDFHost'],
  ...['StartMenuExperienceHost', 'ShellExperienceHost', 'ShellHost', 'TextInputHost', 'ApplicationFrameHost'],
  ...['SystemSettings', 'Taskmgr', 'LockApp', 'smartscreen', 'dasHost', 'CompatTelRunner', 'TiWorker'],
  ...['TrustedInstaller', 'SgrmBroker', 'MsMpEng', 'MpDefenderCoreService', 'NisSrv'],
  ...['SecurityHealthService', 'SecurityHealthSystray']
]

/** 水槽、森、星空に出す名前。隠している間は、「アプリ 1」のような呼び名に変える。 */
export class TankNames extends NameMask {
  constructor() {
    super([...WINDOWS_NAMES, APP_NAME, `${APP_NAME}.Sensors`])
  }

  /** 後から種類が変わっても、番号は変えない。 */
  app({ name }: App): string {
    return this.show('アプリ', name.toLowerCase(), name)
  }
}

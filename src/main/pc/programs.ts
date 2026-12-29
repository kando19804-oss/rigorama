import koffi from 'koffi'
import { system32 } from '../system32'
import { inBackground } from './disk-io'

/** 動いているプログラムの正体を調べる口。テストでは差し替える。 */
export interface Programs {
  /** 実行ファイルの場所。許可がないか、もう終わっていればnull。 */
  pathOf(pid: number): string | null
  /** 動いているサービス。プロセスの番号ごとにまとめる。 */
  services(): Map<number, Service[]>
  /** サービスの一覧に書かれた、実行ファイルの場所。 */
  servicePath(service: string): string | null
  /** バージョン情報。ファイルの中のほかの部分は読まない。 */
  versionOf(path: string): Promise<VersionInfo | null>
}

export interface Service {
  /** Windowsの中での名前。 */
  name: string
  /** 画面に出す名前。 */
  label: string
}

export interface VersionInfo {
  description: string | null
  company: string | null
}

/** 名前と使用時間のような、当たり障りのない情報だけを尋ねる権限。止める権限は求めない。 */
const QUERY_LIMITED = 0x1000
const MAX_PATH_LENGTH = 32768
const CONNECT_AND_LIST = 0x0001 | 0x0004
const QUERY_CONFIG = 0x0001
const ANY_SERVICE = 0x30
const RUNNING = 1
/** サービス1件の大きさと、その中の番号の位置。名前と表示名のアドレス(8+8)の後に、状態が続く。 */
const SERVICE_SIZE = 56
const SERVICE_PID = 44
/** QueryServiceConfigWが返す大きさの上限と、その中の、場所のアドレスの位置。 */
const CONFIG_SIZE = 8192
const CONFIG_COMMAND = 16
/** バージョン情報は、ふつう数KB。おかしなファイルで、メモリを使い切らないようにする。 */
const MAX_VERSION_SIZE = 2 ** 20
/** 使う言葉の表がないファイルで試す、よくある組み合わせ。 */
const USUAL_LANGUAGES = ['040904b0', '040904e4', '000004b0']

/** 管理者の許可が要らない範囲だけを使う。 */
export function openPrograms(): Programs {
  const kernel = koffi.load(system32('kernel32.dll'))
  const service = koffi.load(system32('advapi32.dll'))
  const version = koffi.load(system32('version.dll'))

  const openProcess = kernel.func('intptr __stdcall OpenProcess(uint32 access, bool inherit, uint32 pid)')
  const closeHandle = kernel.func('bool __stdcall CloseHandle(intptr handle)')
  const imageName = kernel.func(
    'bool __stdcall QueryFullProcessImageNameW(intptr process, uint32 flags, void *name, _Inout_ uint32 *size)'
  )
  const openManager = service.func('intptr __stdcall OpenSCManagerW(void *machine, void *database, uint32 access)')
  const openService = service.func('intptr __stdcall OpenServiceW(intptr manager, str16 name, uint32 access)')
  const closeService = service.func('bool __stdcall CloseServiceHandle(intptr handle)')
  const listServices = service.func(
    'bool __stdcall EnumServicesStatusExW(intptr manager, int32 level, uint32 type, uint32 state, void *items, uint32 size, _Out_ uint32 *needed, _Out_ uint32 *count, _Inout_ uint32 *resume, void *group)'
  )
  const serviceConfig = service.func(
    'bool __stdcall QueryServiceConfigW(intptr service, void *config, uint32 size, _Out_ uint32 *needed)'
  )
  const versionSize = version.func('uint32 __stdcall GetFileVersionInfoSizeW(str16 path, void *zero)')
  const loadVersion = version.func(
    'bool __stdcall GetFileVersionInfoW(str16 path, uint32 zero, uint32 size, void *data)'
  )
  const versionValue = version.func(
    'bool __stdcall VerQueryValueW(void *data, str16 key, _Out_ void **value, _Out_ uint32 *length)'
  )

  const withManager = <T>(work: (manager: number) => T, otherwise: T): T => {
    const manager = openManager(null, null, CONNECT_AND_LIST) as number
    if (!manager) return otherwise
    try {
      return work(manager)
    } finally {
      closeService(manager)
    }
  }

  return {
    pathOf(pid) {
      const handle = openProcess(QUERY_LIMITED, false, pid) as number
      if (!handle) return null
      try {
        const name = Buffer.alloc(MAX_PATH_LENGTH * 2)
        const size = [MAX_PATH_LENGTH]
        return imageName(handle, 0, name, size) ? name.toString('utf16le', 0, size[0]! * 2) : null
      } finally {
        closeHandle(handle)
      }
    },

    services: () =>
      withManager((manager) => {
        const list = (items: Buffer | null, needed: number[], count: number[]): boolean =>
          listServices(manager, 0, ANY_SERVICE, RUNNING, items, items?.length ?? 0, needed, count, [0], null)
        const needed = [0]
        const count = [0]
        list(null, needed, count)
        // 大きさを尋ねた後に増えても足りるように、少し余らせる
        const items = Buffer.alloc(needed[0]! + 4096)
        list(items, needed, count)
        return decodeServices(items, koffi.address(items), count[0]!)
      }, new Map()),

    servicePath: (name) =>
      withManager((manager) => {
        const handle = openService(manager, name, QUERY_CONFIG) as number
        if (!handle) return null
        try {
          const config = Buffer.alloc(CONFIG_SIZE)
          if (!serviceConfig(handle, config, config.length, [0])) return null
          return programOf(textAt(config, koffi.address(config), CONFIG_COMMAND))
        } finally {
          closeService(handle)
        }
      }, null),

    async versionOf(path) {
      // 休止中のディスクに置かれていると、返事が来るまで数秒かかる
      const size = await inBackground<number>(versionSize, path, null)
      if (!size || size > MAX_VERSION_SIZE) return null
      const data = Buffer.alloc(size)
      if (!(await inBackground<boolean>(loadVersion, path, 0, size, data))) return null
      const start = koffi.address(data)
      /** データの中の、値の場所。 */
      const find = (key: string): { at: number; length: number } | null => {
        const value = [null]
        const length = [0]
        if (!versionValue(data, key, value, length) || !length[0]) return null
        return { at: Number(koffi.address(value[0]) - start), length: length[0] }
      }
      const table = find('\\VarFileInfo\\Translation')
      const languages = table ? decodeLanguages(data.subarray(table.at, table.at + table.length)) : []
      const text = (name: string): string | null => {
        for (const language of [...languages, ...USUAL_LANGUAGES]) {
          const found = find(`\\StringFileInfo\\${language}\\${name}`)
          if (found) return data.toString('utf16le', found.at, found.at + found.length * 2).split('\0')[0]!
        }
        return null
      }
      return { description: text('FileDescription'), company: text('CompanyName') }
    }
  }
}

/** 同じ領域の中を指すアドレスから、文字を読む。範囲の外を指していれば空。 */
function textAt(data: Buffer, start: bigint, at: number): string {
  const from = Number(data.readBigUInt64LE(at) - start)
  if (from < 0 || from >= data.length) return ''
  let to = from
  while (to + 1 < data.length && data.readUInt16LE(to) !== 0) to += 2
  return data.toString('utf16le', from, to)
}

export function decodeServices(items: Buffer, start: bigint, count: number): Map<number, Service[]> {
  const result = new Map<number, Service[]>()
  for (let i = 0; i < count && (i + 1) * SERVICE_SIZE <= items.length; i++) {
    const at = i * SERVICE_SIZE
    const pid = items.readUInt32LE(at + SERVICE_PID)
    const found = { name: textAt(items, start, at), label: textAt(items, start, at + 8) }
    if (pid && found.name) result.set(pid, [...(result.get(pid) ?? []), found])
  }
  return result
}

/** 言葉と文字の種類の組。例: 041104b0 */
export function decodeLanguages(table: Buffer): string[] {
  const result: string[] = []
  const hex = (at: number): string => table.readUInt16LE(at).toString(16).padStart(4, '0')
  for (let at = 0; at + 4 <= table.length; at += 4) result.push(hex(at) + hex(at + 2))
  return result
}

/** サービスを始める命令から、実行ファイルの場所だけを取り出す。引数には秘密が書かれていることがあるので捨てる。 */
export const programOf = (command: string): string | null =>
  (/^"([^"]+)"/.exec(command) ?? /^(.+?\.exe)(?=\s|$)/i.exec(command))?.[1] ?? null

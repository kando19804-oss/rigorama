import { join } from 'node:path'
import koffi from 'koffi'
import {
  GAME_FOLDERS,
  genreOfFile,
  isGameFolder,
  type CityRules,
  type Genre,
  type Place
} from '../../shared/city-genre'
import { openWalkIo } from '../city/io'
import type { WalkIo } from '../city/walk'
import { cleanText } from '../scan/text'
import { readCommand } from './command'
import { readDrives } from './drives'
import { readMounts } from './mounts'
import { field, listField, parsePlist, textField, type Plist } from './plist'

/** macOSが使う、最上位のフォルダー。 */
const SYSTEM_FOLDERS = new Set([
  ...['macos', 'system', 'private', 'cores', 'home', 'volumes', 'mobilesoftwareupdate', '.trashes', '.fseventsd'],
  ...['.spotlight-v100', '.documentrevisions-v100', '.temporaryitems', '.previoussysteminformation']
])
/** アプリや、道具を入れる、最上位のフォルダー。 */
const APP_FOLDERS = new Set(['applications', 'opt', 'usr'])

const EXTENSIONS: ReadonlyMap<string, Genre> = new Map([
  ...['dmg', 'sparseimage', 'xip', 'aar', 'ipsw'].map((name) => [name, 'store'] as const),
  ...['pkg', 'dylib', 'so'].map((name) => [name, 'tool'] as const),
  ...['m4p', 'caf', 'aifc'].map((name) => [name, 'music'] as const),
  ...['pages', 'numbers', 'key'].map((name) => [name, 'docs'] as const)
])

const isApp = (name: string): boolean => /\.app$/i.test(name)

export const MAC_CITY: CityRules = {
  placeOf(name, above, parents): Place {
    const key = name.toLowerCase()
    // Steamで買ったサウンドトラックは、ゲームではなく音楽
    if (above === 'game' && key === 'music' && parents[0]?.toLowerCase() === 'steamapps') return 'open'
    if (above === 'game' || above === 'system') return above
    if (GAME_FOLDERS.has(key)) return 'game'
    if (above === null) {
      if (SYSTEM_FOLDERS.has(key)) return 'system'
      return APP_FOLDERS.has(key) || isApp(name) ? 'apps' : 'open'
    }
    // 自分だけに入れたアプリの場所: Users/名前/Applications
    const isUserApps = key === 'applications' && parents[1]?.toLowerCase() === 'users'
    return isUserApps || isApp(name) ? 'apps' : above
  },
  isGameFolder,
  genreOfFile(place, name, size) {
    const genre = genreOfFile(place, name, size)
    if (genre || place !== 'open') return genre
    return EXTENSIONS.get(/\.([^.]+)$/.exec(name)?.[1]?.toLowerCase() ?? '') ?? null
  },
  /** アプリはフォルダーの形をしているが、Finderでは1つのものに見える。 */
  isSealed: isApp
}

/** 手元に中身のないものを読むときの、決まりの番号。取り寄せずに、失敗させる。 */
const CLOUD_FILES = 3
const WHOLE_PROCESS = 0
const NO_DOWNLOAD = 1
/** 中身がクラウドにだけあるので、読めなかった。 */
const NOT_HERE = -11

/** クラウドにだけあるフォルダーを、読むだけでダウンロードさせないようにする。 */
function keepInCloud(): void {
  const set = koffi.load('/usr/lib/libSystem.B.dylib').func('int setiopolicy_np(int kind, int scope, int policy)')
  if (set(CLOUD_FILES, WHOLE_PROCESS, NO_DOWNLOAD) !== 0) throw new Error('ダウンロードを止められない')
}

/** フォルダーにつないだ、ほかのディスクや共有フォルダーには入らない。 */
export function openMacWalkIo(root: string): WalkIo {
  keepInCloud()
  // 起動ディスクの中身は、/Volumesからも、/System/Volumes/Data/Volumesからも、同じものが見える
  const mounts = new Set(readMounts().flatMap(({ folder }) => [folder, join(root, folder)]))
  const io = openWalkIo(() => null)
  return {
    ...io,
    async list(path) {
      try {
        return (await io.list(path)).filter(({ name, kind }) => kind !== 'folder' || !mounts.has(join(path, name)))
      } catch (error) {
        if ((error as NodeJS.ErrnoException).errno === NOT_HERE) return []
        throw error
      }
    }
  }
}

const DATA_ROLE = 'Data'

/**
 * 同じ入れ物(APFSのコンテナ)の中の、ほかのボリューム。macOSが使うものは「macOS」としてまとめる。
 * deviceは、調べているドライブ。isStartupなら、その代わりに、本人のデータのボリュームを調べている。
 */
export function otherVolumes(list: Plist | null, device: string, isStartup: boolean): { name: string; size: number }[] {
  const place = /^disk\d+/.exec(device)?.[0]
  const box = listField(list, 'Containers').find((c) => textField(c, 'ContainerReference') === place) ?? null
  let system = 0
  const others: { name: string; size: number }[] = []
  for (const volume of listField(box, 'Volumes')) {
    const size = Number(field(volume, 'CapacityInUse')) || 0
    const roles = listField(volume, 'Roles')
    const isData = roles.includes(DATA_ROLE)
    if (isStartup ? isData : textField(volume, 'DeviceIdentifier') === device) continue
    if (roles.length && !isData) system += size
    else others.push({ name: cleanText(textField(volume, 'Name')) ?? '名前のないボリューム', size })
  }
  return [...(system ? [{ name: 'macOS', size: system }] : []), ...others].filter(({ size }) => size > 0)
}

export async function readOtherVolumes(root: string): Promise<{ name: string; size: number }[]> {
  const drive = readDrives().find((d) => d.path === root)
  if (!drive) return []
  try {
    const list = await readCommand('/usr/sbin/diskutil', ['apfs', 'list', '-plist'], 10_000)
    return otherVolumes(parsePlist(list), drive.device, drive.isStartup)
  } catch (error) {
    console.warn('ほかのボリュームの大きさを読めない:', error)
    return []
  }
}

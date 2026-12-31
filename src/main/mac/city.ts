import { join } from 'node:path'
import koffi from 'koffi'
import { openWalkIo } from '../city/io'
import type { WalkIo } from '../city/walk'
import { cleanText } from '../scan/text'
import { readCommand } from './command'
import { readMounts } from './mounts'
import { field, listField, parsePlist, textField, type Plist } from './plist'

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

/** macOSが使うボリュームの役割。Time Machineの保存先(Backup)などは、本人のものなので含めない。 */
const SYSTEM_ROLES: ReadonlySet<unknown> = new Set([
  ...['System', 'Preboot', 'Recovery', 'VM', 'Update', 'Installer', 'Hardware', 'xART', 'Baseband', 'Prelogin']
])

/** 同じ入れ物(APFSのコンテナ)の中の、ほかのボリューム。macOSが使うものは「macOS」としてまとめる。deviceは、調べているもの。 */
export function otherVolumes(list: Plist | null, device: string): { name: string; size: number }[] {
  const place = /^disk\d+/.exec(device)?.[0]
  const box = listField(list, 'Containers').find((c) => textField(c, 'ContainerReference') === place) ?? null
  let system = 0
  const others: { name: string; size: number }[] = []
  for (const volume of listField(box, 'Volumes')) {
    const size = Number(field(volume, 'CapacityInUse')) || 0
    const roles = listField(volume, 'Roles')
    if (textField(volume, 'DeviceIdentifier') === device) continue
    if (roles.some((role) => SYSTEM_ROLES.has(role))) system += size
    else others.push({ name: cleanText(textField(volume, 'Name')) ?? '名前のないボリューム', size })
  }
  return [...(system ? [{ name: 'macOS', size: system }] : []), ...others].filter(({ size }) => size > 0)
}

export async function readOtherVolumes(root: string): Promise<{ name: string; size: number }[]> {
  const device = readMounts().find(({ folder }) => folder === root)?.device.replace('/dev/', '')
  if (device === undefined) return []
  try {
    const list = await readCommand('/usr/sbin/diskutil', ['apfs', 'list', '-plist'], 10_000)
    return otherVolumes(parsePlist(list), device)
  } catch (error) {
    console.warn('ほかのボリュームの大きさを読めない:', error)
    return []
  }
}

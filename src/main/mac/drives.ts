import { posix } from 'node:path'
import { cleanText } from '../scan/text'
import { coreFoundation } from './core-foundation'
import { readMounts, type Mount } from './mounts'
import { registry, type Entry } from './registry'

/** macOS本体は書き換えられない別の場所に分かれていて、本人のファイルは、すべてこの下にある。 */
const DATA = '/System/Volumes/Data'

/** ディスクの中の区切りや、その中身。 */
export interface Media {
  /** 例: disk3s5 */
  name: string
  /** 載っている物理ディスクの番号。ディスクイメージならnull。 */
  disk: number | null
  /** 物理ディスクそのものか。 */
  isDisk: boolean
  /** 本人が付けた名前。 */
  label: string | null
}

export interface Drive {
  /** 画面に出す名前。重ならないようにしてあるので、見分けるのにも使う。 */
  name: string
  /** 大きさや中身を調べる場所。 */
  path: string
  disk: number
  isStartup: boolean
}

/** ディスクイメージなど、見かけだけのディスクではないか。 */
export function isRealDisk(entry: Entry): boolean {
  const cf = coreFoundation()
  return registry().readAbove(entry, 'Protocol Characteristics', (table) => {
    const [by, place] = [cf.text(cf.get(table, 'Physical Interconnect')), cf.text(cf.get(table, 'Physical Interconnect Location'))]
    return by !== null && by !== 'Virtual Interface' && place !== 'File'
  })
}

/** 「disk3s5」の、いちばん前の番号。 */
const numberOf = (name: string): number => Number(/^disk(\d+)/.exec(name)?.[1] ?? NaN)

export function readMedia(): Media[] {
  const { each, read, climb, isKind } = registry()
  const cf = coreFoundation()
  return each('IOMedia', (media): Media[] => {
    const nameOf = (entry: Entry): string | null => read(entry, 'BSD Name', cf.text)
    const name = nameOf(media)
    if (name === null) return []
    // 上へたどり、ディスクを動かす部品のすぐ下にあるものが、物理ディスク
    let below = name
    const whole = climb(media, (entry) => {
      if (isKind(entry, 'IOBlockStorageDriver')) return isRealDisk(entry) ? below : ''
      if (isKind(entry, 'IOMedia')) below = nameOf(entry) ?? below
      return null
    })
    const disk = whole ? numberOf(whole) : null
    return [{ name, disk, isDisk: disk !== null && whole === name, label: read(media, 'FullName', cf.text) }]
  }).flat()
}

/**
 * 画面に出すドライブ。APFSでは、いくつものボリュームが、1つの入れ物の空きを分け合うので、入れ物ごとに1つにする。
 * macOSが裏で使うものと、ディスクイメージと、共有フォルダーは出さない。
 */
export function listDrives(mounts: readonly Mount[], media: readonly Media[]): Drive[] {
  const drives: Drive[] = []
  const taken = new Set<string>()
  const startupFirst = mounts.toSorted((a, b) => Number(b.folder === '/') - Number(a.folder === '/'))
  for (const { device: source, folder, kind, isLocal, isHidden } of startupFirst) {
    const isStartup = folder === '/'
    if (!isLocal || isHidden || !source.startsWith('/dev/')) continue
    const device = source.slice('/dev/'.length)
    const found = media.find((m) => m.name === device)
    if (!found || found.disk === null) continue
    const place = kind === 'apfs' ? `disk${numberOf(device)}` : device
    if (taken.has(place)) continue
    taken.add(place)
    const name = cleanText(isStartup ? startupName(device, media) : folderName(folder)) ?? '名前のないディスク'
    drives.push({ name: unique(name, drives), path: isStartup ? DATA : folder, disk: found.disk, isStartup })
  }
  return drives
}

/**
 * 本人が付けた名前。/Volumesの中では、macOSが重ならないようにしている。ほかの所につないだものは、
 * 同じ名前になりうるので、場所も添える。番号で分けると、片方を抜いたときに、番号がずれて取り違える。
 */
function folderName(folder: string): string {
  const { dir, base } = posix.parse(folder)
  return dir === '/Volumes' ? base : `${base} (${dir})`
}

/** 表示できない文字を除いたり、長い名前を切ったりして、同じになったときのため。 */
function unique(name: string, taken: readonly Drive[]): string {
  const isFree = (candidate: string): boolean => taken.every((drive) => drive.name !== candidate)
  let candidate = name
  for (let i = 2; !isFree(candidate); i++) candidate = `${name} (${i})`
  return candidate
}

/** macOSは、書き換えられない写し(disk3s1s1)から起動する。本人が付けた名前は、元のほう(disk3s1)にある。 */
function startupName(device: string, media: readonly Media[]): string {
  const original = device.replace(/^(disk\d+s\d+)s\d+$/, '$1')
  return media.find((m) => m.name === original)?.label ?? ''
}

export const readDrives = (): Drive[] => listDrives(readMounts(), readMedia())

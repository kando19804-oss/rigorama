import koffi from 'koffi'

/** 覚えている値をすぐに返す。ディスクやネットワークには触れない。 */
const NO_WAIT = 2
const SIZE = 2168
const AT = { flags: 64, kind: 72, folder: 88, device: 1112 }
const KIND_LENGTH = 16
const PATH_LENGTH = 1024
const LOCAL = 0x1000
/** Finderには出さない印。 */
const HIDDEN = 0x100000

/** フォルダーにつないである、ディスクや共有フォルダー。 */
export interface Mount {
  /** 例: /dev/disk3s5 */
  device: string
  /** 例: /Volumes/Backup */
  folder: string
  /** 例: apfs */
  kind: string
  /** このMacにつながっているディスクか。共有フォルダーなら違う。 */
  isLocal: boolean
  isHidden: boolean
}

export function decodeMounts(data: Buffer, count: number): Mount[] {
  return Array.from({ length: count }, (_, i) => {
    const one = data.subarray(i * SIZE, (i + 1) * SIZE)
    const text = (at: number, length: number): string => {
      const field = one.subarray(at, at + length)
      const end = field.indexOf(0)
      return field.toString('utf8', 0, end < 0 ? length : end)
    }
    const flags = one.readUInt32LE(AT.flags)
    return {
      device: text(AT.device, PATH_LENGTH),
      folder: text(AT.folder, PATH_LENGTH),
      kind: text(AT.kind, KIND_LENGTH),
      isLocal: (flags & LOCAL) !== 0,
      isHidden: (flags & HIDDEN) !== 0
    }
  })
}

let find: ((data: Buffer | null, size: number, how: number) => number) | null = null

export function readMounts(): Mount[] {
  find ??= koffi.load('/usr/lib/libSystem.B.dylib').func('int getfsstat(_Out_ void *data, int size, int how)')
  const count = find(null, 0, NO_WAIT)
  // 数を尋ねた後に増えても足りるように、少し余らせる
  const data = Buffer.alloc((Math.max(0, count) + 8) * SIZE)
  return decodeMounts(data, Math.max(0, find(data, data.length, NO_WAIT)))
}

/** 共有フォルダーの中か。読むだけで、通信が起きる。 */
export const isRemote = (path: string, mounts: readonly Mount[]): boolean => {
  const holds = ({ folder }: Mount): boolean => folder === '/' || path === folder || path.startsWith(`${folder}/`)
  const [nearest] = mounts.filter(holds).sort((a, b) => b.folder.length - a.folder.length)
  return !nearest?.isLocal
}

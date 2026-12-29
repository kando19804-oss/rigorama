import koffi, { type LibraryHandle } from 'koffi'
import { system32 } from '../system32'
import { DISK_THREADS } from '../threads'

/** ディスクとのやり取り。テストでは差し替える。 */
export interface DiskIo {
  /** つながっているディスクの番号と、ドライブ名。ディスクには触れない。 */
  list(): { disks: number[]; drives: string[] }
  /** 例: PhysicalDrive0、C: 。開けなければnull。 */
  open(name: string): Promise<DiskDevice | null>
  /** エクスプローラーと同じ、空きと容量(バイト)。中身を読めなければnull。 */
  space(drive: string): Promise<{ free: number; total: number } | null>
}

export interface DiskDevice {
  /** 失敗したらnull。 */
  control(code: number, input: Buffer | null, size: number): Promise<Buffer | null>
  isAwake(): Promise<boolean>
  close(): void
}

const SHARE_READ_WRITE = 3
const OPEN_EXISTING = 3
const INVALID_HANDLE = -1
const FIRST_NAMES_SIZE = 65536
const MAX_NAMES_SIZE = 2 ** 20

/**
 * 管理者の許可が要らない範囲だけを使う。読み取りも書き込みもできない開き方(権限の指定が0)なので、
 * ディスクの中身には触れられない。返事が遅いことがあるので、アプリの本体を止めずに裏で待つ。
 */
export function openDiskIo(): DiskIo {
  const kernel = koffi.load(system32('kernel32.dll'))
  const createFile = kernel.func(
    'intptr __stdcall CreateFileW(str16 name, uint32 access, uint32 share, void *security, uint32 mode, uint32 flags, intptr template)'
  )
  const ioControl = kernel.func(
    'bool __stdcall DeviceIoControl(intptr device, uint32 code, void *input, uint32 inputSize, void *output, uint32 outputSize, void *returned, void *overlapped)'
  )
  const powerState = kernel.func('bool __stdcall GetDevicePowerState(intptr device, void *on)')
  const closeHandle = kernel.func('bool __stdcall CloseHandle(intptr handle)')
  const freeSpace = kernel.func(
    'bool __stdcall GetDiskFreeSpaceExW(str16 path, void *available, void *total, void *free)'
  )
  const queryNames = kernel.func(
    'uint32 __stdcall QueryDosDeviceW(str16 name, void *target, uint32 size)'
  )

  /** nullなら、すべての名前。そうでなければ、その名前の行き先。 */
  const names = (name: string | null): string[] => {
    for (let size = FIRST_NAMES_SIZE; size <= MAX_NAMES_SIZE; size *= 2) {
      const buffer = Buffer.alloc(size * 2)
      const length = queryNames(name, buffer, size) as number
      if (length) return buffer.toString('utf16le', 0, length * 2).split('\0').filter(Boolean)
      if (name !== null) break
    }
    return []
  }

  // ネットワークドライブは、触れるだけで通信が起きる。行き先の名前だけで見分ける
  const isLocal = (drive: string): boolean =>
    /^\\Device\\HarddiskVolume\d+$/i.test(names(drive)[0] ?? '')

  return {
    list() {
      const all = names(null)
      const disks = all.flatMap((n) => /^PhysicalDrive(\d+)$/i.exec(n)?.[1] ?? []).map(Number)
      const drives = all.filter((n) => /^[A-Z]:$/i.test(n) && isLocal(n))
      return { disks: disks.sort((a, b) => a - b), drives: drives.sort() }
    },

    async open(name) {
      const path = `\\\\.\\${name}`
      const device = await inBackground<number>(
        createFile, path, 0, SHARE_READ_WRITE, null, OPEN_EXISTING, 0, 0
      )
      if (device === INVALID_HANDLE) return null
      return {
        async control(code, input, size) {
          const output = Buffer.alloc(size)
          const returned = Buffer.alloc(4)
          const ok = await inBackground<boolean>(
            ioControl, device, code, input, input?.length ?? 0, output, size, returned, null
          )
          return ok ? output.subarray(0, Math.min(size, returned.readUInt32LE(0))) : null
        },
        async isAwake() {
          const on = Buffer.alloc(4)
          // 分からなければ、動いていることにする
          return !(await inBackground<boolean>(powerState, device, on)) || on.readInt32LE(0) !== 0
        },
        close: () => void closeHandle(device)
      }
    },

    async space(drive) {
      if (!isLocal(drive)) return null // 一覧を作った後で、同じ名前が別のものに替わった
      const [available, total, free] = [Buffer.alloc(8), Buffer.alloc(8), Buffer.alloc(8)]
      if (!(await inBackground<boolean>(freeSpace, `${drive}\\`, available, total, free))) return null
      return { free: Number(available.readBigUInt64LE()), total: Number(total.readBigUInt64LE()) }
    }
  }
}

let waiting = 0
/** 返事を待っている呼び出しがあるか。残っていると、アプリがふつうには終われない。 */
export const isDiskWaiting = (): boolean => waiting > 0
const queue: (() => void)[] = []

/** 返事が遅いことがある呼び出しを、アプリの本体を止めずに裏で待つ。 */
export async function inBackground<T>(
  func: ReturnType<LibraryHandle['func']>,
  ...args: unknown[]
): Promise<T> {
  if (waiting < DISK_THREADS) waiting++
  else await new Promise<void>((resolve) => queue.push(resolve)) // 終わった分の枠を、そのまま引き継ぐ
  try {
    return await callAsync<T>(func, args)
  } finally {
    const next = queue.shift()
    if (next) next()
    else waiting--
  }
}

function callAsync<T>(func: ReturnType<LibraryHandle['func']>, args: unknown[]): Promise<T> {
  return new Promise((resolve, reject) => {
    func.async(...args, (error: unknown, result: T) => {
      // 呼び出しが終わるまで、渡したメモリーを片付けさせない
      void args.length
      if (error) reject(error)
      else resolve(result)
    })
  })
}

import koffi, { type LibraryHandle, type TypeObject } from 'koffi'
import { NVME_LOG, parseNvmeLog, type HealthReading } from '../pc/disk-data'
import { inBackground } from '../pc/disk-io'
import { coreFoundation, framework, type Ref } from './core-foundation'
import { registry, type Entry } from './registry'

/**
 * SSD(NVMe)の健康の記録(SMART)を読む。Appleが公開している、読み取りだけの口(NVMeSMARTLibExternal.h)を使う。
 * 管理者の許可は要らない。記録に、シリアル番号は入っていない。
 */

const PLUG_IN = 'C244E858-109C-11D4-91D4-0050E4C6426F'
const SMART_READER = 'AA0FA6F9-C2D6-457F-B10B-59A13253292F'
const SMART_CALLS = 'CCD1DB19-FD9A-4DAF-BF95-12454B230AB6'
/** 呼び出せる機能の表の中の、位置(バイト)。 */
const AT = { query: 8, release: 24, readLog: 40 }

type NativeCall = ReturnType<LibraryHandle['func']>

const uuidBytes = koffi.struct('UuidBytes', { bytes: koffi.array('uint8', 16) })
const queryCall = koffi.proto('SmartQuery', 'int', ['void *', uuidBytes, koffi.out('void **')])
const releaseCall = koffi.proto('SmartRelease', 'uint32', ['void *'])
const readCall = koffi.proto('SmartRead', 'int', ['void *', 'void *'])

function open() {
  const kit = koffi.load(framework('IOKit'))
  const core = koffi.load(framework('CoreFoundation'))
  const cf = coreFoundation()
  const createId = core.func('void *CFUUIDCreateFromString(void *allocator, void *text)')
  const bytesOf = core.func('CFUUIDGetUUIDBytes', uuidBytes, ['void *'])
  const connect = kit.func(
    'int IOCreatePlugInInterfaceForService(uint32 disk, void *kind, void *calls, _Out_ void **plugIn, _Out_ int *score)'
  )
  const disconnect = kit.func('int IODestroyPlugInInterface(void *plugIn)')
  const id = (text: string): Ref => createId(null, cf.key(text)) as Ref
  const [plugInId, readerId, callsId] = [id(PLUG_IN), id(SMART_READER), id(SMART_CALLS)]
  const callsBytes: unknown = bytesOf(callsId)

  const calls = new Map<bigint, NativeCall>()
  /** 表に載っている機能を、呼べる形にする。読むたびに作ると、メモリが増えていくので、使い回す。 */
  const callOf = (target: Ref, at: number, type: TypeObject): NativeCall => {
    const place = koffi.decode(koffi.decode(target, 'void *'), at, 'void *') as Ref
    const address = koffi.address(place)
    const call = calls.get(address) ?? (koffi.decode(place, type) as NativeCall)
    calls.set(address, call)
    return call
  }

  return async (disk: Entry): Promise<Buffer | null> => {
    const plugIn: [Ref] = [null]
    if (connect(disk, readerId, plugInId, plugIn, [0]) !== 0 || plugIn[0] === null) return null
    try {
      const reader: [Ref] = [null]
      if (callOf(plugIn[0], AT.query, queryCall)(plugIn[0], callsBytes, reader) !== 0 || reader[0] === null) return null
      try {
        const log = Buffer.alloc(NVME_LOG)
        // 抜けかけたディスクでは、返事が遅いことがある
        return (await inBackground<number>(callOf(reader[0], AT.readLog, readCall), reader[0], log)) === 0 ? log : null
      } finally {
        callOf(reader[0], AT.release, releaseCall)(reader[0])
      }
    } finally {
      disconnect(plugIn[0])
    }
  }
}

let opened: ReturnType<typeof open> | null = null

/**
 * 健康の記録を読む。SSDがこの読み方に対応していなければnull。
 * USBでつないだディスクは、macOSが読み方を用意していないので、読めない。
 */
export async function readSmartLog(disk: number): Promise<Buffer | null> {
  const { each, read, climb } = registry()
  const cf = coreFoundation()
  const reading = each('IOMedia', (media): Promise<Buffer | null>[] => {
    if (read(media, 'BSD Name', cf.text) !== `disk${disk}`) return []
    const found = climb(media, (entry) =>
      read(entry, 'NVMe SMART Capable', cf.flag) ? { log: (opened ??= open())(entry) } : null
    )
    return found ? [found.log] : []
  }).flat()[0]
  return reading ?? null
}

export interface LogReading extends HealthReading {
  temperature: number | null
  /** ディスク自身が、熱すぎると言っているか。 */
  hot: boolean
}

const TOO_HOT = 0b10
/** 絶対温度との差と、ありえる温度の上限(℃)。 */
const KELVIN = 273
const HOTTEST = 150

/**
 * 予備領域の下限は、Appleの内蔵SSDでは99%と高く、少し減っただけで切ってしまう。
 * 下限と比べるのはディスク自身に任せ、警告が出ているかだけを見る。
 */
export function parseSmartLog(log: Buffer | null): LogReading | null {
  const reading = log && parseNvmeLog(log, false)
  if (!reading) return null
  const temperature = log.readUInt16LE(1) - KELVIN
  return {
    ...reading,
    temperature: temperature > 0 && temperature < HOTTEST ? temperature : null,
    hot: (log[0]! & TOO_HOT) !== 0
  }
}

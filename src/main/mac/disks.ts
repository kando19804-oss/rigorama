import { statfs } from 'node:fs/promises'
import type { DiskHealth, DiskStatus, DiskVolume } from '../../shared/disk'
import { UNKNOWN_HEALTH, type HealthReading } from '../pc/disk-data'
import { BLANK, NO_LAYOUT, renewHealth, unresponsive, type DiskReader, type DiskState } from '../pc/disks'
import { cleanText } from '../scan/text'
import { readCommand } from './command'
import { coreFoundation } from './core-foundation'
import { listDrives, readDrives, readMedia } from './drives'
import { readMounts } from './mounts'
import { parsePlist, textField, type Plist } from './plist'
import { registry } from './registry'
import { parseSmartLog, readSmartLog, type LogReading } from './smart'

const DISK_UTILITY = '/usr/sbin/diskutil'
/** 記録を読む時間と合わせて、DiskMonitorが待つのをやめる前(10秒)に終わらせる。 */
const TIMEOUT = 6000
/** ハードディスクの電源の段階。4つのうち、これ以下なら回っていない。 */
const POWER_STEPS = 4
const STANDBY = 2

/** 機器の一覧に載っている、ディスクの紹介。シリアル番号は読まない。 */
export interface Profile extends Pick<DiskStatus, 'model' | 'kind' | 'usb' | 'asleep'> {}

/** 値はmacOSが覚えているもので、休止しているディスクも起きない。つながっていなければnull。 */
function readProfile(disk: number): Profile | null {
  const { each, read, readAbove } = registry()
  const cf = coreFoundation()
  const [found] = each('IOMedia', (media): Profile[] => {
    if (read(media, 'BSD Name', cf.text) !== `disk${disk}`) return []
    const [vendor, product, medium] = readAbove(media, 'Device Characteristics', (table) =>
      ['Vendor Name', 'Product Name', 'Medium Type'].map((name) => cleanText(cf.text(cf.get(table, name)) ?? ''))
    ) as [string | null, string | null, string | null]
    const by = readAbove(media, 'Protocol Characteristics', (table) => cf.text(cf.get(table, 'Physical Interconnect')))
    const [state, steps] = readAbove(media, 'IOPowerManagement', (table) => [
      cf.number(cf.get(table, 'CurrentPowerState')),
      cf.number(cf.get(table, 'MaxPowerState'))
    ]) as [number | null, number | null]
    const kind = medium === 'Solid State' ? 'SSD' : medium === 'Rotational' ? 'HDD' : null
    return [
      {
        model: [vendor, product].filter(Boolean).join(' ') || null,
        kind,
        usb: by === 'USB',
        asleep: kind !== 'SSD' && steps === POWER_STEPS && state !== null && state <= STANDBY
      }
    ]
  }).flat()
  return found ?? null
}

/** macOSによる判定。分かるのは、故障の予告があるかどうかだけなので、「正常」とはしない。 */
export function parseStatus(info: Plist | null): HealthReading {
  const status = textField(info, 'SMARTStatus')
  if (status === 'Failing') return { health: 'bad', problem: 'predicted-failure', life: null }
  if (status === 'Verified') return { health: 'no-warning', problem: null, life: null }
  return UNKNOWN_HEALTH
}

const readStatus = async (disk: number): Promise<HealthReading> =>
  parseStatus(parsePlist(await readCommand(DISK_UTILITY, ['info', '-plist', `disk${disk}`], TIMEOUT)))

/** 値の読み取り口。テストでは差し替える。 */
export interface DiskSources {
  profile(disk: number): Profile | null
  space(drive: string): Promise<DiskVolume | null>
  /** SSDの、健康の記録。読めない種類ならnull。 */
  log(disk: number): Promise<LogReading | null>
  /** macOSによる、故障の予告の判定。 */
  status(disk: number): Promise<HealthReading>
}

const sources: DiskSources = {
  profile: readProfile,
  async space(name) {
    const drive = readDrives().find((d) => d.name === name)
    if (!drive) return null
    const { bsize, blocks, bavail } = await statfs(drive.path)
    return { drive: name, free: bavail * bsize, total: blocks * bsize }
  },
  log: async (disk) => parseSmartLog(await readSmartLog(disk)),
  status: readStatus
}

const severity = (health: DiskHealth | null): number => (health === 'bad' ? 2 : health === 'caution' ? 1 : 0)

/** 1台を読む。休止しているディスクは起こさず、前に読めた値を出す。 */
export async function readDisk(
  { profile, space, log, status: judge }: DiskSources,
  disk: number,
  drives: readonly string[],
  before: DiskState | undefined,
  detailed: boolean
): Promise<DiskState> {
  const found = profile(disk)
  if (!found) return unresponsive(before)
  const base: DiskStatus = { ...BLANK, ...found }
  // 同じ番号に別のディスクがつながったら、前の値は使わない
  let known = before?.status.model === found.model ? before : undefined
  if (found.asleep) {
    const { health, problem, volumes } = known?.status ?? BLANK
    const kept = volumes.filter((v) => drives.includes(v.drive))
    const { healthAt = 0, layout = NO_LAYOUT } = known ?? {}
    return { status: { ...base, health, problem, volumes: kept }, healthAt, layout, empty: false, detailed }
  }
  const volumes: DiskVolume[] = detailed ? [] : (known?.status.volumes ?? [])
  for (const drive of detailed ? drives : []) {
    const volume = await space(drive).catch(() => null) // 抜かれたか、傷んでいる
    if (volume && volume.total > 0) volumes.push(volume)
  }
  // 同じ名前で容量が違えば、同じ型番の別のディスクに替わったのかもしれない
  if (volumes.some((v) => (known?.layout.get(v.drive) ?? v.total) !== v.total)) known = undefined
  const layout = new Map([...(known?.layout ?? []), ...volumes.map((v) => [v.drive, v.total] as const)])
  const record = await log(disk).catch((error: unknown) => {
    console.warn('健康の記録を読めない:', error)
    return null
  })
  // 記録が悪くなったときと、読めていたものが読めなくなったときは、壊れかけているのかもしれないので、すぐに確かめる
  const wasRead = known !== undefined && known.status.temperature !== null
  const isWorse = record ? severity(record.health) > severity(known?.status.health ?? null) : wasRead
  const { health, problem, life, healthAt } = await renewHealth(known, !detailed || isWorse, async () => {
    const judged = await judge(disk).catch(() => UNKNOWN_HEALTH)
    if (judged.health === 'bad') return { ...judged, life: record?.life ?? null }
    // 前に出した故障の予告は、macOSが取り下げるまで消さない。判定を読めなかっただけかもしれない
    const isPredicted = known?.status.problem === 'predicted-failure'
    return isPredicted && judged.health === 'unknown' ? judged : (record ?? judged)
  })
  const status: DiskStatus = {
    ...base,
    kind: life === null ? base.kind : 'SSD', // 寿命を読めるのは、SSDだけ
    ...{ health, problem, life, volumes },
    temperature: detailed ? (record?.temperature ?? null) : null,
    hot: detailed && (record?.hot ?? false)
  }
  return { status, healthAt, layout, empty: false, detailed }
}

export const openDisks = (): DiskReader => ({
  list() {
    const media = readMedia()
    return {
      disks: media.flatMap((m) => (m.isDisk && m.disk !== null ? [m.disk] : [])).sort((a, b) => a - b),
      drives: listDrives(readMounts(), media).map((d) => d.name)
    }
  },
  diskOf: async (name) => readDrives().find((d) => d.name === name)?.disk ?? null,
  read: (...args) => readDisk(sources, ...args)
})

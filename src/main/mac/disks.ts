import { statfs } from 'node:fs/promises'
import type { DiskStatus, DiskVolume } from '../../shared/disk'
import { UNKNOWN_HEALTH, type HealthReading } from '../pc/disk-data'
import { BLANK, NO_LAYOUT, renewHealth, unresponsive, type DiskReader, type DiskState } from '../pc/disks'
import { cleanText } from '../scan/text'
import { readCommand } from './command'
import { coreFoundation } from './core-foundation'
import { listDrives, readDrives, readMedia } from './drives'
import { readMounts } from './mounts'
import { parsePlist, textField, type Plist } from './plist'
import { registry } from './registry'

const DISK_UTILITY = '/usr/sbin/diskutil'
const TIMEOUT = 8000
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

/** 分かるのは、故障の予告があるかどうかだけなので、「正常」とはしない。 */
export function parseSmart(info: Plist | null): HealthReading {
  const status = textField(info, 'SMARTStatus')
  if (status === 'Failing') return { health: 'bad', problem: 'predicted-failure', life: null }
  if (status === 'Verified') return { health: 'no-warning', problem: null, life: null }
  return UNKNOWN_HEALTH
}

const readSmart = async (disk: number): Promise<HealthReading> =>
  parseSmart(parsePlist(await readCommand(DISK_UTILITY, ['info', '-plist', `disk${disk}`], TIMEOUT)))

/** 値の読み取り口。テストでは差し替える。 */
export interface DiskSources {
  profile(disk: number): Profile | null
  space(drive: string): Promise<DiskVolume | null>
  smart(disk: number): Promise<HealthReading>
}

const sources: DiskSources = {
  profile: readProfile,
  async space(name) {
    const drive = readDrives().find((d) => d.name === name)
    if (!drive) return null
    const { bsize, blocks, bavail } = await statfs(drive.path)
    return { drive: name, free: bavail * bsize, total: blocks * bsize }
  },
  smart: readSmart
}

/** 1台を読む。休止しているディスクは起こさず、前に読めた値を出す。温度と寿命は、macOSでは読めない。 */
export async function readDisk(
  { profile, space, smart }: DiskSources,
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
  const { health, problem, life, healthAt } = await renewHealth(known, !detailed, () => smart(disk).catch(() => UNKNOWN_HEALTH))
  return { status: { ...base, health, problem, life, volumes }, healthAt, layout, empty: false, detailed }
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

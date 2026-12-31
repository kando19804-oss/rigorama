import { describe, expect, it, vi } from 'vitest'
import { parseStatus, readDisk, type DiskSources, type Profile } from '../../../src/main/mac/disks'
import { listDrives, type Media } from '../../../src/main/mac/drives'
import { decodeMounts, isRemote, type Mount } from '../../../src/main/mac/mounts'
import { listField, parsePlist, textField } from '../../../src/main/mac/plist'
import { parseSmartLog, withinTime } from '../../../src/main/mac/smart'

const plist = (body: string): string =>
  `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0">\n${body}\n</plist>\n`

describe('設定の読み解き', () => {
  it('表、並び、数、文字を取り出す', () => {
    const data = parsePlist(
      plist(`<dict>
        <key>名前</key><string>写真 &amp; 動画 &#x1F4F7;</string>
        <key>Size</key><integer>994610155520</integer>
        <key>On</key><true/>
        <key>Empty</key><string/>
        <key>None</key><dict/>
        <key>List</key><array><string>a</string><dict><key>b</key><real>1.5</real></dict><array/></array>
        <key>Date</key><date>2026-12-31T00:00:00Z</date>
      </dict>`)
    )
    expect(data).toEqual({
      ...{ 名前: '写真 & 動画 📷', Size: 994610155520, On: true, Empty: '', None: {} },
      ...{ List: ['a', { b: 1.5 }, []], Date: '2026-12-31T00:00:00Z' }
    })
    expect([textField(data, '名前'), textField(data, 'Size'), listField(data, 'List').length]).toEqual(['写真 & 動画 📷', null, 3])
  })

  it('途中で切れていたり、深すぎたりすれば、nullにする', () => {
    expect(parsePlist('')).toBeNull()
    expect(parsePlist('<plist><dict><key>a</key>')).toBeNull()
    expect(parsePlist('<plist><dict><string>a</string></dict></plist>')).toBeNull()
    expect(parsePlist(plist('<array>'.repeat(5000)))).toBeNull()
  })

  it('表に、もともとある名前が入っていても、混ざらない', () => {
    expect(textField(parsePlist(plist('<dict/>')), 'toString')).toBeNull()
    expect(textField(parsePlist(plist('<dict><key>__proto__</key><string>x</string></dict>')), 'toString')).toBeNull()
  })
})

const mount = (device: string, folder: string, more: Partial<Mount> = {}): Mount => ({
  ...{ device: `/dev/${device}`, folder, kind: 'apfs', isLocal: true, isHidden: false },
  ...more
})
const media = (name: string, disk: number | null, label: string | null = null): Media => ({ name, disk, isDisk: name === `disk${disk}`, label })

/** 内蔵SSD(0番)、外付け(4番)、ディスクイメージ(6番)のつながったMac。 */
const MEDIA = [
  ...[media('disk0', 0), media('disk0s2', 0), media('disk3', 0), media('disk3s1', 0, 'Sample HD'), media('disk3s1s1', 0, 'com.apple.os.update-0')],
  ...[media('disk3s5', 0, 'Data'), media('disk4', 4), media('disk4s1', 4), media('disk4s2', 4), media('disk5', 4), media('disk5s1', 4, '写真'), media('disk5s2', 4, '動画')],
  ...[media('disk6', null), media('disk6s1', null, 'Installer')]
]

describe('ドライブの一覧', () => {
  it('macOS本体は、本人が付けた名前と、本人のデータの場所にする', () => {
    const drives = listDrives(
      [mount('disk3s5', '/System/Volumes/Data', { isHidden: true }), mount('disk3s1s1', '/'), mount('disk3s6', '/System/Volumes/VM', { isHidden: true })],
      MEDIA
    )
    expect(drives).toEqual([{ name: 'Sample HD', path: '/System/Volumes/Data', disk: 0, isStartup: true }])
  })

  it('外付けの区切りごとに出し、APFSの同じ入れ物の中は1つにまとめる', () => {
    const drives = listDrives(
      [
        mount('disk4s1', '/Volumes/BACKUP', { kind: 'exfat' }),
        mount('disk4s2', '/Volumes/DATA', { kind: 'hfs' }),
        mount('disk5s1', '/Volumes/写真'),
        mount('disk5s2', '/Volumes/動画'),
        mount('disk3s1s1', '/')
      ],
      MEDIA
    )
    expect(drives.map((d) => [d.name, d.disk])).toEqual([['Sample HD', 0], ['BACKUP', 4], ['DATA', 4], ['写真', 4]])
  })

  it('/Volumesの外につないだものは、場所を添えて分ける。片方を抜いても、名前は変わらない', () => {
    const other = mount('disk4s2', '/Users/sample/mnt/Backup', { kind: 'hfs' })
    const both = listDrives([mount('disk4s1', '/Volumes/Backup', { kind: 'exfat' }), other], MEDIA)
    expect(both.map((d) => d.name)).toEqual(['Backup', 'Backup (/Users/sample/mnt)'])
    expect(listDrives([other], MEDIA).map((d) => d.name)).toEqual(['Backup (/Users/sample/mnt)'])
  })

  it('ディスクイメージと共有フォルダーは出さない', () => {
    const shared = mount('', '/Volumes/share', { device: '//guest@nas/share', kind: 'smbfs', isLocal: false })
    expect(listDrives([mount('disk6s1', '/Volumes/Installer'), shared], MEDIA)).toEqual([])
  })
})

it('つないである場所の表を読む', () => {
  const data = Buffer.alloc(2168 * 2)
  data.writeUInt32LE(0x1000 | 0x100000, 64)
  data.write('apfs', 72)
  data.write('/Volumes/写真', 88)
  data.write('/dev/disk5s1', 1112)
  data.write('smbfs', 2168 + 72)
  expect(decodeMounts(data, 1)).toEqual([
    { device: '/dev/disk5s1', folder: '/Volumes/写真', kind: 'apfs', isLocal: true, isHidden: true }
  ])
  expect(decodeMounts(data, 2)[1]).toMatchObject({ kind: 'smbfs', isLocal: false })
})

it('いちばん近い場所で、共有フォルダーの中かを見分ける', () => {
  const mounts = [mount('disk3s1s1', '/'), mount('x', '/Volumes/share', { isLocal: false })]
  expect(isRemote('/Applications/A.app', mounts)).toBe(false)
  expect(isRemote('/Volumes/share/A.app', mounts)).toBe(true)
  expect(isRemote('/Volumes/shared/A.app', mounts)).toBe(false)
  expect(isRemote('/Applications/A.app', [])).toBe(true) // 分からなければ、触らない
})

/** 健康の記録(NVMeのSMART)の形をした、架空のデータ。 */
function smartLog({ warning = 0, celsius = 33, spare = 100, used = 3, mediaErrors = 0 } = {}): Buffer {
  const log = Buffer.alloc(512)
  log[0] = warning
  log.writeUInt16LE(celsius + 273, 1)
  log[3] = spare
  log[4] = 99
  log[5] = used
  log.writeUInt32LE(mediaErrors, 160)
  return log
}

describe('SSDの健康の記録', () => {
  it('温度、残りの寿命、状態を読む', () => {
    expect(parseSmartLog(smartLog())).toEqual({ health: 'good', problem: null, life: 97, temperature: 33, hot: false })
  })

  it.each([
    ['重大な警告', { warning: 0b100 }, { health: 'bad', problem: 'critical-warning' }],
    ['読み取れなかったデータ', { mediaErrors: 2 }, { health: 'caution', problem: 'media-errors' }],
    ['少ない寿命', { used: 92 }, { health: 'caution', problem: 'worn-out', life: 8 }],
    ['書いてよい量を超えた', { used: 130 }, { health: 'caution', life: 0 }]
  ])('%sに気づく', (_name, values, expected) => expect(parseSmartLog(smartLog(values))).toMatchObject(expected))

  it('熱すぎるという警告は、故障とは分ける', () => {
    expect(parseSmartLog(smartLog({ warning: 0b10, celsius: 86 }))).toMatchObject({ health: 'good', hot: true, temperature: 86 })
  })

  it('予備領域が少し減っただけでは、異常にしない。判断は、ディスク自身の警告に任せる', () => {
    expect(parseSmartLog(smartLog({ spare: 98 }))).toMatchObject({ health: 'good' })
    expect(parseSmartLog(smartLog({ spare: 98, warning: 0b1 }))).toMatchObject({ health: 'bad' })
  })

  it('中身のない記録は、読めなかったことにする', () => {
    expect(parseSmartLog(null)).toBeNull()
    expect(parseSmartLog(Buffer.alloc(512))).toBeNull()
    expect(parseSmartLog(Buffer.alloc(100, 1))).toBeNull()
    expect(parseSmartLog(smartLog({ celsius: 400 }))).toMatchObject({ temperature: null })
  })
})

describe('ディスクの読み取り', () => {
  const SSD: Profile = { model: 'SAMPLE SSD', kind: 'SSD', usb: false, asleep: false }
  const VERIFIED = parseStatus({ SMARTStatus: 'Verified' })
  const FAILING = parseStatus({ SMARTStatus: 'Failing' })
  const setUp = (more: Partial<DiskSources> = {}) => {
    const sources: DiskSources = {
      profile: vi.fn(() => SSD),
      space: vi.fn(async (drive: string) => ({ drive, free: 600, total: 1000 })),
      log: vi.fn(async () => parseSmartLog(smartLog())),
      status: vi.fn(async () => VERIFIED),
      ...more
    }
    return sources
  }
  const noLog = { log: async () => null }

  it('記録を読めれば、状態、温度、残りの寿命を出す', async () => {
    const { status } = await readDisk(setUp(), 0, ['Sample HD'], undefined, true)
    expect(status).toMatchObject({ model: 'SAMPLE SSD', health: 'good', problem: null, temperature: 33, life: 97 })
    expect(status.volumes).toEqual([{ drive: 'Sample HD', free: 600, total: 1000 }])
  })

  it('記録を読めない種類では、故障の予告がないことだけを出し、「正常」とはしない', async () => {
    const { status } = await readDisk(setUp(noLog), 4, [], undefined, true)
    expect(status).toMatchObject({ health: 'no-warning', temperature: null, life: null })
  })

  it('macOSが故障を予告していれば、記録がよくても異常にする', async () => {
    const { status } = await readDisk(setUp({ status: async () => FAILING }), 0, [], undefined, true)
    expect(status).toMatchObject({ health: 'bad', problem: 'predicted-failure', life: 97, temperature: 33 })
  })

  it('後で何も読めなくなっても、前に出した異常は消さない', async () => {
    const failing = await readDisk(setUp({ ...noLog, status: async () => FAILING }), 0, [], undefined, false)
    const lost = setUp({ log: () => Promise.reject(new Error('外れた')), status: () => Promise.reject(new Error('返事がない')) })
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    expect((await readDisk(lost, 0, [], failing, false)).status).toMatchObject({ health: 'bad', problem: 'predicted-failure' })
    warn.mockRestore()
  })

  it('故障の予告は、判定を1回読めなかっただけでは消さず、次も確かめる。macOSが取り下げたら消す', async () => {
    let judge = async () => FAILING
    const sources = setUp({ status: () => judge() })
    const failing = await readDisk(sources, 0, [], undefined, false)
    judge = () => Promise.reject(new Error('時間切れ'))
    const kept = await readDisk(sources, 0, [], failing, false)
    expect(kept.status).toMatchObject({ health: 'bad', problem: 'predicted-failure' })
    expect(kept.healthAt).toBe(0)
    judge = async () => VERIFIED
    expect((await readDisk(sources, 0, [], kept, true)).status).toMatchObject({ health: 'good', problem: null })
  })

  it('対応していないものは、取得できないとする', () => {
    expect(parseStatus({ SMARTStatus: 'Not Supported' }).health).toBe('unknown')
    expect(parseStatus(null).health).toBe('unknown')
  })

  it('窓を開いている間は、温度は毎回、状態は10分ごとに確かめる。悪くなったら、待たずに確かめる', async () => {
    const readings = [smartLog(), smartLog({ celsius: 41 }), smartLog({ celsius: 42, mediaErrors: 1 }), smartLog({ celsius: 43, mediaErrors: 1 })]
    const sources = setUp({ log: async () => parseSmartLog(readings.shift()!) })
    let state = await readDisk(sources, 0, [], undefined, true)
    state = await readDisk(sources, 0, [], state, true)
    expect(state.status).toMatchObject({ temperature: 41, health: 'good' })
    expect(sources.status).toHaveBeenCalledTimes(1)
    state = await readDisk(sources, 0, [], state, true)
    expect(state.status).toMatchObject({ temperature: 42, health: 'caution', problem: 'media-errors' })
    await readDisk(sources, 0, [], state, true)
    expect(sources.status).toHaveBeenCalledTimes(2) // 悪いままなら、毎回は確かめない
  })

  it('読めていた記録が読めなくなったら、待たずに確かめる', async () => {
    const readings = [parseSmartLog(smartLog()), null]
    const sources = setUp({ log: async () => readings.shift()! })
    const before = await readDisk(sources, 0, [], undefined, true)
    expect((await readDisk(sources, 0, [], before, true)).status.temperature).toBeNull()
    expect(sources.status).toHaveBeenCalledTimes(2)
  })

  it('休止しているディスクには触れず、前に読めた値を出す', async () => {
    const HDD: Profile = { model: 'SAMPLE HDD', kind: 'HDD', usb: true, asleep: false }
    const before = await readDisk(setUp({ ...noLog, profile: () => HDD }), 4, ['BACKUP'], undefined, true)
    const asleep = setUp({ profile: () => ({ ...HDD, asleep: true }) })
    const { status } = await readDisk(asleep, 4, ['BACKUP'], before, true)
    expect(status).toMatchObject({ asleep: true, health: 'no-warning', volumes: before.status.volumes })
    for (const call of [asleep.space, asleep.log, asleep.status]) expect(call).not.toHaveBeenCalled()
  })

  it('別のディスクに替わったら、前の値を使わない', async () => {
    const before = await readDisk(setUp(), 0, ['Sample HD'], undefined, true)
    const other = setUp({ profile: () => ({ ...SSD, model: 'OTHER', asleep: true, kind: null }) })
    expect((await readDisk(other, 0, ['Sample HD'], before, true)).status).toMatchObject({ health: null, life: null, volumes: [] })
  })

  it('抜かれた後や、空きを読めないときも、止まらない', async () => {
    const gone = setUp({ profile: () => null })
    expect((await readDisk(gone, 4, [], undefined, true)).status.health).toBe('unknown')
    const broken = setUp({ space: () => Promise.reject(new Error('EIO')) })
    expect((await readDisk(broken, 0, ['Sample HD'], undefined, true)).status.volumes).toEqual([])
  })
})

describe('返事の遅いSSD', () => {
  it('待つのをやめ、読めなかったことにする。後から失敗しても、止まらない', async () => {
    let fail = (_: Error): void => {}
    const slow = new Promise<number>((_resolve, reject) => (fail = reject))
    expect(await withinTime(10, slow)).toBeNull()
    fail(new Error('外れた'))
    expect(await withinTime(1000, Promise.resolve(1))).toBe(1)
    await expect(withinTime(1000, Promise.reject(new Error('読めない')))).rejects.toThrow('読めない')
  })
})

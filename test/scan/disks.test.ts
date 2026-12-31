import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  NVME_REPLY_SIZE,
  parseDiskNumber,
  parseIdentity,
  parseKind,
  parseNvmeHealth,
  parsePrediction,
  parseTemperature
} from '../../src/main/pc/disk-data'
import type { DiskDevice, DiskIo } from '../../src/main/pc/disk-io'
import { DiskMonitor, openWindowsDisks, type DiskUpdate } from '../../src/main/pc/disks'
import type { DiskStatus } from '../../src/shared/disk'

// Windowsの返事の形をした、架空のデータ

const SERIAL = 'SERIAL-0000'

function identityReply(model: string, { bus = 11, vendor = '', removable = false } = {}): Buffer {
  const head = Buffer.alloc(40)
  const texts = [vendor, model, SERIAL].map((t) => Buffer.from(`${t}\0`, 'latin1'))
  const at = texts.map((_, i) => 40 + texts.slice(0, i).reduce((n, t) => n + t.length, 0))
  head[10] = Number(removable)
  head.writeUInt32LE(vendor ? at[0]! : 0, 12)
  head.writeUInt32LE(at[1]!, 16)
  head.writeUInt32LE(at[2]!, 24)
  head.writeUInt32LE(bus, 28)
  return Buffer.concat([head, ...texts])
}

function kindReply(hdd: boolean): Buffer {
  const reply = Buffer.alloc(12)
  reply[8] = Number(hdd)
  return reply
}

function temperatureReply(temperature: number, warning = 60): Buffer {
  const reply = Buffer.alloc(40)
  reply.writeInt16LE(warning, 10)
  reply.writeUInt16LE(1, 12)
  reply.writeInt16LE(temperature, 26)
  return reply
}

interface NvmeLog {
  warning?: number
  spare?: number
  used?: number
  mediaErrors?: number
  kelvin?: number
}

function nvmeReply({ warning = 0, spare = 100, used = 3, mediaErrors = 0, kelvin = 308 }: NvmeLog = {}): Buffer {
  const reply = Buffer.alloc(NVME_REPLY_SIZE)
  reply[48] = warning
  reply.writeUInt16LE(kelvin, 49)
  reply[51] = spare
  reply[52] = 10
  reply[53] = used
  reply.writeUInt32LE(mediaErrors, 48 + 160)
  return reply
}

function predictionReply(failing: boolean, attributes: Record<number, number> = {}): Buffer {
  const reply = Buffer.alloc(516)
  reply.writeUInt32LE(Number(failing), 0)
  Object.entries(attributes).forEach(([id, raw], i) => {
    reply[6 + i * 12] = Number(id)
    reply.writeUInt32LE(raw, 6 + i * 12 + 5)
  })
  return reply
}

describe('ディスクの情報の読み解き', () => {
  it('型番とつなぎ方を読み、シリアル番号は取り出さない', () => {
    const usb = parseIdentity(identityReply('Drive 100', { bus: 7, vendor: 'Example ' }))
    expect(usb).toEqual({ model: 'Example Drive 100', usb: true, nvme: false, removable: false })
    expect(parseIdentity(identityReply('Drive 200', { bus: 17, vendor: 'NVMe' }))).toMatchObject({
      model: 'Drive 200',
      nvme: true
    })
    expect(JSON.stringify(usb)).not.toContain(SERIAL)
  })

  it('型番に混ざった、表示を偽装できる文字は取り除く', () => {
    expect(parseIdentity(identityReply('AB\u0007\u001bC'))!.model).toBe('AB C')
  })

  it('範囲の外を指す返事や、短い返事でも落ちない', () => {
    const broken = identityReply('Drive')
    broken.writeUInt32LE(9999, 16)
    expect(parseIdentity(broken)!.model).toBeNull()
    for (const parse of [parseIdentity, parseKind, parseTemperature, parseNvmeHealth, parseDiskNumber]) {
      expect(parse(null)).toBeNull()
      expect(parse(Buffer.alloc(3))).toBeNull()
    }
    expect(parsePrediction(Buffer.alloc(3), 'HDD')).toBeNull()
    expect(parsePrediction(Buffer.alloc(4), 'HDD')!.health).toBe('no-warning')
  })

  it('温度は、読めていない値を捨て、ディスクが決めた警告の温度と比べる', () => {
    expect(parseTemperature(temperatureReply(33))).toEqual({ temperature: 33, hot: false })
    expect(parseTemperature(temperatureReply(60))!.hot).toBe(true)
    expect(parseTemperature(temperatureReply(60, -32768))!.hot).toBe(false)
    expect(parseTemperature(temperatureReply(0))).toBeNull()
    expect(parseTemperature(temperatureReply(-32768))).toBeNull()
  })

  it.each<[string, NvmeLog, object]>([
    ['正常', {}, { health: 'good', problem: null, life: 97 }],
    ['予備領域の不足', { warning: 1 }, { health: 'bad', problem: 'critical-warning' }],
    ['読み取り専用', { warning: 8 }, { health: 'bad' }],
    ['予備領域が下限を割った', { spare: 9 }, { health: 'bad' }],
    ['温度だけの警告は、故障ではない', { warning: 2 }, { health: 'good' }],
    ['読み取れなかったデータ', { mediaErrors: 1 }, { health: 'caution', problem: 'media-errors' }],
    ['寿命が残り10%', { used: 90 }, { health: 'caution', problem: 'worn-out', life: 10 }],
    ['寿命を使い切った', { used: 130 }, { health: 'caution', life: 0 }]
  ])('NVMe: %s', (_name, log, expected) => {
    expect(parseNvmeHealth(nvmeReply(log))).toMatchObject(expected)
  })

  it('NVMe: 中身のない返事は、正常と見なさない', () => {
    expect(parseNvmeHealth(Buffer.alloc(NVME_REPLY_SIZE))).toBeNull()
  })

  it.each<[string, Buffer, object]>([
    ['正常', predictionReply(false, { 5: 0, 9: 5000, 0xc5: 0 }), { health: 'good', problem: null }],
    ['代替処理済み', predictionReply(false, { 5: 1 }), { health: 'caution', problem: 'bad-sectors' }],
    ['代替処理待ち', predictionReply(false, { 0xc5: 8 }), { health: 'caution' }],
    ['回復不能', predictionReply(false, { 0xc6: 2 }), { health: 'caution' }],
    ['上の桁だけに入った別の値', predictionReply(false, { 5: 0x70000 }), { health: 'good' }],
    ['故障の予告', predictionReply(true, { 5: 0 }), { health: 'bad', problem: 'predicted-failure' }],
    ['詳しい値がない', predictionReply(false), { health: 'no-warning', problem: null }]
  ])('HDD: %s', (_name, reply, expected) => {
    expect(parsePrediction(reply, 'HDD')).toMatchObject(expected)
  })

  it('SATAのSSDは、詳しい値を見ずに予告だけで決める', () => {
    expect(parsePrediction(predictionReply(false, { 5: 3 }), 'SSD')!.health).toBe('no-warning')
    expect(parsePrediction(predictionReply(true), 'SSD')!.health).toBe('bad')
  })

  it('光学ドライブの番号を、ディスクの番号と間違えない', () => {
    const reply = Buffer.alloc(12)
    reply.writeUInt32LE(2, 0)
    expect(parseDiskNumber(reply)).toBeNull()
    reply.writeUInt32LE(7, 0)
    reply.writeUInt32LE(3, 4)
    expect(parseDiskNumber(reply)).toBe(3)
  })
})

interface FakeDisk {
  identity: Buffer
  hdd?: boolean
  drives?: Record<string, { free: number; total: number } | null>
  temperature?: number
  prediction?: Buffer | null
  nvme?: Buffer | null
  awake?: boolean
  media?: boolean
  hangs?: boolean
  /** 尋ねても、すぐに失敗する。 */
  broken?: boolean
}

/** 架空のディスクの返事をする。 */
class FakeIo implements DiskIo {
  readonly asked: string[] = []
  opened = 0
  /** 載っているディスクを答えないドライブ。 */
  slowDrives: string[] = []
  disks: Record<number, FakeDisk> = {}

  constructor(disks: Record<number, FakeDisk>) {
    this.disks = disks
  }

  count = (what: string): number => this.asked.filter((a) => a === what).length

  list() {
    return {
      disks: Object.keys(this.disks).map(Number),
      drives: Object.values(this.disks).flatMap((d) => Object.keys(d.drives ?? {}))
    }
  }

  async open(name: string): Promise<DiskDevice> {
    this.opened++
    const close = (): void => void this.opened--
    const number = /^PhysicalDrive(\d+)$/.exec(name)?.[1]
    if (number === undefined) {
      if (this.slowDrives.includes(name)) return new Promise(() => {})
      const reply = Buffer.alloc(12)
      reply.writeUInt32LE(7, 0)
      const on = Object.entries(this.disks).find(([, d]) => name in (d.drives ?? {}))!
      reply.writeUInt32LE(Number(on[0]), 4)
      return { control: async () => reply, isAwake: async () => true, close }
    }
    const disk = this.disks[Number(number)]!
    return {
      control: async (code, input) => {
        const what = code === 0x2d1400 ? `property${input!.readUInt32LE(0)}` : code.toString(16)
        this.asked.push(`${number}:${what}`)
        if (disk.hangs) return new Promise(() => {})
        if (disk.broken) return null
        switch (what) {
          case 'property0':
            return disk.identity
          case 'property7':
            return kindReply(disk.hdd ?? false)
          case 'property52':
            return disk.temperature === undefined ? null : temperatureReply(disk.temperature)
          case 'property50':
            return disk.nvme ?? null
          case '2d1100':
            return disk.prediction ?? null
          case '700a0':
            return disk.media === false ? null : Buffer.alloc(32)
          default:
            return null
        }
      },
      isAwake: async () => disk.awake ?? true,
      close
    }
  }

  async space(drive: string) {
    this.asked.push(drive)
    return Object.values(this.disks).find((d) => drive in (d.drives ?? {}))!.drives![drive]!
  }
}

const space = { free: 40, total: 100 }
const hdd = (overrides: Partial<FakeDisk> = {}): FakeDisk => ({
  identity: identityReply('HDD-A'),
  hdd: true,
  temperature: 33,
  prediction: predictionReply(false, { 5: 0 }),
  drives: { 'D:': space, 'E:': space },
  ...overrides
})
const nvme = (overrides: Partial<FakeDisk> = {}): FakeDisk => ({
  identity: identityReply('SSD-B', { bus: 17 }),
  temperature: 35,
  nvme: nvmeReply(),
  drives: { 'C:': space },
  ...overrides
})

describe('ディスクの見張り', () => {
  let monitor: DiskMonitor | null = null
  beforeEach(() => void vi.useFakeTimers())
  afterEach(() => {
    monitor?.stop()
    vi.useRealTimers()
  })

  const watch = (io: FakeIo) => {
    const received: DiskStatus[][] = []
    monitor = new DiskMonitor(({ shown }) => void (shown && received.push(shown)), () => openWindowsDisks(io), 'C:')
    monitor.start('detail')
    return { received, latest: () => received.at(-1)!, monitor }
  }
  const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms)

  it('Windowsの入っているディスクを先頭に、まとめて知らせる', async () => {
    const io = new FakeIo({ 0: hdd(), 1: nvme(), 2: hdd({ identity: identityReply('HDD-X'), drives: {} }) })
    const { received } = watch(io)
    await pass(0)
    expect(received).toHaveLength(1)
    expect(received[0]!.map((d) => d.model)).toEqual(['SSD-B', 'HDD-A', 'HDD-X'])
    expect(received[0]![0]).toEqual({
      model: 'SSD-B',
      kind: 'SSD',
      usb: false,
      asleep: false,
      health: 'good',
      problem: null,
      temperature: 35,
      hot: false,
      life: 97,
      volumes: [{ drive: 'C:', ...space }],
      number: 1,
      drives: ['C:']
    })
    expect(received[0]![1]!.volumes.map((v) => v.drive)).toEqual(['D:', 'E:'])
    expect(io.opened).toBe(0) // 開いたものは、すべて閉じている
  })

  it('変わったときだけ知らせ、健康状態は10分ごとに読む', async () => {
    const io = new FakeIo({ 0: hdd() })
    const { received, latest } = watch(io)
    await pass(60_000)
    expect(received).toHaveLength(1)
    expect(io.count('0:2d1100')).toBe(1)
    expect(io.count('0:property52')).toBe(7)
    io.disks[0]!.temperature = 41
    io.disks[0]!.prediction = predictionReply(true)
    await pass(10_000)
    expect(latest()[0]).toMatchObject({ temperature: 41, health: 'good' })
    await pass(530_000)
    expect(latest()[0]).toMatchObject({ health: 'bad' })
  })

  it('PCの時計が戻されても、健康状態を読み直す', async () => {
    const io = new FakeIo({ 0: hdd() })
    const { latest } = watch(io)
    await pass(0)
    vi.setSystemTime(Date.now() - 9 * 3_600_000)
    io.disks[0]!.prediction = predictionReply(true)
    await pass(10_000)
    expect(latest()[0]!.health).toBe('bad')
  })

  it('抜き差しは、次の読み取りで反映する', async () => {
    const io = new FakeIo({ 0: hdd() })
    const { latest } = watch(io)
    await pass(0)
    io.disks = { ...io.disks, 1: nvme() }
    await pass(10_000)
    expect(latest()).toHaveLength(2)
    delete io.disks[0]
    await pass(10_000)
    expect(latest().map((d) => d.model)).toEqual(['SSD-B'])
  })

  it('同じ番号に別のディスクがつながったら、健康状態を読み直す', async () => {
    const io = new FakeIo({ 0: hdd({ prediction: predictionReply(true) }) })
    const { latest } = watch(io)
    await pass(0)
    expect(latest()[0]!.health).toBe('bad')
    io.disks[0] = hdd({ identity: identityReply('HDD-Z') })
    await pass(10_000)
    expect(latest()[0]).toMatchObject({ model: 'HDD-Z', health: 'good' })
  })

  it('休止しているディスクは起こさず、前に読んだ値を残す', async () => {
    const io = new FakeIo({ 0: hdd(), 1: hdd({ identity: identityReply('HDD-S'), awake: false, drives: {} }) })
    const { latest } = watch(io)
    await pass(0)
    expect(latest()[1]).toMatchObject({ asleep: true, health: null, temperature: null })
    io.disks[0]!.awake = false
    io.asked.length = 0
    await pass(10_000)
    expect(latest()[0]).toMatchObject({ asleep: true, health: 'good', temperature: null })
    expect(latest()[0]!.volumes).toHaveLength(2)
    // 覚えている値で答えられる問いだけを送る
    expect(new Set(io.asked)).toEqual(new Set(['0:property0', '0:property7', '1:property0', '1:property7']))
  })

  it('返事のないディスクがあっても、ほかは1秒で出し、重ねて尋ねない', async () => {
    const io = new FakeIo({ 0: hdd({ hangs: true }), 1: nvme() })
    const { received, latest, monitor } = watch(io)
    await pass(1000)
    expect(latest().map((d) => d.model)).toEqual(['SSD-B'])
    await pass(9000)
    expect(latest()[1]).toMatchObject({ model: null, health: 'unknown', volumes: [] })
    await pass(60_000)
    expect(io.count('0:property0')).toBe(1)
    expect(received).toHaveLength(2)
    expect(monitor.stuck).toBe(true)
  })

  it('いつも遅いディスクがあっても、ほかのディスクは10秒ごとに読む', async () => {
    const io = new FakeIo({ 0: hdd(), 1: nvme() })
    const space = io.space.bind(io)
    io.space = async (drive) => {
      if (drive === 'D:') await new Promise((resolve) => setTimeout(resolve, 11_000))
      return space(drive)
    }
    const { latest } = watch(io)
    await pass(60_500)
    expect(io.count('1:property52')).toBe(7)
    expect(latest()[0]!.health).toBe('good')
  })

  it('読む直前に抜かれたディスクは、読めないディスクとして出さない', async () => {
    const io = new FakeIo({ 0: hdd(), 1: nvme() })
    const { received } = watch(io)
    await pass(0)
    const list = io.list.bind(io)
    io.list = () => {
      const before = list()
      delete io.disks[0] // 一覧を作った直後に抜かれた
      return before
    }
    const open = io.open.bind(io)
    io.open = async (name) => (name === 'PhysicalDrive0' ? null! : open(name))
    await pass(10_000)
    expect(received.at(-1)!.map((d) => d.model)).toEqual(['SSD-B'])
    expect(received.flat().some((d) => d.health === 'unknown')).toBe(false)
  })

  it('返事がなくなっても、前に出した異常は消さない', async () => {
    const io = new FakeIo({ 0: hdd({ prediction: predictionReply(true) }) })
    const { latest } = watch(io)
    await pass(0)
    io.disks[0]!.hangs = true
    await pass(20_000)
    expect(latest()[0]).toMatchObject({
      model: 'HDD-A',
      health: 'bad',
      problem: 'predicted-failure',
      temperature: null
    })
  })

  it('読めない値は、読めないと知らせる', async () => {
    const usb = identityReply('USB-C', { bus: 7 })
    const io = new FakeIo({ 0: { identity: usb, hdd: true, drives: { 'F:': space, 'G:': null } } })
    const { latest } = watch(io)
    await pass(0)
    expect(latest()[0]).toMatchObject({ usb: true, health: 'unknown', temperature: null })
    expect(latest()[0]!.volumes.map((v) => v.drive)).toEqual(['F:']) // 中身を読めないドライブは出さない
  })

  it('カードの入っていないカードリーダーは出さず、入れたら出す', async () => {
    const reader = identityReply('Reader', { bus: 7, removable: true })
    const io = new FakeIo({ 0: hdd(), 3: { identity: reader, media: false } })
    const { latest } = watch(io)
    await pass(0)
    expect(latest().map((d) => d.model)).toEqual(['HDD-A'])
    io.disks[3]!.awake = false
    await pass(10_000)
    expect(latest().map((d) => d.model)).toEqual(['HDD-A']) // 休止しても、出てこない
    Object.assign(io.disks[3]!, { awake: true, media: true })
    await pass(10_000)
    expect(latest().map((d) => d.model)).toEqual(['HDD-A', 'Reader'])
  })

  it('止めた後は知らせず、もう一度始めると今の状態を知らせる', async () => {
    const io = new FakeIo({ 0: hdd() })
    const { received, monitor } = watch(io)
    monitor.stop()
    await pass(30_000)
    expect(received).toHaveLength(0)
    monitor.announce() // まだ何も読めていない
    expect(received).toHaveLength(0)
    monitor.start('detail')
    await pass(0)
    monitor.announce() // 知らせた後で、画面の準備ができたとき
    expect(received).toHaveLength(2)
    expect(received[1]).toEqual(received[0])
  })

  it('答えないドライブがあっても、ほかのディスクは2秒で出す', async () => {
    const io = new FakeIo({
      0: hdd(),
      1: nvme(),
      2: hdd({ identity: identityReply('HDD-F'), drives: { 'F:': space } })
    })
    io.slowDrives = ['D:']
    const { received, latest } = watch(io)
    await pass(2000)
    expect(latest().map((d) => [d.model, d.volumes.map((v) => v.drive)])).toEqual([
      ['SSD-B', ['C:']],
      ['HDD-A', ['E:']],
      ['HDD-F', ['F:']]
    ])
    await pass(40_000)
    expect(received.flat().every((d) => d.health === 'good')).toBe(true)
  })

  it('読んでいる途中に最小化して戻しても、読めないとは出さない', async () => {
    const io = new FakeIo({ 0: hdd() })
    let answer = (): void => {}
    const space = io.space.bind(io)
    io.space = async (drive) => {
      await new Promise<void>((resolve) => (answer = resolve))
      return space(drive)
    }
    const { received, monitor } = watch(io)
    await pass(500)
    monitor.stop()
    monitor.start('detail')
    await pass(500)
    answer()
    await pass(0)
    answer()
    await pass(1000)
    expect(received.map((disks) => disks.map((d) => d.health))).toEqual([['good']])
  })

  it('尋ねてもすぐ失敗するようになったら、前に出した異常を残し、尋ね直す', async () => {
    const io = new FakeIo({ 0: hdd({ prediction: predictionReply(true) }) })
    const { latest } = watch(io)
    await pass(0)
    io.disks[0]!.broken = true
    await pass(1_200_000)
    expect(latest()[0]).toMatchObject({ model: 'HDD-A', health: 'bad', problem: 'predicted-failure' })
    io.disks[0] = hdd()
    await pass(10_000)
    expect(latest()[0]!.health).toBe('good')
  })

  it('ドライブが一時的に読めなくなっても、前に出した注意を消さない', async () => {
    const io = new FakeIo({ 0: hdd({ prediction: predictionReply(false, { 5: 9 }) }) })
    const { latest } = watch(io)
    await pass(0)
    io.disks[0]!.drives = { 'D:': space, 'E:': null }
    await pass(10_000)
    io.disks[0]!.drives = { 'D:': space, 'E:': space }
    io.disks[0]!.prediction = null
    await pass(1_200_000)
    expect(latest()[0]).toMatchObject({ health: 'caution', problem: 'bad-sectors' })
    expect(latest()[0]!.volumes).toHaveLength(2)
  })

  it('急に何も答えなくなったディスクを、正常のままにしない', async () => {
    const io = new FakeIo({ 0: hdd() })
    const { latest } = watch(io)
    await pass(0)
    expect(latest()[0]!.health).toBe('good')
    io.disks[0]!.broken = true
    await pass(10_000)
    expect(latest()[0]).toMatchObject({ model: 'HDD-A', health: 'unknown', temperature: null })
    io.disks[0]!.broken = false // 一瞬だけの失敗だった
    await pass(10_000)
    expect(latest()[0]).toMatchObject({ health: 'good', temperature: 33 })
  })

  it('詳しい値だけが読めなくなっても、前に出した警告を消さない', async () => {
    const io = new FakeIo({
      0: hdd({ prediction: predictionReply(false, { 5: 9 }) }),
      1: nvme({ nvme: nvmeReply({ warning: 4 }) })
    })
    const { latest } = watch(io)
    await pass(0)
    io.disks[0]!.prediction = predictionReply(false)
    io.disks[1]!.nvme = null
    io.disks[1]!.prediction = predictionReply(false)
    await pass(1_200_000)
    expect(latest().map((d) => [d.health, d.problem])).toEqual([
      ['bad', 'critical-warning'],
      ['caution', 'bad-sectors']
    ])
  })

  it('NVMeと名乗らないSSDでも、NVMeの詳しい値を先に尋ねる', async () => {
    const raid = nvme({
      identity: identityReply('SSD-R', { bus: 8 }),
      nvme: nvmeReply({ used: 95 }),
      prediction: predictionReply(false)
    })
    const { latest } = watch(new FakeIo({ 0: raid }))
    await pass(0)
    expect(latest()[0]).toMatchObject({ kind: 'SSD', health: 'caution', problem: 'worn-out', life: 5 })
  })

  it('返事を待っている間に抜かれたディスクは、出し直さない', async () => {
    const io = new FakeIo({ 0: hdd(), 1: nvme() })
    const { received, latest } = watch(io)
    await pass(0)
    io.disks[0]!.hangs = true
    await pass(15_000)
    delete io.disks[0]
    await pass(10_000)
    expect(latest().map((d) => d.model)).toEqual(['SSD-B'])
    expect(received.flat().some((d) => d.health === 'unknown')).toBe(false)
  })

  it('同じ型番の別のディスクに替わったら、健康状態を読み直す', async () => {
    const worn = { prediction: predictionReply(false, { 5: 9 }) }
    const io = new FakeIo({ 0: hdd({ ...worn, drives: { 'D:': space } }) })
    const { latest, monitor } = watch(io)
    await pass(0)
    expect(latest()[0]!.health).toBe('caution')
    io.disks[0] = hdd({ drives: { 'D:': { free: 40, total: 200 } } }) // 容量が違う
    await pass(10_000)
    expect(latest()[0]!.health).toBe('good')
    monitor.stop()
    io.disks[0] = hdd({ ...worn, drives: { 'D:': { free: 40, total: 200 } } }) // 最小化の間に替わった
    monitor.start('detail')
    await pass(0)
    expect(latest()[0]!.health).toBe('caution')
  })

  describe('窓が見えない間', () => {
    const HOUR = 3_600_000

    const rest = (io: FakeIo, firstWait?: number) => {
      const received: DiskUpdate[] = []
      monitor = new DiskMonitor((update) => received.push(update), () => openWindowsDisks(io), 'C:')
      monitor.start('health', firstWait)
      return { received, latest: () => received.at(-1)!.all, monitor }
    }

    it('1時間ごとに健康状態だけを読み、温度と空きには触れない', async () => {
      const io = new FakeIo({ 0: hdd(), 1: nvme() })
      const { received, latest } = rest(io, 60_000)
      await pass(59_000)
      expect(io.asked).toEqual([])
      await pass(1000)
      expect(received).toHaveLength(1)
      expect(received[0]!.shown).toBeNull()
      expect(latest().map((d) => [d.drives, d.health, d.temperature])).toEqual([
        [['C:'], 'good', null],
        [['D:', 'E:'], 'good', null]
      ])
      io.disks[0]!.prediction = predictionReply(true)
      await pass(HOUR - 1000)
      expect(io.count('0:2d1100')).toBe(1)
      await pass(1000)
      expect(io.count('0:2d1100')).toBe(2)
      expect(latest()[1]).toMatchObject({ health: 'bad', drives: ['D:', 'E:'] })
      expect(io.asked.filter((a) => /property52|^[A-Z]:/.test(a))).toEqual([])
    })

    it('PCの時計が1時間戻されても、読み直す', async () => {
      const io = new FakeIo({ 0: hdd() })
      const { latest } = rest(io, 60_000)
      await pass(60_000)
      io.disks[0]!.prediction = predictionReply(true)
      vi.setSystemTime(Date.now() - HOUR)
      await pass(HOUR)
      expect(latest()[0]!.health).toBe('bad')
    })

    it('休止しているディスクは起こさず、動いているときに読む', async () => {
      const io = new FakeIo({ 0: hdd({ awake: false, prediction: predictionReply(true) }) })
      const { latest } = rest(io, 60_000)
      await pass(60_000)
      expect(io.count('0:2d1100')).toBe(0)
      expect(latest()[0]).toMatchObject({ asleep: true, health: null })
      // 使われて動いている間に気づけるように、休止していたディスクだけは10分ごとに確かめる
      io.disks[0]!.awake = true
      await pass(HOUR / 6)
      expect(latest()[0]!.health).toBe('bad')
    })

    it('休止しているディスクを確かめる間も、動いているディスクは1時間に1度しか読まない', async () => {
      const io = new FakeIo({ 0: hdd({ awake: false }), 1: nvme() })
      const { received } = rest(io)
      await pass(0)
      await pass(HOUR - 1000)
      expect(io.count('1:property50')).toBe(1)
      expect(io.count('0:property0')).toBe(6)
      expect(io.count('0:2d1100')).toBe(0)
      expect(received).toHaveLength(1)
      await pass(1000)
      expect(io.count('1:property50')).toBe(2)
      expect(received).toHaveLength(2) // 1時間ごとには、変わりがなくても知らせる
    })

    it('すぐに開き直した窓にも、閉じる前の古い温度を出さない', async () => {
      const io = new FakeIo({ 0: hdd({ temperature: 45 }), 1: nvme() })
      const { received, monitor } = rest(io)
      monitor.start('detail')
      await pass(0)
      monitor.start('health')
      await pass(HOUR / 2)
      io.disks[0]!.temperature = 33
      const space = io.space.bind(io)
      io.space = async (drive) => {
        if (drive === 'D:') await new Promise((resolve) => setTimeout(resolve, 3000))
        return space(drive)
      }
      const before = received.length
      monitor.start('detail')
      await pass(5000)
      const shown = received.slice(before).flatMap((u) => u.shown ?? [])
      expect(shown.filter((d) => d.number === 0).map((d) => d.temperature)).toEqual([33])
    })

    it('返事をしないままのディスクも、開き直した窓に出す', async () => {
      const io = new FakeIo({ 0: hdd({ hangs: true }) })
      const { received, monitor } = rest(io)
      await pass(11_000)
      const before = received.length
      monitor.start('detail')
      await pass(1000)
      expect(received.length).toBeGreaterThan(before)
      expect(received.at(-1)!.shown).toMatchObject([{ health: 'unknown' }])
    })

    it('窓を閉じると1時間後から読み、開き直すと、すぐに温度と空きも読む', async () => {
      const io = new FakeIo({ 0: hdd() })
      const { received, latest, monitor } = rest(io, 60_000)
      monitor.start('detail')
      await pass(0)
      expect(latest()[0]).toMatchObject({ temperature: 33, health: 'good' })
      monitor.start('health')
      monitor.start('health') // 最小化してから閉じたとき。待つ時間は延びない
      await pass(HOUR - 1000)
      expect(io.count('0:2d1100')).toBe(1)
      await pass(1000)
      expect(io.count('0:2d1100')).toBe(2)
      const before = received.length
      monitor.start('detail')
      monitor.announce() // 新しい窓に、温度のない前の状態を渡さない
      expect(received).toHaveLength(before)
      await pass(0)
      const [disk] = received.at(-1)!.shown!
      expect(disk).toMatchObject({ temperature: 33 })
      expect(disk!.volumes).toHaveLength(2)
    })

    it('休止していて何も変わらなくても、戻した窓には今の状態を知らせる', async () => {
      const io = new FakeIo({ 0: hdd() })
      const { received, monitor } = rest(io, 60_000)
      monitor.start('detail')
      await pass(0)
      monitor.start('health')
      io.disks[0]!.awake = false
      await pass(HOUR)
      expect(received.at(-1)!.shown).toBeNull()
      monitor.start('detail')
      await pass(0)
      const [disk] = received.at(-1)!.shown!
      expect(disk).toMatchObject({ asleep: true, health: 'good' })
      expect(disk!.volumes).toHaveLength(2)
    })

    it('まだ1度も読んでいなければ、すぐに読む', async () => {
      const { latest } = rest(new FakeIo({ 0: hdd({ prediction: predictionReply(true) }) }))
      await pass(0)
      expect(latest()[0]!.health).toBe('bad')
    })

    it('開き直した窓では、温度と空きを読むまで遅いディスクを出さず、アイコンには前の状態を残す', async () => {
      const io = new FakeIo({ 0: hdd({ prediction: predictionReply(true) }), 1: nvme() })
      const { received, monitor } = rest(io)
      await pass(0)
      const open = io.open.bind(io)
      io.open = async (name) => {
        if (name === 'PhysicalDrive0') await new Promise((resolve) => setTimeout(resolve, 3000))
        return open(name)
      }
      const before = received.length
      monitor.start('detail')
      await pass(1000)
      expect(received.at(-1)!.shown!.map((d) => d.model)).toEqual(['SSD-B'])
      await pass(2000)
      const updates = received.slice(before)
      expect(updates.at(-1)!.shown).toHaveLength(2)
      const shown = updates.flatMap((u) => u.shown ?? [])
      expect(shown.every((d) => d.temperature !== null && d.volumes.length > 0)).toBe(true)
      expect(updates.every((u) => u.all.some((d) => d.health === 'bad'))).toBe(true)
    })

    it('1台しかない遅いディスクを、読み終わる前に「1台もない」とは知らせない', async () => {
      const io = new FakeIo({ 0: hdd() })
      const { received, monitor } = rest(io)
      await pass(0)
      io.disks[0]!.hangs = true
      monitor.start('detail')
      await pass(9000)
      expect(received.every((u) => u.shown === null)).toBe(true)
      await pass(1000)
      expect(received.at(-1)!.shown).toMatchObject([{ model: 'HDD-A', health: 'unknown' }])
    })

    it('ドライブの場所を調べている途中か、調べ終わったかを知らせる', async () => {
      const io = new FakeIo({ 0: hdd({ prediction: predictionReply(true) }) })
      const open = io.open.bind(io)
      io.open = async (name) => {
        if (name === 'D:') await new Promise((resolve) => setTimeout(resolve, 1500))
        return open(name)
      }
      const { received } = rest(io)
      await pass(5000)
      expect(received.map(({ all: [d], located }) => [d!.health, d!.drives, located])).toEqual([
        ['bad', ['E:'], false],
        ['bad', ['D:', 'E:'], true]
      ])
      io.slowDrives = ['D:'] // 答えなくなっても、10秒で調べ終わったことにする
      await pass(HOUR + 11_000)
      expect(received.at(-1)!.located).toBe(true)
    })

    it('健康状態だけを読んでいる途中に窓が開いたら、温度と空きも読み直す', async () => {
      const io = new FakeIo({ 0: hdd() })
      const open = io.open.bind(io)
      io.open = async (name) => {
        if (name.startsWith('Physical')) await new Promise((resolve) => setTimeout(resolve, 300))
        return open(name)
      }
      const { latest, monitor } = rest(io, 60_000)
      await pass(60_100)
      monitor.start('detail')
      await pass(1000)
      expect(latest()[0]).toMatchObject({ temperature: 33, health: 'good' })
    })
  })

  it('Windowsの機能を使えなければ、空の一覧を知らせる', async () => {
    const received: DiskStatus[][] = []
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    monitor = new DiskMonitor(
      ({ shown }) => received.push(shown!),
      () => {
        throw new Error('使えない')
      },
      'C:'
    )
    monitor.start('detail')
    await pass(20_000)
    expect(received).toEqual([[]])
    expect(error).toHaveBeenCalled()
    error.mockRestore()
  })
})

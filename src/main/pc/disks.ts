import type { DiskHealth, DiskProblem, DiskStatus, DiskVolume } from '../../shared/disk'
import {
  NVME_REPLY_SIZE,
  parseDiskNumber,
  parseIdentity,
  parseKind,
  parseNvmeHealth,
  parsePrediction,
  parseTemperature,
  UNKNOWN_HEALTH,
  type HealthReading
} from './disk-data'
import type { DiskDevice, DiskIo } from './disk-io'

/** detail=温度と空きも読む(窓が見えている間)。health=健康状態だけを読む。 */
export type WatchMode = 'detail' | 'health'

const INTERVALS: Record<WatchMode, number> = { detail: 10_000, health: 600_000 }
/**
 * 健康状態だけのときは、HDDが休止に入れるように、6回に1回(1時間ごと)だけ読む。
 * ほかの回は、前に休止していたディスクが動いているかを確かめ、動いていれば読む。
 */
const HEALTH_TURNS = 6
/** 温度と空きも読む間の、健康状態を読む間隔。HDDでは1回に0.1〜0.3秒かかるうえ、めったに変わらないので、間を空ける。 */
const HEALTH_INTERVAL = 600_000

/** 画面に出す状態に、ディスクを見分けるための情報を足したもの。 */
export interface WatchedDisk extends DiskStatus {
  /** Windowsが付けた番号。抜き差しすると、変わることがある。 */
  number: number
  /** 載っているドライブ名。中身を読めないものも含む。 */
  drives: string[]
}
/** これより返事が遅いディスクは、読めないものとして扱う。 */
const TIMEOUT = 10_000
/** 遅いものに合わせて待つ時間の上限。過ぎたら、そろった分だけで先へ進む。 */
const FIRST_WAIT = 1000

const QUERY_PROPERTY = 0x2d1400
const DEVICE_NUMBER = 0x2d1080
const PREDICT_FAILURE = 0x2d1100
const DISK_GEOMETRY = 0x700a0
const PROPERTY = { identity: 0, kind: 7, adapterProtocol: 49, deviceProtocol: 50, temperature: 52 }

const propertyQuery = (id: number, extra = Buffer.alloc(4)): Buffer => {
  const head = Buffer.alloc(8)
  head.writeUInt32LE(id, 0)
  return Buffer.concat([head, extra])
}

/** NVMeの、健康状態のログ(ページ2)を求める。 */
const nvmeQuery = (id: number): Buffer => {
  const extra = Buffer.alloc(40 + 512)
  const request = { protocolNvme: 3, dataTypeLogPage: 2, healthPage: 2, sub: 0, offset: 40, length: 512 }
  Object.values(request).forEach((value, i) => extra.writeUInt32LE(value, i * 4))
  return propertyQuery(id, extra)
}

/** 1台のディスクについて、覚えておくこと。 */
export interface DiskState {
  status: DiskStatus
  /** 健康状態を最後に読んだ時刻。0なら、次に読み直す。 */
  healthAt: number
  /** これまでに読めた、ドライブ名と容量。別のディスクに替わったことに気づくために使う。 */
  layout: ReadonlyMap<string, number>
  /** カードの入っていないカードリーダー。 */
  empty: boolean
  /** 温度と空きも読んだか。読んでいないものは、画面に出さない。 */
  detailed: boolean
}

export const BLANK: DiskStatus = {
  model: null,
  kind: null,
  usb: false,
  asleep: false,
  health: null,
  problem: null,
  temperature: null,
  hot: false,
  life: null,
  volumes: []
}

const diskName = (disk: number): string => `PhysicalDrive${disk}`

export const NO_LAYOUT: ReadonlyMap<string, number> = new Map()

/** ディスクを読む口。OSごとに違う。 */
export interface DiskReader {
  /** つながっているディスクの番号と、ドライブ名。ディスクには触れない。 */
  list(): { disks: number[]; drives: string[] }
  /** ドライブの載っているディスクの番号。分からなければnull。 */
  diskOf(drive: string): Promise<number | null>
  /** drivesは、そのディスクに載っているドライブ名。detailedなら、温度と空きも読む。 */
  read(
    disk: number,
    drives: readonly string[],
    before: DiskState | undefined,
    detailed: boolean
  ): Promise<DiskState>
}

export const openWindowsDisks = (io: DiskIo): DiskReader => ({
  list: () => io.list(),
  diskOf: (drive) => diskOf(io, drive),
  read: (disk, drives, before, detailed) => readDisk(io, diskName(disk), drives, before, detailed)
})

const NO_REPLY: unique symbol = Symbol('返事がない')
/** 前に尋ねた分の返事を、まだ待っている。 */
const STILL_WAITING: unique symbol = Symbol('待っている')

export interface DiskUpdate {
  all: WatchedDisk[]
  /** 画面に出すもの。温度と空きをまだ読んでいないディスクは除く。まだ出せるものがなければnull。 */
  shown: WatchedDisk[] | null
  /** どのドライブがどのディスクにあるかを、調べ終わっているか。 */
  located: boolean
}

/** このPCのディスクの、空き、温度、健康状態を見張り、変わったら知らせる。 */
export class DiskMonitor {
  private io: DiskReader | null = null
  private mode: WatchMode | null = null
  /** 1度でも読み始めたか。 */
  private polled = false
  /** ドライブの場所を調べている途中の数。 */
  private locating = 0
  private timer: NodeJS.Timeout | null = null
  private readonly states = new Map<number, DiskState>()
  /** ドライブ名 → 載っているディスクの番号。 */
  private readonly places = new Map<string, number | null>()
  /** まだ返事を待っている読み取り。 */
  private readonly waiting = new Set<string>()
  private published = ''

  constructor(
    private readonly onChange: (update: DiskUpdate) => void,
    private readonly openIo: () => DiskReader,
    /** OSの入っているドライブの名前。最初に出す。 */
    private readonly systemDrive: string
  ) {}

  /** 見張りを始めるか、読み方を変える。firstWaitは、初めて読むまでの時間(ミリ秒)。 */
  start(mode: WatchMode, firstWait = 0): void {
    if (this.mode === mode) return
    this.stop()
    this.mode = mode
    if (mode === 'detail') {
      for (const [disk, state] of this.states) {
        // 見ていなかった間に、同じ型番の別のディスクに替わっているかもしれない
        state.healthAt = 0
        // 温度と空きも古い。ただし、返事を待ったままのディスクは読み直せないので、そのまま出す
        state.detailed &&= this.waiting.has(diskName(disk))
      }
      this.published = '' // 新しい窓には、前と同じ状態でも知らせる
    }
    // 窓を閉じる前に読んでいれば、次に読むのは1時間後でよい
    const rested = mode === 'health' && this.polled
    let turn = rested ? 1 : 0
    const read = (): void => {
      this.timer = setTimeout(read, INTERVALS[mode])
      void this.poll(mode === 'health' && turn++ % HEALTH_TURNS !== 0)
    }
    const wait = rested ? INTERVALS.health : firstWait
    if (wait) this.timer = setTimeout(read, wait)
    else read()
  }

  stop(): void {
    if (this.timer) clearTimeout(this.timer)
    this.timer = this.mode = null
  }

  /** 受け取る側の準備ができたときに、今の状態をもう一度知らせる。 */
  announce(): void {
    if (!this.published) return // まだ読んでいる途中なら、そろってから知らせる
    this.published = ''
    this.publish()
  }

  /** 今つながっている、このPCのドライブ名。ディスクには触れない。 */
  localDrives(): string[] {
    return (this.io ??= this.openIo()).list().drives
  }

  /** 返事の来ない読み取りが残っているか。残っていると、アプリがふつうには終われない。 */
  get stuck(): boolean {
    return this.waiting.size > 0
  }

  /** asleepOnlyなら、前に休止していたディスクだけを確かめる。 */
  private async poll(asleepOnly: boolean): Promise<void> {
    const wasAsleep = (disk: number): boolean => this.states.get(disk)?.status.asleep ?? false
    if (asleepOnly && ![...this.states.keys()].some(wasAsleep)) return
    this.polled = true
    // 変わりがなくても知らせる。通知を出せなかったときに、もう一度試せるようにするため
    if (this.mode === 'health' && !asleepOnly) this.published = ''
    try {
      const io = (this.io ??= this.openIo())
      const { disks, drives } = io.list()
      const targets = asleepOnly ? disks.filter(wasAsleep) : disks
      const located = this.locate(io, drives)
      await within(FIRST_WAIT, located)
      for (const disk of this.states.keys()) if (!disks.includes(disk)) this.states.delete(disk)
      let gathering = !this.published // 最初だけは、1台ずつ増えて見えないようにそろえる
      const updates = Promise.all(
        targets.map(async (disk) => {
          await this.update(io, disk)
          if (!gathering) this.publish()
        })
      )
      await within(FIRST_WAIT, updates)
      gathering = false
      if (this.states.size) this.publish()
      await Promise.all([updates, located])
      if (this.states.size || !disks.length) this.publish()
    } catch (error) {
      console.error('ディスクの情報を読めない:', error)
      this.publish()
    }
  }

  /** ドライブがどのディスクにあるかを調べる。答えないドライブは、前に調べた結果を使う。 */
  private async locate(io: DiskReader, drives: readonly string[]): Promise<void> {
    for (const drive of this.places.keys()) if (!drives.includes(drive)) this.places.delete(drive)
    this.locating++
    await Promise.all(
      drives.map(async (drive) => {
        const disk = await this.limited(drive, () => io.diskOf(drive))
        if (typeof disk !== 'symbol') this.places.set(drive, disk)
      })
    )
    this.locating--
  }

  private drivesOn(disk: number): string[] {
    return [...this.places].filter(([, on]) => on === disk).map(([drive]) => drive).sort()
  }

  private async update(io: DiskReader, disk: number): Promise<void> {
    const name = diskName(disk)
    const detailed = this.mode === 'detail'
    const before = this.states.get(disk)
    const next = await this.limited(name, () => io.read(disk, this.drivesOn(disk), before, detailed))
    if (next === STILL_WAITING) return // 前に尋ねた側が、返事か時間切れを受け取る
    // 健康状態だけを読んでいる間に窓が開いた。温度と空きも読み直す
    if (next !== NO_REPLY && !detailed && this.mode === 'detail') return this.update(io, disk)
    // 読んでいる間に抜かれていたら、出し直さない
    if (!io.list().disks.includes(disk)) this.states.delete(disk)
    else this.states.set(disk, next === NO_REPLY ? unresponsive(before) : next)
  }

  /**
   * 返事の遅いディスクを待ち続けない。前の返事がまだなら、重ねて尋ねない。
   * 尋ねること自体に失敗したら、読めないものとして扱う。
   */
  private async limited<T>(
    name: string,
    read: () => Promise<T>
  ): Promise<T | typeof NO_REPLY | typeof STILL_WAITING> {
    if (this.waiting.has(name)) return STILL_WAITING
    this.waiting.add(name)
    const reading = read()
      .catch((error: unknown): typeof NO_REPLY => {
        console.error(`${name}を読めない:`, error)
        return NO_REPLY
      })
      .finally(() => this.waiting.delete(name))
    return within<T | typeof NO_REPLY>(TIMEOUT, reading)
  }


  private publish(): void {
    if (!this.mode) return // 読んでいる間に止められた
    const firstDrive = ({ drives }: WatchedDisk): string => {
      if (drives.includes(this.systemDrive)) return ''
      return drives[0] ?? '~' // ドライブのないディスクは最後
    }
    const all = [...this.states]
      .filter(([, state]) => !state.empty)
      .sort(([a], [b]) => a - b)
      .map(([number, { status }]) => ({ ...status, number, drives: this.drivesOn(number) }))
      .sort((a, b) => Number(firstDrive(a) > firstDrive(b)) - Number(firstDrive(a) < firstDrive(b)))
    const ready = all.filter(({ number }) => this.states.get(number)!.detailed)
    const shown = this.mode === 'detail' && (ready.length || !all.length) ? ready : null
    const update: DiskUpdate = { all, shown, located: this.locating === 0 }
    const snapshot = JSON.stringify(update)
    if (snapshot === this.published) return
    this.published = snapshot
    this.onChange(update)
  }
}

/** 時間内に終わらなければ、待つのをやめてNO_REPLYを返す。 */
async function within<T>(milliseconds: number, task: Promise<T>): Promise<T | typeof NO_REPLY> {
  let timer: NodeJS.Timeout | undefined
  const late = new Promise<typeof NO_REPLY>((resolve) => {
    timer = setTimeout(() => resolve(NO_REPLY), milliseconds)
  })
  try {
    return await Promise.race([task, late])
  } finally {
    clearTimeout(timer)
  }
}

async function diskOf(io: DiskIo, drive: string): Promise<number | null> {
  const device = await io.open(drive)
  if (!device) return null
  try {
    return parseDiskNumber(await device.control(DEVICE_NUMBER, null, 12))
  } finally {
    device.close()
  }
}

async function readDisk(
  io: DiskIo,
  name: string,
  drives: readonly string[],
  before: DiskState | undefined,
  /** 温度と空きも読むか。 */
  detailed: boolean
): Promise<DiskState> {
  const device = await io.open(name)
  if (!device) return unresponsive(before)
  const property = (id: number, size: number): Promise<Buffer | null> =>
    device.control(QUERY_PROPERTY, propertyQuery(id), size)
  try {
    // ここまでの問いにはWindowsが覚えている値で答えるので、休止しているディスクも起きない
    const identity = parseIdentity(await property(PROPERTY.identity, 1024))
    // 同じ番号に別のディスクがつながったら、前の値は使わない
    const same = before && !before.empty && (!identity || before.status.model === identity.model)
    let known = same ? before : undefined
    const model = identity ? identity.model : (known?.status.model ?? null)
    const kind = identity?.nvme
      ? 'SSD'
      : (parseKind(await property(PROPERTY.kind, 12)) ?? known?.status.kind ?? null)
    const base = { ...BLANK, model, kind, usb: identity?.usb ?? known?.status.usb ?? false }

    if (!(await device.isAwake())) {
      const { health, problem, life, volumes } = known?.status ?? BLANK
      const kept = volumes.filter((v) => drives.includes(v.drive))
      const status = { ...base, asleep: true, health, problem, life, volumes: kept }
      const { healthAt = 0, layout = NO_LAYOUT } = known ?? {}
      // カードが入っているかは、起きるまで確かめられない
      const empty = !known && (identity?.removable ?? false)
      return { status, healthAt, layout, empty, detailed }
    }
    if (identity?.removable && !(await device.control(DISK_GEOMETRY, null, 256))) {
      return { status: base, healthAt: 0, layout: NO_LAYOUT, empty: true, detailed }
    }

    // 返事をしないディスクが、裏で待つ枠をいくつも取らないように、1つずつ尋ねる
    const volumes: DiskVolume[] = detailed ? [] : (known?.status.volumes ?? [])
    for (const drive of detailed ? drives : []) {
      const space = await io.space(drive)
      if (space && space.total > 0) volumes.push({ drive, ...space })
    }
    // 同じドライブ名で容量が違えば、同じ型番の別のディスクに替わったのかもしれない。
    // 読めなくなっただけのドライブは、壊れかけているしるしなので、替わったとは見なさない
    if (volumes.some((v) => (known?.layout.get(v.drive) ?? v.total) !== v.total)) known = undefined
    const layout = new Map([...(known?.layout ?? []), ...volumes.map((v) => [v.drive, v.total] as const)])
    const heat = detailed ? parseTemperature(await property(PROPERTY.temperature, 512)) : null
    // 読めていたものが読めなくなったら、壊れたのかもしれないので、すぐに確かめる
    const failing = !identity || (heat === null && known !== undefined && known.status.temperature !== null)
    const { health, problem, life, healthAt } = await renewHealth(known, !detailed || failing, () =>
      readHealth(device, kind)
    )
    const status: DiskStatus = {
      ...base,
      kind: life === null ? kind : 'SSD', // 寿命を読めるのはNVMeのSSDだけ
      health,
      problem,
      life,
      temperature: heat?.temperature ?? null,
      hot: heat?.hot ?? false,
      volumes
    }
    return { status, healthAt, layout, empty: false, detailed }
  } finally {
    device.close()
  }
}

/** 健康状態を読む時期になったか、hurryなら読み直す。そうでなければ、前の結果を使う。 */
export async function renewHealth(
  known: DiskState | undefined,
  hurry: boolean,
  read: () => Promise<HealthReading>
): Promise<Pick<DiskStatus, keyof HealthReading> & Pick<DiskState, 'healthAt'>> {
  const now = Date.now()
  const { health, problem, life } = known?.status ?? BLANK
  const before = { health, problem, life, healthAt: known?.healthAt ?? 0 }
  // PCの時計が戻されることもあるので、ずれの向きは問わない
  const old = !health || Math.abs(now - before.healthAt) >= HEALTH_INTERVAL
  if (!hurry && !old) return before
  const fresh = await read()
  // 壊れかけると、詳しい値を読めなくなることがある。前に出した注意や異常は消さず、次も尋ねる
  const lost = isWarned(known) && !canClear(fresh, problem)
  // たまたま読めなかっただけかもしれないので、前より分からなくなったら、次も尋ねる
  const vaguer = detail(fresh.health) < detail(health)
  return { ...(lost ? before : fresh), healthAt: lost || vaguer ? 0 : now }
}

async function readHealth(device: DiskDevice, kind: DiskStatus['kind']): Promise<HealthReading> {
  const nvme = async (): Promise<HealthReading | null> => {
    for (const id of [PROPERTY.deviceProtocol, PROPERTY.adapterProtocol]) {
      const reply = await device.control(QUERY_PROPERTY, nvmeQuery(id), NVME_REPLY_SIZE)
      const reading = parseNvmeHealth(reply)
      if (reading) return reading
    }
    return null
  }
  const prediction = async (): Promise<HealthReading | null> =>
    parsePrediction(await device.control(PREDICT_FAILURE, null, 516), kind)
  // RAIDの機能を通すとNVMeと名乗らないことがあるので、HDDのほかは、まずNVMeとして尋ねる
  const [first, second] = kind === 'HDD' ? [prediction, nvme] : [nvme, prediction]
  return (await first()) ?? (await second()) ?? UNKNOWN_HEALTH
}

const isWarned = (state: DiskState | undefined): boolean =>
  state?.status.health === 'bad' || state?.status.health === 'caution'

/** 前に出した注意や異常を、新しく読めた結果で取り消してよいか。 */
const canClear = ({ health }: HealthReading, problem: DiskProblem | null): boolean =>
  health !== 'unknown' && (health !== 'no-warning' || problem === 'predicted-failure')

/** どこまで分かっているか。 */
const detail = (health: DiskHealth | null): number =>
  health === null || health === 'unknown' ? 0 : health === 'no-warning' ? 1 : 2

/** 返事がないディスク。壊れかけているかもしれないので、前に出した注意や異常は消さない。 */
export function unresponsive(before: DiskState | undefined): DiskState {
  const { model, kind, usb, health, problem } = before?.status ?? BLANK
  const status: DiskStatus = {
    ...BLANK,
    model,
    kind,
    usb,
    ...(isWarned(before) ? { health, problem } : { health: 'unknown' })
  }
  const { layout = NO_LAYOUT, empty = false } = before ?? {}
  return { status, healthAt: 0, layout, empty, detailed: true } // 尋ねても、これ以上は分からない
}

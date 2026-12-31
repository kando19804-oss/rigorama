import { cpus } from 'node:os'
import { win32 } from 'node:path'
import { GAME_FOLDERS } from '../../shared/city-genre'
import type { MemoryUse } from '../../shared/pc'
import type { Creature, ProcessDetail, ProcessStatus, ProcessUpdate } from '../../shared/processes'
import { cleanText, uniqueTexts } from '../scan/text'
import { openHungFinder } from './hung'
import { readMemory } from './memory'
import { GpuCounter, ProcessCounters, readProcessAges, type CounterItem, type ProcessReading } from './pdh'
import { openPrograms, type Programs, type VersionInfo } from './programs'
import { readSignIn } from './sign-in'

const INTERVAL = 1000
/** 読み始められなかったときに、もう一度試すまでの時間(ミリ秒)。 */
const RETRY = 30_000
/** 画面に出すサービスの名前の数。 */
const SHOWN_SERVICES = 5
/** 1匹にまとめられるプロセスの数の上限。これより多い依頼は、画面からのものではない。 */
const MAX_IDS = 10_000

const BROWSERS = new Set([
  ...['chrome', 'chromium', 'msedge', 'firefox', 'brave', 'vivaldi', 'opera', 'arc', 'waterfox'],
  ...['floorp', 'librewolf', 'zen', 'thorium', 'iexplore']
])

/** Windowsがメモリを管理するためのもので、アプリではない。 */
const NOT_PROGRAMS: ReadonlySet<string> = new Set(['idle', 'memory compression', 'registry', 'secure system'])

/** ゲームと同じフォルダーに入る、ゲームではないもの。ゲームを配るソフトの本体と、チート対策。 */
const NOT_GAMES: ReadonlySet<string> = new Set([
  ...['steam', 'steamservice', 'steamwebhelper', 'epicgameslauncher', 'epicwebhelper'],
  ...['epiconlineservicesuserhelper', 'riotclientservices', 'riotclientux', 'riotclientuxrender'],
  ...['battle.net', 'battle.net helper', 'agent', 'galaxyclient', 'galaxyclient helper'],
  ...['galaxyclientservice', 'galaxycommunication', 'upc', 'uplay', 'uplaywebcore', 'ubisoftconnect'],
  ...['ubisoftextension', 'launcher', 'launcherpatcher', 'rockstarservice', 'socialclubhelper'],
  ...['origin', 'originwebhelperservice', 'eadesktop', 'ealauncher', 'eabackgroundservice'],
  ...['minecraftlauncher', 'easyanticheat', 'easyanticheat_eos', 'easyanticheat_launcher'],
  ...['beservice', 'beservice_x64', 'vgc', 'vgtray']
])
/** ゲームが落ちたときに、報告するためのもの。 */
const CRASH_REPORTER = /crash[ _-]?(report|handler|pad|sender)/i
/** Steamで買える、ゲームではないもの。 */
const APP_FOLDERS = new Set(['wallpaper_engine', 'steamvr', 'soundpad', 'obs studio', 'blender'])

/** 名前や場所の読み解き方。OSごとに違う。 */
export interface ProcessRules {
  /** アプリではないので、数えないもの。小文字で書く。 */
  readonly ignored: ReadonlySet<string>
  /** 名前と、実行ファイルの場所から決める種類。場所が分からず、決められなければnull。 */
  kindOf(name: string, path: string | null): Creature | null
  /** 実行ファイルの場所が、そのプロセスのものか。 */
  isProgram(path: string, process: { name: string; pid: number }): boolean
  /** このPCのディスクにあるか。drivesは、今つながっているドライブ名。 */
  isLocal(path: string, drives: ReadonlySet<string>): boolean
}

/** 「chrome:1234」のような形を、名前と番号に分ける。名前の中に「:」があってもよい。 */
export function parseInstance(instance: string, ignored = NOT_PROGRAMS): { name: string; pid: number } | null {
  const match = /^(.+):(\d+)$/s.exec(instance)
  if (!match) return null // 全体の合計(_Total)には、番号が付かない
  const [, name, pid] = match as unknown as [string, string, string]
  return ignored.has(name.toLowerCase()) ? null : { name, pid: Number(pid) }
}

/** 名前と、実行ファイルの場所から決める。場所が分からなければnullを返す。推測でゲームとはしない。 */
export function creatureOf(
  name: string,
  path: string | null,
  windows = process.env.SystemRoot ?? 'C:\\Windows'
): Creature | null {
  const key = name.toLowerCase()
  if (BROWSERS.has(key)) return 'small'
  if (!path) return null
  const lower = path.toLowerCase()
  if (lower.startsWith(`${windows.toLowerCase()}\\`)) return 'shrimp'
  return isGame(key, lower.split('\\').slice(0, -1)) ? 'big' : 'fish'
}

/** ゲームを入れる場所にある、ゲームらしいものか。名前もフォルダーも、小文字で渡す。 */
export const isGame = (name: string, folders: readonly string[]): boolean =>
  folders.some((folder) => GAME_FOLDERS.has(folder)) &&
  !folders.some((folder) => APP_FOLDERS.has(folder)) &&
  !NOT_GAMES.has(name) &&
  !CRASH_REPORTER.test(name)

/** カウンターの名前は、番号を含めてこの長さで切られる。 */
const MAX_INSTANCE = 64

/** 実行ファイルの名前が合うか。番号が使い回されて、別のプログラムを調べてしまっていないかを確かめる。 */
export function isProgram(path: string, { name, pid }: { name: string; pid: number }): boolean {
  // カウンターの名前では、( ) # / \ が別の文字に置き換わる。最後の「.exe」は、初めから付いていない
  const plain = (text: string): string => text.toLowerCase().replace(/[()[\]#/\\]/g, '_')
  const file = plain(win32.basename(path).replace(/\.exe$/i, ''))
  return `${name}:${pid}`.length >= MAX_INSTANCE ? file.startsWith(plain(name)) : file === plain(name)
}

export const WINDOWS_RULES: ProcessRules = {
  ignored: NOT_PROGRAMS,
  kindOf: (name, path) => creatureOf(name, path),
  isProgram,
  // 共有フォルダーやネットワークドライブのファイルは、読むだけで通信が起きる
  isLocal: (path, drives) => /^[A-Z]:\\/i.test(path) && drives.has(path.slice(0, 2).toUpperCase())
}

interface Known {
  id: number
  name: string
  pid: number
  kind: Creature
  /** 場所を読めず、種類を決められなかったか。 */
  blind: boolean
  /** 始まった時刻。clockの値で持つ。読めなかったらnull。まだ読んでいなければ、ない。 */
  startedAt?: number | null
}

/** 長さを数える時計(ミリ秒)。PCの時計が後から直されても、進み方が変わらない。スリープの間も進む。 */
const clock = (): number => performance.now()

/** 前に見たプロセスと突き合わせ、印と種類を付ける。 */
export class ProcessTracker {
  private known = new Map<string, Known>()
  private last = 0

  constructor(
    private readonly pathOf: (pid: number) => string | null,
    private readonly rules: ProcessRules = WINDOWS_RULES
  ) {}

  /** hungは、固まっているプロセスの番号。 */
  update({ memory, cpu }: ProcessReading, hung: ReadonlySet<number> = new Set()): ProcessStatus[] {
    const usage = new Map(cpu.map(({ name, value }) => [name, value]))
    const before = this.known
    this.known = new Map()
    let arrived = false
    const found: [Known, string, number][] = []
    for (const { name: instance, value } of memory) {
      const parsed = parseInstance(instance, this.rules.ignored)
      if (!parsed) continue
      // 番号は使い回されるので、名前も同じときだけ、同じプロセスとする
      let entry = before.get(instance)
      if (!entry) {
        const path = this.pathOf(parsed.pid)
        const kind = this.rules.kindOf(parsed.name, path && this.rules.isProgram(path, parsed) ? path : null)
        entry = { id: ++this.last, ...parsed, kind: kind ?? 'shrimp', blind: kind === null }
        arrived = true
      }
      this.known.set(instance, entry)
      found.push([entry, instance, value])
    }
    if (arrived) this.matchKinds()
    return found.map(([{ id, name, pid, kind }, instance, value]) => ({
      id,
      name: cleanText(name) ?? '名前のないプロセス',
      kind,
      memory: Math.max(0, value),
      cpu: usage.get(instance) ?? null,
      hung: hung.has(pid),
      age: null
    }))
  }

  /**
   * 動いている長さを足す。readは重いので、まだ知らないものがあるときだけ呼ぶ。
   * 始まった時刻に直して覚え、後は計算する。
   */
  addAges(processes: readonly ProcessStatus[], read: () => readonly CounterItem[] | null): ProcessStatus[] {
    const now = clock()
    const entries = [...this.known]
    if (entries.some(([, { startedAt }]) => startedAt === undefined)) {
      const ages = new Map(read()?.map(({ name, value }) => [name, value]))
      for (const [instance, entry] of entries) {
        if (entry.startedAt !== undefined) continue
        const age = ages.get(instance)
        entry.startedAt = age === undefined ? null : now - age * 1000
      }
    }
    const starts = new Map(entries.map(([, { id, startedAt }]) => [id, startedAt]))
    return processes.map((p) => {
      const startedAt = starts.get(p.id) ?? null
      return { ...p, age: startedAt === null ? null : Math.max(0, (now - startedAt) / 1000) }
    })
  }

  /** 次に要るときに、読み直す。 */
  forgetAges(): void {
    for (const entry of this.known.values()) delete entry.startedAt
  }

  find(id: unknown): Known | null {
    for (const entry of this.known.values()) if (entry.id === id) return entry
    return null
  }

  /**
   * 同じアプリの一部だけ場所を読めないことがある。1つのアプリが、魚とエビに分かれないように、読めたほうに合わせる。
   * 読めないものが先に動いていることもあるので、新しいものが見つかるたびに、残り全部を見直す。
   */
  private matchKinds(): void {
    const kinds = new Map<string, Creature>()
    const all = [...this.known.values()]
    // 読めたものが先に終わっていたら、前に合わせたものから引き継ぐ
    for (const { name, kind, blind } of all) if (blind && kind !== 'shrimp') kinds.set(name.toLowerCase(), kind)
    // 読めたものどうしで食い違ったら、見つけた順番によらないように、裏方でないほうに合わせる
    const sighted = all.filter((entry) => !entry.blind)
    for (const { name, kind } of sighted) if (kind === 'shrimp') kinds.set(name.toLowerCase(), kind)
    for (const { name, kind } of sighted) if (kind !== 'shrimp') kinds.set(name.toLowerCase(), kind)
    for (const entry of all) {
      if (entry.blind) entry.kind = kinds.get(entry.name.toLowerCase()) ?? entry.kind
    }
  }
}

/** 固まっているものを調べられないときの、代わり。 */
const findNothing = (): ReadonlySet<number> => new Set()

/** 値の読み取り口。テストでは差し替える。 */
export interface ProcessSources {
  readonly rules: ProcessRules
  counters(): Pick<ProcessCounters, 'read' | 'close'>
  programs(): Programs
  /** 固まっているプロセスの番号を調べる口。 */
  hung(): () => ReadonlySet<number>
  memory(): MemoryUse
  /** プロセスごとの、動いている長さ(秒)。 */
  ages(): CounterItem[] | null
  /** サインインした時刻(1970年からのミリ秒)。 */
  signIn(): number | null
  /** GPUの使用率を読む口。 */
  gpu(): Pick<GpuCounter, 'read' | 'close'>
  /** このアプリの、プロセスの番号。 */
  ownPids(): ReadonlySet<number>
  /** 今つながっている、このPCのドライブ名。例: C: */
  localDrives(): string[]
}

export const processSources = (
  localDrives: ProcessSources['localDrives'],
  ownPids: ProcessSources['ownPids']
): ProcessSources => ({
  rules: WINDOWS_RULES,
  counters: () => new ProcessCounters(),
  programs: openPrograms,
  hung: openHungFinder,
  memory: readMemory,
  ages: readProcessAges,
  signIn: readSignIn,
  gpu: () => new GpuCounter(),
  ownPids,
  localDrives
})

/** 水槽、森、星空のどれかを見ている間だけ、動いているプロセスを1秒ごとに読む。 */
export class ProcessMonitor {
  private counters: ReturnType<ProcessSources['counters']> | null = null
  private programs: Programs | null = null
  private findHung: (() => ReadonlySet<number>) | null = null
  private tracker: ProcessTracker | null = null
  private timer: NodeJS.Timeout | null = null
  private run = 0
  /** 動いている長さも読むか。 */
  private aged = false
  /** GPUの使用率も読むか。開いた口は、初めに読むときに作る。 */
  private watchesGpu = false
  private gpu: ReturnType<ProcessSources['gpu']> | null = null
  /** サインインした時刻。clockの値で持つ。 */
  private signedInAt: number | null = null
  /** 最後に読んだ値。休んでいる間は、古くなるので持たない。 */
  latest: ProcessUpdate | null = null
  /** 返事を待っている、バージョン情報の読み取り。同じファイルを重ねて尋ねない。 */
  private readonly reading = new Map<string, Promise<VersionInfo | null>>()

  constructor(
    private readonly onUpdate: (update: ProcessUpdate) => void,
    private readonly sources: ProcessSources
  ) {}

  /** 読んでいる途中か。休んでいる間も含む。 */
  get isOpen(): boolean {
    return this.counters !== null
  }

  /** 窓と壁紙で、同じ読み取りを分け合う。読んでいなければ始め、いちばん新しい値を返す。 */
  join(): ProcessUpdate {
    if (!this.latest?.processes) return this.start()
    this.resume()
    return this.latest
  }

  /** 森か星空を見ている間だけ、動いている長さと、サインインしてからの長さも足す。 */
  watchAges(on: boolean): void {
    if (on === this.aged) return
    this.aged = on
    const signIn = on ? this.attempt('サインインした時刻', () => this.sources.signIn()) : null
    this.signedInAt = signIn === null ? null : clock() - Math.max(0, Date.now() - signIn)
    if (!on) this.tracker?.forgetAges()
    // 今ある値にも足すか、消す
    const processes = this.latest?.processes?.map((p) => ({ ...p, age: null }))
    if (this.latest) this.latest = this.update(processes ? this.withAges(processes) : null)
  }

  /** 星空を見ている間だけ、GPUの使用率も足す。 */
  watchGpu(on: boolean): void {
    if (on === this.watchesGpu) return
    this.watchesGpu = on
    this.gpu?.close()
    this.gpu = null
    if (this.latest) this.latest = { ...this.latest, gpu: null }
  }

  /** 前のものが残っていたら、止めてから始める。 */
  start(): ProcessUpdate {
    this.stop()
    this.run++
    return this.open()
  }

  private open(): ProcessUpdate {
    if (this.findHung === findNothing) this.findHung = null // 前に失敗していても、開くたびに試す
    try {
      const programs = (this.programs ??= this.sources.programs())
      this.tracker = new ProcessTracker((pid) => programs.pathOf(pid), this.sources.rules)
      this.counters = this.sources.counters()
    } catch (error) {
      console.warn('プロセスを読めない:', error instanceof Error ? error.message : error)
      this.stop()
      // 壁紙では、本人が開き直すことがない
      this.timer = setTimeout(() => {
        this.timer = null
        this.onUpdate(this.open())
      }, RETRY)
      return this.update(null)
    }
    this.resume()
    return this.read()
  }

  stop(): void {
    this.pause()
    this.counters?.close()
    this.counters = this.tracker = null
  }

  /** 窓が見えない間は、読むのを休む。 */
  pause(): void {
    if (this.timer) clearInterval(this.timer)
    this.timer = this.latest = null
  }

  /** 読み始めていなければ、何もしない。 */
  resume(): void {
    if (this.counters) this.timer ??= setInterval(() => this.onUpdate(this.read()), INTERVAL)
  }

  /** 選んだものの分だけを調べる。画面から受け取るのは、前に渡した印だけ。知らない印は断る。 */
  async describe(ids: unknown): Promise<ProcessDetail> {
    const { programs, tracker } = this
    if (!Array.isArray(ids) || !ids.length || ids.length > MAX_IDS) throw new Error('印の並びが必要')
    // 1匹にまとめた中の一部が、選ぶ直前に終わっていることがある
    const chosen = [...new Set(ids)].flatMap((id) => tracker?.find(id) ?? [])
    if (!programs || !chosen.length) throw new Error('選んだプロセスがない')

    const services = programs.services()
    const { rules } = this.sources
    const drives = new Set(this.sources.localDrives())
    const paths = new Map<string, string>()
    for (const program of chosen) {
      const { pid } = program
      // サービスの一覧に書かれた場所は、場所を読めないときだけ使う
      const candidates = [
        () => programs.pathOf(pid),
        ...(services.get(pid) ?? []).map((service) => () => programs.servicePath(service.name))
      ]
      for (const candidate of candidates) {
        const path = candidate()
        if (!path || !rules.isProgram(path, program)) continue
        if (rules.isLocal(path, drives)) paths.set(path.toLowerCase(), path)
        break
      }
    }
    const labels = uniqueTexts(
      chosen.flatMap(({ pid }) => (services.get(pid) ?? []).map(({ name, label }) => cleanText(label || name)))
    )
    return {
      ...agreed(await Promise.all([...paths].map(([key, path]) => this.versionOf(programs, key, path)))),
      services: labels.slice(0, SHOWN_SERVICES),
      moreServices: Math.max(0, labels.length - SHOWN_SERVICES)
    }
  }

  private versionOf(programs: Programs, key: string, path: string): Promise<VersionInfo | null> {
    let reading = this.reading.get(key)
    if (!reading) {
      reading = readVersion(programs, path).finally(() => this.reading.delete(key))
      this.reading.set(key, reading)
    }
    return reading
  }

  private read(): ProcessUpdate {
    try {
      const reading = this.counters?.read()
      const processes = reading && this.tracker ? this.tracker.update(reading, this.hung()) : null
      this.latest = this.update(processes && this.withAges(processes), this.readGpu())
    } catch (error) {
      console.warn('プロセスを読めない:', error instanceof Error ? error.message : error)
      this.latest = this.update(null)
    }
    return this.latest
  }

  private withAges(processes: ProcessStatus[]): ProcessStatus[] {
    if (!this.aged || !this.tracker) return processes
    return this.tracker.addAges(processes, () => this.attempt('動いている長さ', () => this.sources.ages()))
  }

  private readGpu(): number | null {
    if (!this.watchesGpu) return null
    try {
      if (this.gpu) return this.gpu.read(this.sources.ownPids())
      this.gpu = this.sources.gpu() // 前回との差で決まるので、値は次から分かる
    } catch (error) {
      console.warn('GPUの使用率を読めない:', error instanceof Error ? error.message : error)
      this.watchGpu(false) // 毎秒くり返し失敗しないように、見始めるまで休む
    }
    return null
  }

  /** 森や星空の見た目が変わるだけなので、読めなくても、ほかの値は出す。 */
  private attempt<T>(name: string, read: () => T | null): T | null {
    try {
      return read()
    } catch (error) {
      console.warn(`${name}を読めない:`, error instanceof Error ? error.message : error)
      return null
    }
  }

  /** 調べられなくても、ほかの値は出す。 */
  private hung(): ReadonlySet<number> {
    try {
      return (this.findHung ??= this.sources.hung())()
    } catch (error) {
      console.warn('固まっているものを調べられない:', error instanceof Error ? error.message : error)
      this.findHung = findNothing // 毎秒くり返し失敗しないようにする
      return findNothing()
    }
  }

  private update(processes: ProcessStatus[] | null, gpu: number | null = null): ProcessUpdate {
    const { run, signedInAt } = this
    const signedIn = signedInAt === null ? null : (clock() - signedInAt) / 1000
    return { run, cores: Math.max(1, cpus().length), memory: this.sources.memory(), signedIn, gpu, processes }
  }
}

/** 読めなければ、名前だけを出せばよいので、失敗を広げない。 */
async function readVersion(programs: Programs, path: string): Promise<VersionInfo | null> {
  try {
    const info = await programs.versionOf(path)
    return info && { description: cleanText(info.description), company: cleanText(info.company) }
  } catch {
    return null
  }
}

/** 名前が同じでも、別のプログラムのことがある。読めたものがすべて同じときだけ出す。 */
export function agreed(infos: readonly (VersionInfo | null)[]): VersionInfo {
  const known = infos.filter((info) => info !== null)
  const [first] = known
  const same = known.every((i) => i.description === first?.description && i.company === first?.company)
  return first && same ? first : { description: null, company: null }
}

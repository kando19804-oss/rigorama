import { cpus } from 'node:os'
import { win32 } from 'node:path'
import { GAME_FOLDERS } from '../../shared/city-genre'
import type { Creature, ProcessDetail, ProcessStatus, ProcessUpdate } from '../../shared/processes'
import { cleanText, uniqueTexts } from '../scan/text'
import { ProcessCounters, type ProcessReading } from './pdh'
import { openPrograms, type Programs, type VersionInfo } from './programs'

const INTERVAL = 1000
/** 画面に出すサービスの名前の数。 */
const SHOWN_SERVICES = 5
/** 1匹にまとめられるプロセスの数の上限。これより多い依頼は、画面からのものではない。 */
const MAX_IDS = 10_000

const BROWSERS = new Set([
  ...['chrome', 'chromium', 'msedge', 'firefox', 'brave', 'vivaldi', 'opera', 'arc', 'waterfox'],
  ...['floorp', 'librewolf', 'zen', 'thorium', 'iexplore']
])

/** Windowsがメモリを管理するためのもので、アプリではない。 */
const NOT_PROGRAMS = new Set(['idle', 'memory compression', 'registry', 'secure system'])

/** ゲームと同じフォルダーに入る、ゲームではないもの。ゲームを配るソフトの本体と、チート対策。 */
const NOT_GAMES = new Set([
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

/** 「chrome:1234」のような形を、名前と番号に分ける。名前の中に「:」があってもよい。 */
export function parseInstance(instance: string): { name: string; pid: number } | null {
  const match = /^(.+):(\d+)$/s.exec(instance)
  if (!match) return null // 全体の合計(_Total)には、番号が付かない
  const [, name, pid] = match as unknown as [string, string, string]
  return NOT_PROGRAMS.has(name.toLowerCase()) ? null : { name, pid: Number(pid) }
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
  const folders = lower.split('\\').slice(0, -1)
  const isGame =
    folders.some((folder) => GAME_FOLDERS.has(folder)) &&
    !folders.some((folder) => APP_FOLDERS.has(folder)) &&
    !NOT_GAMES.has(key) &&
    !CRASH_REPORTER.test(key)
  return isGame ? 'big' : 'fish'
}

/** 実行ファイルの名前が合うか。番号が使い回されて、別のプログラムを調べてしまっていないかを確かめる。 */
export function isProgram(path: string, name: string): boolean {
  // カウンターの名前では、( ) # / \ が別の文字に置き換わる
  const plain = (text: string): string =>
    text.toLowerCase().replace(/\.exe$/, '').replace(/[()[\]#/\\]/g, '_')
  return plain(win32.basename(path)) === plain(name)
}

interface Known {
  id: number
  name: string
  pid: number
  kind: Creature
}

/** 前に見たプロセスと突き合わせ、印と種類を付ける。 */
export class ProcessTracker {
  private known = new Map<string, Known>()
  private last = 0

  constructor(private readonly pathOf: (pid: number) => string | null) {}

  update({ memory, cpu }: ProcessReading): ProcessStatus[] {
    const usage = new Map(cpu.map(({ name, value }) => [name, value]))
    const before = this.known
    this.known = new Map()
    const blind: Known[] = []
    const result: ProcessStatus[] = []
    for (const { name: instance, value } of memory) {
      const parsed = parseInstance(instance)
      if (!parsed) continue
      // 番号は使い回されるので、名前も同じときだけ、同じプロセスとする
      let entry = before.get(instance)
      if (!entry) {
        const path = this.pathOf(parsed.pid)
        const kind = creatureOf(parsed.name, path && isProgram(path, parsed.name) ? path : null)
        entry = { id: ++this.last, ...parsed, kind: kind ?? 'shrimp' }
        if (!kind) blind.push(entry)
      }
      this.known.set(instance, entry)
      result.push({
        id: entry.id,
        name: cleanText(entry.name) ?? '名前のないプロセス',
        kind: entry.kind,
        memory: Math.max(0, value),
        cpu: usage.get(instance) ?? null
      })
    }
    return blind.length ? this.matchKinds(blind, result) : result
  }

  find(id: unknown): Known | null {
    for (const entry of this.known.values()) if (entry.id === id) return entry
    return null
  }

  /** 同じアプリの一部だけ場所を読めないことがある。1つのアプリが、魚とエビに分かれないようにする。 */
  private matchKinds(blind: readonly Known[], result: ProcessStatus[]): ProcessStatus[] {
    const kinds = new Map<string, Creature>()
    for (const { name, kind } of this.known.values()) {
      if (kind !== 'shrimp') kinds.set(name.toLowerCase(), kind)
    }
    const changed = new Map<number, Creature>()
    for (const entry of blind) {
      const kind = kinds.get(entry.name.toLowerCase())
      if (kind) changed.set(entry.id, (entry.kind = kind))
    }
    return result.map((status) => ({ ...status, kind: changed.get(status.id) ?? status.kind }))
  }
}

/** 値の読み取り口。テストでは差し替える。 */
export interface ProcessSources {
  counters(): Pick<ProcessCounters, 'read' | 'close'>
  programs(): Programs
  /** 今つながっている、このPCのドライブ名。例: C: */
  localDrives(): string[]
}

export const processSources = (localDrives: () => string[]): ProcessSources => ({
  counters: () => new ProcessCounters(),
  programs: openPrograms,
  localDrives
})

/** 水槽を開いている間だけ、動いているプロセスを1秒ごとに読む。 */
export class ProcessMonitor {
  private counters: ReturnType<ProcessSources['counters']> | null = null
  private programs: Programs | null = null
  private tracker: ProcessTracker | null = null
  private timer: NodeJS.Timeout | null = null
  private run = 0

  constructor(
    private readonly onUpdate: (update: ProcessUpdate) => void,
    private readonly sources: ProcessSources
  ) {}

  /** 前のものが残っていたら、止めてから始める。 */
  start(): ProcessUpdate {
    this.stop()
    this.run++
    try {
      const programs = (this.programs ??= this.sources.programs())
      this.tracker = new ProcessTracker((pid) => programs.pathOf(pid))
      this.counters = this.sources.counters()
    } catch (error) {
      console.warn('プロセスを読めない:', error instanceof Error ? error.message : error)
      this.stop()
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
    this.timer = null
  }

  /** 水槽を開いていなければ、何もしない。 */
  resume(): void {
    if (this.counters) this.timer ??= setInterval(() => this.onUpdate(this.read()), INTERVAL)
  }

  /** 選んだ魚の分だけを調べる。画面から受け取るのは、前に渡した印だけ。知らない印は断る。 */
  async describe(ids: unknown): Promise<ProcessDetail> {
    const { programs, tracker } = this
    if (!Array.isArray(ids) || !ids.length || ids.length > MAX_IDS) throw new Error('印の並びが必要')
    // 1匹にまとめた中の一部が、選ぶ直前に終わっていることがある
    const chosen = ids.flatMap((id) => tracker?.find(id) ?? [])
    if (!programs || !chosen.length) throw new Error('選んだプロセスがない')

    const services = programs.services()
    const drives = new Set(this.sources.localDrives())
    // 共有フォルダーやネットワークドライブのファイルは、読むだけで通信が起きる
    const isLocal = (path: string): boolean =>
      /^[A-Z]:\\/i.test(path) && drives.has(path.slice(0, 2).toUpperCase())
    const paths = new Map<string, string>()
    for (const { name, pid } of chosen) {
      // サービスの一覧に書かれた場所は、場所を読めないときだけ使う
      const candidates = [
        () => programs.pathOf(pid),
        ...(services.get(pid) ?? []).map((service) => () => programs.servicePath(service.name))
      ]
      for (const candidate of candidates) {
        const path = candidate()
        if (!path || !isProgram(path, name)) continue
        if (isLocal(path)) paths.set(path.toLowerCase(), path)
        break
      }
    }
    const labels = uniqueTexts(
      chosen.flatMap(({ pid }) => (services.get(pid) ?? []).map(({ name, label }) => cleanText(label || name)))
    )
    return {
      ...agreed(await Promise.all([...paths.values()].map((path) => readVersion(programs, path)))),
      services: labels.slice(0, SHOWN_SERVICES),
      moreServices: Math.max(0, labels.length - SHOWN_SERVICES)
    }
  }

  private read(): ProcessUpdate {
    try {
      const reading = this.counters?.read()
      return this.update(reading && this.tracker ? this.tracker.update(reading) : null)
    } catch (error) {
      console.warn('プロセスを読めない:', error instanceof Error ? error.message : error)
      return this.update(null)
    }
  }

  private update(processes: ProcessStatus[] | null): ProcessUpdate {
    return { run: this.run, cores: Math.max(1, cpus().length), processes }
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

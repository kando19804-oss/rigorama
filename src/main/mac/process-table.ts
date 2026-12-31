import koffi from 'koffi'
import type { CounterItem, ProcessReading } from '../pc/pdh'
import { bundleOf, isBundle, nameOf } from './apps'
import { readCommand, readCommandNow } from './command'

const PS = '/bin/ps'
/** 番号、メモリ(KB)、使ったCPUの時間、動いている長さ、短い名前。引数は読まない。 */
const COLUMNS = ['-Axo', 'pid=,rss=,time=,etime=,ucomm=']
const TIMEOUT = 5000
/** 次に尋ねられる少し前に読んでおく(ミリ秒)。1秒ごとに尋ねられる。 */
const AHEAD = 850
/** これより古い値は出さず、その場で読み直す(ミリ秒)。 */
const MAX_AGE = 3000
const MAX_PATH = 4096

export interface Row {
  pid: number
  /** バイト数。 */
  memory: number
  /** これまでに使ったCPUの時間と、動いている長さ(秒)。 */
  used: number
  age: number
  name: string
}

/** 「1-02:03:04」や「3:21.45」のような長さを、秒にする。 */
export function parseLength(text: string): number {
  const [days, clock] = text.includes('-') ? (text.split('-') as [string, string]) : ['0', text]
  return Number(days) * 86400 + clock.split(':').reduce((sum, part) => sum * 60 + Number(part), 0)
}

export const parseRows = (output: string): Row[] =>
  output.split('\n').flatMap((line) => {
    const match = /^\s*(\d+)\s+(\d+)\s+([\d:.-]+)\s+([\d:-]+)\s+(.*\S)/.exec(line)
    if (!match) return []
    const [, pid, kilobytes, used, age, name] = match as unknown as [string, string, string, string, string, string]
    return [{ pid: Number(pid), memory: Number(kilobytes) * 1024, used: parseLength(used), age: parseLength(age), name }]
  })

/** いくつかのプロセスを、1つのアプリにまとめたもの。 */
interface Group {
  /** アプリ(.app)か、実行ファイルの場所。分からなければnull。 */
  path: string | null
  name: string
  chief: Row
  members: Row[]
}

/**
 * アプリの中から動いているものを、いちばん外側のアプリごとに1つにまとめる。
 * chiefsは、これまでに代表にしたプロセス。動いている間は代表を替えず、同じ1つに見えるようにする。
 */
export function groupRows(
  rows: readonly Row[],
  pathOf: (pid: number) => string | null,
  chiefs: ReadonlyMap<string, number>
): Group[] {
  const apps = new Map<string, Group>()
  const groups: Group[] = []
  for (const row of rows) {
    const program = pathOf(row.pid)
    const path = program && bundleOf(program)
    if (!path || !isBundle(path)) {
      groups.push({ path, name: path ? nameOf(path) : row.name, chief: row, members: [row] })
      continue
    }
    const group = apps.get(path)
    if (!group) {
      const made = { path, name: nameOf(path), chief: row, members: [row] }
      apps.set(path, made)
      groups.push(made)
      continue
    }
    group.members.push(row)
    const isChief = row.pid === chiefs.get(path)
    const isOlder = row.age > group.chief.age || (row.age === group.chief.age && row.pid < group.chief.pid)
    if (isChief || (isOlder && group.chief.pid !== chiefs.get(path))) group.chief = row
  }
  return groups
}

let findPath: ((pid: number, path: Buffer, size: number) => number) | null = null
/** 実行ファイルの場所。もう終わっているか、読めなければnull。 */
function readPath(pid: number): string | null {
  findPath ??= koffi.load('/usr/lib/libSystem.B.dylib').func('int proc_pidpath(int pid, _Out_ void *path, uint32 size)')
  const path = Buffer.alloc(MAX_PATH)
  const length = findPath(pid, path, path.length)
  return length > 0 ? path.toString('utf8', 0, length) : null
}

/** 値の読み取り口。テストでは差し替える。 */
export interface TableSources {
  now(): number
  ps(): Promise<string>
  /** 終わるまで待つ。読み始めだけに使う。 */
  psNow(): string
  pathOf(pid: number): string | null
}

const sources: TableSources = {
  now: () => performance.now(),
  ps: () => readCommand(PS, COLUMNS, TIMEOUT),
  psNow: () => readCommandNow(PS, COLUMNS, TIMEOUT),
  pathOf: readPath
}

interface Seen {
  row: Row
  path: string | null
}

/** 動いているプロセスの表。1秒ごとの読み取りで本体を止めないように、次の分を裏で読んでおく。 */
export class ProcessTable {
  private seen = new Map<number, Seen>()
  private chiefs = new Map<string, number>()
  private groups: Group[] = []
  private reading: ProcessReading = { memory: [], cpu: [] }
  private at = -Infinity
  private timer: NodeJS.Timeout | null = null
  private run = 0

  constructor(private readonly from: TableSources = sources) {}

  read(): ProcessReading {
    if (this.from.now() - this.at > MAX_AGE) this.take(this.from.psNow())
    const run = this.run
    this.timer ??= setTimeout(() => {
      this.from
        .ps()
        .then((output) => {
          if (run === this.run) this.take(output)
        })
        .catch((error: unknown) => console.warn('プロセスの一覧を読めない:', error))
        .finally(() => {
          if (run === this.run) this.timer = null
        })
    }, AHEAD)
    return this.reading
  }

  close(): void {
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    this.run++
    this.at = -Infinity
  }

  /** 動いている長さ(秒)。 */
  ages(): CounterItem[] {
    const passed = (this.from.now() - this.at) / 1000
    return this.groups.map((group) => ({ name: instanceOf(group), value: group.chief.age + passed }))
  }

  /** アプリ(.app)か、実行ファイルの場所。 */
  pathOf(pid: number): string | null {
    return this.groups.find(({ chief }) => chief.pid === pid)?.path ?? null
  }

  private take(output: string): void {
    const now = this.from.now()
    const elapsed = (now - this.at) / 1000
    const rows = parseRows(output)
    const before = this.seen
    this.seen = new Map(
      rows.map((row) => {
        const old = before.get(row.pid)
        // 番号は使い回されるので、名前が変わらず、続けて動いているときだけ、前に調べた場所を使う
        const isSame = old?.row.name === row.name && row.age >= old.row.age
        return [row.pid, { row, path: isSame ? old.path : this.from.pathOf(row.pid) }]
      })
    )
    /** 前に読んでから使ったCPUの時間(秒)。分からなければnull。 */
    const spent = (row: Row): number | null => {
      const old = before.get(row.pid)?.row
      if (old && old.name === row.name && row.used >= old.used) return row.used - old.used
      return row.age <= elapsed + 1 ? row.used : null
    }
    this.groups = groupRows(rows, (pid) => this.seen.get(pid)?.path ?? null, this.chiefs)
    this.chiefs = new Map(this.groups.flatMap(({ path, chief }) => (path && isBundle(path) ? [[path, chief.pid]] : [])))
    const memory = this.groups.map((group) => ({
      name: instanceOf(group),
      value: group.members.reduce((sum, row) => sum + row.memory, 0)
    }))
    const cpu = this.groups.flatMap((group) => {
      const times = group.members.map(spent).filter((time) => time !== null)
      if (!before.size || !times.length) return [] // 1回目は、比べるものがない
      return [{ name: instanceOf(group), value: (times.reduce((sum, time) => sum + time, 0) / elapsed) * 100 }]
    })
    this.reading = { memory, cpu }
    this.at = now
  }
}

const instanceOf = ({ name, chief }: Group): string => `${name}:${chief.pid}`

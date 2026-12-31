import type { MemoryUse } from '../../../shared/pc'
import { NO_DETAIL, type Creature, type ProcessDetail, type ProcessStatus, type ProcessUpdate } from '../../../shared/processes'
import { onMac } from '../os'
import { between, type Random } from './dice'

export const TANK_SCENES = ['idle', 'game', 'tabs', 'runaway'] as const
export type TankScene = (typeof TANK_SCENES)[number]

/** 見本のPCの、論理コアの数。 */
const SAMPLE_CORES = onMac ? 10 : 20
/** 見本のPCのメモリと、待機中に使っている割合。pc/model.tsの見本とそろえる。 */
const SAMPLE_MEMORY = (onMac ? 24 : 64) * 1024 ** 3
const IDLE_USE = onMac ? 0.41 : 0.28
/** 見本のPCに、サインインしてからの長さ(秒)と、後から始めたアプリの長さ。森では若い木に、星空では短い軌跡になる。 */
const SIGNED_IN = 7 * 3600
const LATER: Readonly<Record<string, number>> = {
  ...{ mailroom: 18400, 'photo-sync': 15800, tunebox: 13700, modelroom: 9400, capturekit: 4700 },
  ...{ notecard: 330, clipstack: 180 }
}
/** 森では、後から始めたものの時間を早く進める。実際と同じだと、育ちきるまで10分かかる。 */
const HURRY = 24

interface SampleApp {
  name: string
  kind: Creature
  count: number
  /** 1つあたりのメモリ(MB)。 */
  memory: number
  description?: string
  company?: string
  services?: string[]
}

const app = (name: string, kind: Creature, count: number, memory: number, description?: string, company?: string): SampleApp => ({
  name,
  kind,
  count,
  memory,
  description,
  company
})

const SOFT = 'サンプルソフト'
const NET = 'サンプル通信'
const GAMES = 'サンプルゲームズ'
const DEVICES = 'サンプル周辺機器'
const MICROSOFT = 'Microsoft Corporation'

/** 架空のアプリ。種類と数の割合は、ふつうのPCに合わせてある。 */
const OWN_APPS: readonly SampleApp[] = [
  app('webfox', 'small', 17, 150, 'Webfox ブラウザー', 'サンプルブラウザー社'),
  app('codepad', 'fish', 13, 170, 'Codepad', SOFT),
  app('webpanel', 'fish', 12, 45, 'Web表示の部品', 'サンプルブラウザー社'),
  app('chatterbox', 'fish', 7, 160, 'Chatterbox', NET),
  app('gameshelf', 'fish', 7, 95, 'Gameshelf', GAMES),
  app('Rigorama', 'fish', 5, 120, 'Rigorama', '結進舎'),
  app('tunebox', 'fish', 4, 140, 'Tunebox 音楽プレーヤー', 'サンプル音楽'),
  app('padlight', 'fish', 4, 60, 'キーボードの光り方の設定', DEVICES),
  app('mailroom', 'fish', 3, 210, 'Mailroom', NET),
  app('photo-sync', 'fish', 2, 110, '写真の自動バックアップ', 'サンプルクラウド'),
  app('cloudbox', 'fish', 2, 130, 'Cloudbox', 'サンプルクラウド'),
  app('notecard', 'fish', 2, 85, 'Notecard', SOFT),
  app('capturekit', 'fish', 2, 190, '録画と配信', 'サンプル映像'),
  app('modelroom', 'fish', 1, 1300, '3Dの作図', 'サンプル工房'),
  app('wallpaint', 'fish', 1, 240, '動く壁紙', 'サンプル工房'),
  app('clipstack', 'fish', 1, 38, 'クリップボードの履歴')
]
const WINDOWS_APPS: readonly SampleApp[] = [
  ...OWN_APPS,
  ...trayTools(57),
  { ...app('svchost', 'shrimp', 94, 14, 'Windows サービスのホスト プロセス', MICROSOFT), services: ['Windows Update', 'Windows Audio', 'DHCP Client', 'DNS Client', 'Windows Event Log'] },
  app('RuntimeBroker', 'shrimp', 30, 9, 'Runtime Broker', MICROSOFT),
  app('conhost', 'shrimp', 14, 6, 'コンソール ウィンドウ ホスト', MICROSOFT),
  app('dllhost', 'shrimp', 7, 8, 'COM Surrogate', MICROSOFT),
  app('explorer', 'shrimp', 1, 210, 'エクスプローラー', MICROSOFT),
  app('dwm', 'shrimp', 1, 160, 'デスクトップ ウィンドウ マネージャー', MICROSOFT),
  app('SearchIndexer', 'shrimp', 1, 48, '検索インデクサー', MICROSOFT),
  { ...app('guardhost', 'shrimp', 1, 370, 'サンプルセキュリティ 本体', 'サンプルセキュリティ社'), services: ['サンプルセキュリティの保護サービス'] },
  ...backstage(96)
]
const APPLE = 'Apple Inc.'
/** macOSでは、アプリの中のものが1つにまとまり、小さな常駐ソフトは少ない。 */
const MAC_APPS: readonly SampleApp[] = [
  ...OWN_APPS.map((a) => ({ ...a, count: 1, memory: (a.count * a.memory) / 2 })),
  ...trayTools(12).map((a) => ({ ...a, count: 1 })),
  app('com.apple.WebKit.WebContent', 'shrimp', 9, 70),
  app('WindowServer', 'shrimp', 1, 140),
  app('Finder', 'shrimp', 1, 120, undefined, APPLE),
  app('Dock', 'shrimp', 1, 60, undefined, APPLE),
  app('Spotlight', 'shrimp', 1, 70, undefined, APPLE),
  app('mds_stores', 'shrimp', 1, 60),
  app('mdworker_shared', 'shrimp', 12, 8),
  app('cfprefsd', 'shrimp', 3, 6),
  app('distnoted', 'shrimp', 4, 5),
  app('launchd', 'shrimp', 2, 18),
  app('coreaudiod', 'shrimp', 1, 22),
  ...backstage(96).map((a) => ({ ...a, name: `${a.name}d` }))
]
const APPS = onMac ? MAC_APPS : WINDOWS_APPS
const GAME = app('starharbor', 'big', 1, 900, 'スターハーバー', GAMES)
const GAME_REPORT = app('starharbor-report', 'fish', 1, 18, '不具合の報告', GAMES)
const ALL = new Map([...APPS, GAME, GAME_REPORT].map((a) => [a.name, a]))

/** 小さな常駐ソフト。 */
function trayTools(count: number): SampleApp[] {
  const heads = ['pad', 'mouse', 'audio', 'print', 'font', 'cam', 'disk', 'note', 'pdf', 'zip', 'key', 'color']
  const tails = ['-tray', '-helper', '-sync', '-update', '-agent']
  return Array.from({ length: count }, (_, i) => {
    const row = Math.floor(i / heads.length)
    const name = heads[i % heads.length]! + tails[((i % heads.length) * 2 + row) % tails.length]!
    const memory = 3 + (((i * 37) % 100) / 100) ** 3 * 70
    return app(name, 'fish', i % 7 === 3 ? 2 : 1, memory, i % 4 ? undefined : `${name} 常駐プログラム`, i % 3 ? undefined : DEVICES)
  })
}

/** 場所を読めない裏方。 */
function backstage(count: number): SampleApp[] {
  const heads = ['net', 'time', 'power', 'device', 'bio', 'sensor', 'store', 'link', 'map', 'host']
  const tails = ['svc', 'mon', 'broker', 'task', 'srv', 'guard', 'io', 'ctl', 'hub', 'reg']
  return Array.from({ length: count }, (_, i) =>
    app(heads[i % 10]! + tails[Math.floor(i / 10)]!, 'shrimp', i % 9 ? 1 : 2, 1 + ((i * 29) % 12))
  )
}

interface Running {
  status: ProcessStatus
  /** たまに使うCPU。 */
  habit: number
  /** 始まった時刻と、忙しくしている時間(秒)。見本を開く前に始まったものは、時刻が負になる。 */
  startedAt: number
  eager: number
}

/** 見本の水槽、森、星空。架空のプロセスの値を、実際と同じように1秒ごとに変える。 */
export class SampleProcesses {
  scene: TankScene = 'idle'
  private running: Running[] = []
  /** 場面のために足したもの。場面を替えると終わらせる。 */
  private extras: Running[] = []
  private queue: { at: number; app: SampleApp; memory: number; eager: number }[] = []
  private time = 0
  private last = 0
  private hasPlayed = false
  /** ブラウザーに足したメモリ。場面を替えると戻す。 */
  private grown = 0
  /** アプリのほかに、Windows本体などが使っているメモリ。 */
  private readonly rest: number

  /** hurriesなら、後から始めたものの、動いている長さを早く進める。 */
  constructor(
    private readonly random: Random = Math.random,
    private readonly hurries = false
  ) {
    for (const a of APPS) {
      for (let i = 0; i < a.count; i++) {
        const p = this.start(a, a.memory * between(random, 0.35, 1.65))
        p.startedAt = -(LATER[a.name] ?? SIGNED_IN)
        this.running.push(p)
      }
    }
    this.rest = SAMPLE_MEMORY * IDLE_USE - this.sum()
  }

  setScene(scene: TankScene): void {
    this.scene = scene
    this.running = this.running.filter((p) => !this.extras.includes(p))
    const browser = this.running.find((p) => p.status.name === 'webfox')
    if (browser) browser.status.memory -= this.grown
    this.grown = 0
    this.extras = []
    this.queue = []
    const later = (seconds: number, a: SampleApp, memory: number, eager: number): void =>
      void this.queue.push({ at: this.time + seconds, app: a, memory, eager })
    if (scene === 'game') {
      later(0.2, GAME, GAME.memory, 0)
      later(2.4, GAME_REPORT, GAME_REPORT.memory, 0)
    }
    if (scene === 'tabs') {
      const browser = ALL.get('webfox')!
      for (let i = 0; i < 42; i++) later(0.2 + i * 0.13, browser, between(this.random, 60, 420), between(this.random, 4, 11))
    }
  }

  /** 1秒進めたときの値。 */
  next(): ProcessUpdate {
    const processes = this.step()
    return { run: 0, cores: SAMPLE_CORES, memory: this.memory(), signedIn: SIGNED_IN + this.time, gpu: this.gpu(), processes }
  }

  /** 1分間の平均が上がるのを待たずに、オーロラを見られるように、ゲームを始めるまでは、読めないことにする。 */
  private gpu(): number | null {
    if (this.scene === 'game') this.hasPlayed = true
    if (!this.hasPlayed) return null
    return this.scene === 'game' ? between(this.random, 78, 96) : between(this.random, 2, 9)
  }

  private memory(): MemoryUse {
    return { used: Math.min(SAMPLE_MEMORY * 0.98, this.rest + this.sum()), total: SAMPLE_MEMORY }
  }

  private sum(): number {
    return this.running.reduce((sum, { status }) => sum + status.memory, 0)
  }

  private step(): ProcessStatus[] {
    this.time++
    while (this.queue[0] && this.queue[0].at <= this.time) {
      const { app: a, memory, eager } = this.queue.shift()!
      if (onMac && a.name === 'webfox') {
        this.grow(memory, eager)
        continue
      }
      const extra = this.start(a, memory)
      extra.eager = eager
      this.running.push(extra)
      this.extras.push(extra)
    }
    const runaway = this.running.find((p) => p.status.name === 'photo-sync')
    for (const p of this.running) {
      const { status } = p
      status.cpu = this.time === p.startedAt ? null : this.usage(p)
      status.age = (this.time - p.startedAt) * (p.startedAt < 0 || !this.hurries ? 1 : HURRY)
      if (status.name === GAME.name) status.memory = Math.min(9400, GAME.memory + (this.time - p.startedAt) * 820) * 2 ** 20
      if (this.scene === 'runaway' && p === runaway) status.cpu = between(this.random, 97, 103)
    }
    return this.running.map(({ status }) => ({ ...status }))
  }

  /** Macでは、ブラウザーの中のものが増えても、1匹のまま大きくなる。 */
  private grow(memory: number, eager: number): void {
    const browser = this.running.find((p) => p.status.name === 'webfox')
    if (!browser) return
    browser.status.memory += memory * 2 ** 20
    browser.eager = Math.max(browser.eager, this.time - browser.startedAt + eager)
    this.grown += memory * 2 ** 20
  }

  private usage(p: Running): number {
    const { random } = this
    const { name } = p.status
    if (name === GAME.name) return between(random, 560, 720)
    if (name === 'dwm' || name === 'WindowServer') return between(random, 5, 14)
    if (this.time - p.startedAt < p.eager) return between(random, 20, 75)
    return p.habit && random() < 0.75 ? p.habit * between(random, 0.4, 1.6) : 0
  }

  private start({ name, kind }: SampleApp, megabytes: number): Running {
    const { random } = this
    const isOwn = name === 'Rigorama' && !this.running.some((p) => p.status.name === name)
    const habit = isOwn ? 24 : random() < 0.045 ? between(random, 1, 11) : 0
    const status = { id: ++this.last, name, kind, memory: megabytes * 2 ** 20, cpu: null, hung: false, age: 0 }
    return { status, habit, startedAt: this.time, eager: 0 }
  }
}

export function sampleDetail(name: string, count: number): ProcessDetail {
  const found = ALL.get(name)
  if (!found) return NO_DETAIL
  const services = found.services ?? []
  return {
    description: found.description ?? null,
    company: found.company ?? null,
    services,
    moreServices: services.length > 1 ? Math.max(0, count - services.length) : 0
  }
}

import { followDevices } from '../../shared/clues'
import type { TargetSummary } from '../../shared/ipc'
import {
  networkKey,
  renameDevice,
  type DeviceEdit,
  type SavedNetwork
} from '../../shared/saved'
import { SELF_ID, type ScannedDevice } from '../../shared/scan-result'
import { onMac } from './os'
import { Layout } from './layout'
import { SceneModel } from './scene/model'

/**
 * 「知っている」の印と席を覚えておく機器の数。MACを変え続ける機器があると増え続けるので、
 * 長く見ていない機器から忘れる。
 */
const MAX_REMEMBERED = 1000

/** スキャンの結果が届くまで、図に置いておく自分のPC。カメラは、ここから引いていく。 */
const SELF: ScannedDevice = {
  id: SELF_ID,
  ips: [],
  mac: null,
  randomMac: false,
  vendor: null,
  name: null,
  hostnames: [],
  manufacturer: null,
  model: null,
  kind: 'pc',
  confidence: null,
  evidence: [],
  isGateway: false,
  isSelf: true,
  foundBy: ['self'],
  foundAt: 0
}

/** 1回のスキャンの結果と、本人が直した内容を合わせて、図と保存に反映する。 */
export class HomeSession {
  readonly model = SceneModel.forScan()
  private readonly layout: Layout
  private devices: readonly ScannedDevice[] = []
  private finished = false

  constructor(
    readonly target: TargetSummary,
    private saved: SavedNetwork,
    private readonly store: (key: string, saved: SavedNetwork) => void,
    /** スキャンを始めてからの秒。 */
    private readonly clock: () => number
  ) {
    const onWifi = /^wi-?fi|^wlan|ワイヤレス/i.test(target.interfaceName)
    this.layout = new Layout(onWifi, saved.seats)
    this.progress([SELF])
  }

  get savedData(): SavedNetwork {
    return this.saved
  }

  /** スキャンの途中経過。 */
  progress(devices: readonly ScannedDevice[]): void {
    this.devices = devices
    const self = devices.find((d) => d.isSelf)
    if (self?.mac && self.mac !== self.id) {
      // 前は自分のPCもMACで覚えていたので、直した内容を引き継ぐ
      this.saved = renameDevice(this.saved, self.mac, self.id)
      this.layout.rename(self.mac, self.id)
    }
    if (onMac) {
      const { saved, moves } = followDevices(this.saved, devices)
      this.saved = saved
      for (const [from, to] of moves) this.layout.rename(from, to)
    }
    this.refresh()
  }

  finish(devices: readonly ScannedDevice[]): void {
    this.finished = true
    this.progress(devices)
    this.model.endScan(this.clock())
    this.save()
  }

  /** まだ「知っている」にしていない機器のid。 */
  newDevices(): string[] {
    return this.model.nodes.filter((n) => n.device.isNew).map((n) => n.device.id)
  }

  markKnown(ids: readonly string[]): void {
    this.change({ known: [...new Set([...this.saved.known, ...ids])] })
  }

  /** 直した項目だけを渡す。undefinedを渡した項目は、推測に戻る。 */
  edit(id: string, patch: DeviceEdit): void {
    const next = { ...this.saved.edits[id], ...patch }
    for (const key of Object.keys(next) as (keyof DeviceEdit)[]) {
      if (next[key] === undefined) delete next[key]
    }
    // 名前、種類、接続先を決めたなら、もう知っている機器のはず
    const knows = patch.name ?? patch.kind ?? patch.parent
    const known = knows ? [...new Set([...this.saved.known, id])] : this.saved.known
    this.change({ edits: { ...this.saved.edits, [id]: next }, known })
  }

  isEdited(id: string): boolean {
    return Object.keys(this.saved.edits[id] ?? {}).length > 0
  }

  /** 直した内容を消して、すべて推測に戻す。 */
  reset(id: string): void {
    this.change({ edits: withoutKey(this.saved.edits, id) })
  }

  /** 見つからない機器を手で追加し、そのidを返す。 */
  add(): string {
    const id = `added:${crypto.randomUUID()}`
    this.change({ added: [...this.saved.added, id] })
    return id
  }

  /** 手で追加した機器を消す。 */
  remove(id: string): void {
    this.change({
      added: this.saved.added.filter((a) => a !== id),
      edits: withoutKey(this.saved.edits, id)
    })
  }

  private change(patch: Partial<SavedNetwork>): void {
    this.saved = { ...this.saved, ...patch }
    this.refresh()
    this.save()
  }

  private refresh(): void {
    // 手で追加した機器は「見つかった」ものではないので、スキャンが終わってから出す
    const saved = this.finished ? this.saved : { ...this.saved, added: [] }
    this.model.update(this.layout.arrange(this.devices, saved), this.clock())
  }

  private save(): void {
    const { added, edits } = this.saved
    const visible = [...this.devices.map((d) => d.id), ...added]
    const known = keepImportant(this.saved.known, [...Object.keys(edits), ...visible])
    const seats = this.layout.currentSeats()
    const kept = keepImportant(Object.keys(seats), [...known, ...Object.keys(edits), ...visible])
    this.saved = {
      ...this.saved,
      known,
      seats: Object.fromEntries(kept.map((id) => [id, seats[id]!]))
    }
    this.store(networkKey(this.target), this.saved)
  }
}

/** 大事なものを後ろに並べ、多すぎる分を前から捨てる。importantは、後ろにあるものほど大事。 */
function keepImportant(ids: readonly string[], important: readonly string[]): string[] {
  const rank = new Map(important.map((id, i) => [id, i]))
  const rankOf = (id: string): number => rank.get(id) ?? -1
  return [...ids].sort((a, b) => rankOf(a) - rankOf(b)).slice(-MAX_REMEMBERED)
}

function withoutKey<T>(source: Record<string, T>, key: string): Record<string, T> {
  return Object.fromEntries(Object.entries(source).filter(([k]) => k !== key))
}

/** 立体図に描くネットワークのデータの形。 */

import type { ScannedDevice } from './scan-result'
import { bool, fail, finite, list, oneOf, positive, record, text } from './validate'

export const KIND_LABELS = {
  internet: '外部',
  onu: 'ONU',
  router: 'ルーター',
  switch: 'ハブ',
  accessPoint: '無線AP',
  server: 'サーバー',
  pc: 'パソコン',
  laptop: 'ノートPC',
  phone: 'スマホ',
  tablet: 'タブレット',
  gameConsole: 'ゲーム機',
  printer: 'プリンター',
  tv: 'テレビ',
  camera: 'カメラ',
  appliance: '家電',
  unknown: '不明な機器'
} as const

export type DeviceKind = keyof typeof KIND_LABELS
export const DEVICE_KINDS = Object.keys(KIND_LABELS) as DeviceKind[]

/** 立体図の階層。上から順に並ぶ。 */
export const LAYERS = ['gateway', 'wired', 'wireless'] as const
export type Layer = (typeof LAYERS)[number]

export interface Device {
  id: string
  name: string
  kind: DeviceKind
  /** インターネットのように、IPを持たないものは空文字。 */
  ip: string
  layer: Layer
  /** 上流の機器のid。最上流はnull。 */
  parent: string | null
  /** 接続先を本人が確定したか。推測ならfalse。 */
  confirmed: boolean
  /** 回線の速度や規格の表示用の文字。分からなければ空文字。 */
  link: string
  position: { x: number; z: number }
  size: { width: number; height: number; depth: number }
  /** 小さいほど、名前の表示を優先する。 */
  labelPriority: number
  /** 見つかった時刻(スキャン開始からの秒)。なければ配置から決める。 */
  foundAt?: number
  /** スキャンで見つけた機器の、元のデータ。 */
  scanned?: ScannedDevice
  /** このアプリを動かしているPCか。 */
  isSelf?: boolean
  /** 手で追加した機器か。 */
  added?: boolean
  /** まだ「知っている」にしていない機器か。 */
  isNew?: boolean
}

export interface Network {
  /** 架空のデータならtrue。 */
  sample: boolean
  devices: Device[]
}

/**
 * JSONを検査してNetworkにする。形がおかしければ、場所の分かるエラーを投げる。
 * 描画側は「idは重複しない」「親は必ず存在する」「親をたどれば終わる」ことを前提にしている。
 */
export function parseNetwork(input: unknown): Network {
  const root = record(input, 'ルート')
  const sample = bool(root.sample, 'sample')

  const devices = list(root.devices, 'devices').map((d, i) => parseDevice(d, `devices[${i}]`))

  const byId = new Map<string, Device>()
  for (const d of devices) {
    if (byId.has(d.id)) fail(d.id, 'idが重複している')
    byId.set(d.id, d)
  }
  for (const d of devices) {
    const visited = new Set<string>()
    for (let cur: Device | undefined = d; cur; ) {
      if (visited.has(cur.id)) fail(d.id, '接続先が循環している')
      visited.add(cur.id)
      if (cur.parent === null) break
      const next = byId.get(cur.parent)
      if (!next) fail(cur.id, `接続先 ${cur.parent} がない`)
      cur = next
    }
  }
  return { sample, devices }
}

function parseDevice(input: unknown, at: string): Device {
  const d = record(input, at)
  const position = record(d.position, `${at}.position`)
  const size = record(d.size, `${at}.size`)
  const id = text(d.id, `${at}.id`)
  if (!id) fail(`${at}.id`, '空にできない')

  const device: Device = {
    id,
    name: text(d.name, `${at}.name`),
    kind: oneOf(d.kind, DEVICE_KINDS, `${at}.kind`),
    ip: text(d.ip, `${at}.ip`),
    layer: oneOf(d.layer, LAYERS, `${at}.layer`),
    parent: d.parent === null ? null : text(d.parent, `${at}.parent`),
    confirmed: bool(d.confirmed, `${at}.confirmed`),
    link: text(d.link, `${at}.link`),
    position: {
      x: finite(position.x, `${at}.position.x`),
      z: finite(position.z, `${at}.position.z`)
    },
    size: {
      width: positive(size.width, `${at}.size.width`),
      height: positive(size.height, `${at}.size.height`),
      depth: positive(size.depth, `${at}.size.depth`)
    },
    labelPriority: finite(d.labelPriority, `${at}.labelPriority`)
  }
  if (d.isSelf !== undefined) device.isSelf = bool(d.isSelf, `${at}.isSelf`)
  if (d.foundAt !== undefined) device.foundAt = finite(d.foundAt, `${at}.foundAt`)
  return device
}

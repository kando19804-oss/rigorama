import type { DeviceKind } from '../../shared/network'
import type { Confidence } from '../../shared/scan-result'
import type { MdnsService } from './mdns'
import type { UpnpDescription } from './ssdp'

/** 種類を推定する材料。 */
export interface Clues {
  isGateway: boolean
  isSelf: boolean
  vendor: string | null
  hostnames: readonly string[]
  services: readonly MdnsService[]
  upnp: readonly UpnpDescription[]
  /** NetBIOSで、ファイル共有を提供していると答えたか。 */
  fileServer: boolean
}

export interface Identity {
  kind: DeviceKind
  confidence: Confidence | null
  evidence: string[]
}

interface Guess {
  kind: DeviceKind
  confidence: Confidence
  reason: string
}

const RANK: Record<Confidence, number> = { high: 3, medium: 2, low: 1 }
const LOWERED: Record<Confidence, Confidence> = { high: 'medium', medium: 'low', low: 'low' }

/** いちばん確かな根拠を採る。同じ確かさで食い違うときは、確度を1つ下げる。 */
export function identify(clues: Clues): Identity {
  if (clues.isGateway) return certain('router', 'デフォルトゲートウェイ')
  if (clues.isSelf) return identifySelf(clues.hostnames)

  const guesses = [
    ...clues.services.flatMap(fromService),
    ...clues.upnp.flatMap(fromUpnp),
    ...clues.hostnames.flatMap(fromHostname),
    ...fromFileServer(clues),
    ...fromVendor(clues.vendor)
  ]
  const strongest = strongestOf(guesses)
  let best = strongest[0]
  if (!best) return { kind: 'unknown', confidence: null, evidence: [] }

  // ノートPCもパソコンなので、両方の根拠があれば、詳しいほうを採る。新しいMacBookの型番は、ほかのMacと見分けられない
  const [laptop] = strongestOf(guesses.filter((g) => g.kind === 'laptop'))
  if (best.kind === 'pc' && laptop) best = laptop
  const { kind } = best
  const conflict = strongest.some((g) => g.kind !== kind && !(g.kind === 'pc' && kind === 'laptop'))
  const reasons = guesses.filter((g) => g.kind === kind).map((g) => g.reason)
  return {
    kind,
    confidence: conflict ? LOWERED[best.confidence] : best.confidence,
    evidence: [...new Set(reasons)]
  }
}

function strongestOf(guesses: readonly Guess[]): Guess[] {
  const top = Math.max(0, ...guesses.map((g) => RANK[g.confidence]))
  return guesses.filter((g) => RANK[g.confidence] === top)
}

const certain = (kind: DeviceKind, reason: string): Identity => ({
  kind,
  confidence: 'high',
  evidence: [reason]
})

function identifySelf(hostnames: readonly string[]): Identity {
  const self = certain('pc', 'このアプリを動かしているPC')
  const [laptop] = hostnames.flatMap(fromHostname).filter((g) => g.kind === 'laptop')
  if (!laptop) return self
  const { kind, confidence, reason } = laptop
  return { kind, confidence, evidence: [...self.evidence, reason] }
}

/** 名前や型番に入っていれば、ノートPCかゲーム機と分かる言葉。 */
const LAPTOP = /laptop|macbook/i
const GAME_CONSOLE = /playstation|xbox|nintendo/i

/** 機器自身が名乗った型番や名前に含まれる言葉。 */
const MODEL_WORDS: readonly [RegExp, DeviceKind][] = [
  [GAME_CONSOLE, 'gameConsole'],
  [/^AppleTV|\bApple TV\b/i, 'tv'],
  [/^AudioAccessory|HomePod/i, 'appliance'],
  [LAPTOP, 'laptop'],
  [/^(Mac|iMac)/, 'pc'],
  [/^iPhone/i, 'phone'],
  [/^iPad/i, 'tablet'],
  [/\bTV\b|BRAVIA|VIERA|REGZA|AQUOS|Chromecast/i, 'tv'],
  [/Google Home|Nest (Mini|Audio|Hub)|\bEcho\b/i, 'appliance'],
  [/DiskStation|ReadyNAS|LinkStation|TeraStation|\bNAS\b/i, 'server'],
  [/\bAterm\b|^W[GX]\d{4}/i, 'accessPoint'],
  [/camera|カメラ/i, 'camera'],
  [/printer|プリンター/i, 'printer']
]

function fromModel(model: string | null | undefined, confidence: Confidence): Guess[] {
  const found = model && MODEL_WORDS.find(([pattern]) => pattern.test(model))
  return found ? [{ kind: found[1], confidence, reason: '機器が名乗った型番や名前' }] : []
}

/** HomeKitの機器の分類番号。ここにないものは家電とする。 */
const HOMEKIT_CATEGORIES: ReadonlyMap<string | undefined, DeviceKind> = new Map([
  ['17', 'camera'],
  ['18', 'camera'],
  ['31', 'tv'],
  ['35', 'tv'],
  ['36', 'tv'],
  ['33', 'router']
])

function fromService({ type, txt }: MdnsService): Guess[] {
  const guess = (kind: DeviceKind, confidence: Confidence, what: string): Guess => ({
    kind,
    confidence,
    reason: `${what}(${type})`
  })
  switch (type) {
    case '_printer._tcp':
    case '_pdl-datastream._tcp':
    case '_uscan._tcp':
      return [guess('printer', 'high', '印刷やスキャンの機能')]
    case '_ipp._tcp':
    case '_ipps._tcp': // 共有プリンターを持つPCも名乗ることがある
      return [guess('printer', 'medium', '印刷の機能')]
    case '_androidtvremote2._tcp':
      return [guess('tv', 'high', 'テレビのリモコン機能')]
    case '_googlecast._tcp': {
      const named = fromModel(txt.md, 'high')
      if (named.length) return named
      // 詳しい情報が届いていなければ、テレビかもしれない
      if (txt.ca === undefined) return [guess('appliance', 'low', 'Google Castの受信機能')]
      // caは機能の一覧。いちばん下のビットが映像の出力
      const video = (Number(txt.ca) & 1) === 1
      return [guess(video ? 'tv' : 'appliance', 'medium', 'Google Castの受信機能')]
    }
    case '_airplay._tcp':
    case '_device-info._tcp':
      return fromModel(txt.model, 'high')
    case '_hap._tcp':
      // 分類が届いていなければ、カメラやテレビかもしれない
      return txt.ci === undefined
        ? [guess('appliance', 'low', 'HomeKit対応機器')]
        : [guess(HOMEKIT_CATEGORIES.get(txt.ci) ?? 'appliance', 'high', 'HomeKit対応機器')]
    case '_hue._tcp':
    case '_sonos._tcp':
    case '_esphomelib._tcp':
    case '_matter._tcp':
      return [guess('appliance', 'high', 'スマート家電の機能')]
    case '_workstation._tcp':
      return [guess('pc', 'low', 'パソコン向けの機能')]
    case '_smb._tcp':
      return [guess('server', 'low', 'ファイル共有の機能')]
    default:
      return []
  }
}

function fromUpnp(d: UpnpDescription): Guess[] {
  const type = /:device:(\w+):/.exec(d.deviceType ?? '')?.[1]
  const guess = (kind: DeviceKind, confidence: Confidence): Guess => ({
    kind,
    confidence,
    reason: `UPnPの種別(${type})`
  })
  const named = fromModel(`${d.modelName ?? ''} ${d.friendlyName ?? ''}`.trim(), 'medium')
  switch (type) {
    case 'InternetGatewayDevice':
      return [guess('router', 'medium')]
    case 'WLANAccessPointDevice':
      return [guess('accessPoint', 'medium')]
    case 'Printer':
      return [guess('printer', 'high')]
    default: // MediaServerなどは、テレビやルーターも名乗るので手がかりにしない
      return named
  }
}

const HOSTNAME_WORDS: readonly [RegExp, DeviceKind, Confidence][] = [
  [LAPTOP, 'laptop', 'medium'],
  [GAME_CONSOLE, 'gameConsole', 'medium'],
  [/iphone/i, 'phone', 'medium'],
  [/ipad/i, 'tablet', 'medium'],
  [/^android|galaxy|pixel/i, 'phone', 'low'],
  [/imac|mac-?mini|^desktop-/i, 'pc', 'medium'],
  [/^(brn|brw)[0-9a-f]{12}|^npi[0-9a-f]{6}|^epson|printer/i, 'printer', 'medium'],
  [/diskstation|(^|-)nas(-|\d|$)/i, 'server', 'medium'],
  [/^esp[-_]/i, 'appliance', 'medium'],
  [/camera|webcam/i, 'camera', 'low']
]

function fromHostname(hostname: string): Guess[] {
  const found = HOSTNAME_WORDS.find(([pattern]) => pattern.test(hostname))
  return found ? [{ kind: found[1], confidence: found[2], reason: 'ホスト名' }] : []
}

/**
 * いろいろな機器を作るメーカーは、名前だけでは種類が分からないので入れない。
 * NECプラットフォームズは家庭用ルーター(Aterm)のメーカー。ゲートウェイは先に判定済みなので、
 * ここに来るのは中継や無線の親機として使われているもの。
 */
const VENDOR_WORDS: readonly [RegExp, DeviceKind, Confidence][] = [
  [/synology|qnap/i, 'server', 'medium'],
  [/nec platforms/i, 'accessPoint', 'low'],
  [/brother industries/i, 'printer', 'medium'],
  [/seiko epson/i, 'printer', 'low'],
  [/nintendo|sony interactive/i, 'gameConsole', 'medium'],
  [/espressif|tuya|signify|philips lighting|woan|irobot|roborock|sonos/i, 'appliance', 'medium'],
  [/hikvision|dahua|axis communications|arlo|wyze/i, 'camera', 'low'],
  [/raspberry pi/i, 'server', 'low'],
  [/vmware|proxmox/i, 'server', 'low']
]

function fromVendor(vendor: string | null): Guess[] {
  const found = vendor && VENDOR_WORDS.find(([pattern]) => pattern.test(vendor))
  return found ? [{ kind: found[1], confidence: found[2], reason: `メーカー(${vendor})` }] : []
}

/** NASと周辺機器のメーカーで、ファイル共有があればNASと考えられる。WindowsのPCも共有を名乗る。 */
function fromFileServer({ fileServer, vendor }: Clues): Guess[] {
  if (!fileServer) return []
  const makesNas = /buffalo|i-?o data/i.test(vendor ?? '')
  return [
    makesNas
      ? { kind: 'server', confidence: 'medium', reason: 'NASのメーカーで、ファイル共有がある' }
      : { kind: 'pc', confidence: 'low', reason: 'ファイル共有の機能(NetBIOS)' }
  ]
}

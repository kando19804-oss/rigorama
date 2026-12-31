import type { DeviceKind } from './network'

export type Confidence = 'high' | 'medium' | 'low'
export type FoundBy = 'self' | 'ping' | 'arp' | 'mdns' | 'ssdp' | 'netbios'

/** このアプリを動かしているPCのid。有線とWi-FiではMACが違うので、決まった名前にする。 */
export const SELF_ID = 'self'

export interface ScannedDevice {
  /** 自分ならSELF_ID。ほかはMACが取れたらMAC、取れなければIPから作る。 */
  id: string
  /** 同じMACで複数のIPが見つかることもある。 */
  ips: string[]
  mac: string | null
  /** スマホなどが使う、ランダムなMACか。 */
  randomMac: boolean
  /** MACから引いたメーカー名。ランダムなMACではnull。 */
  vendor: string | null
  /** 機器自身が名乗った名前。なければnull。 */
  name: string | null
  hostnames: string[]
  /** 機器自身が名乗ったメーカーと型番。 */
  manufacturer: string | null
  model: string | null
  kind: DeviceKind
  /** 種類の確度。種類が不明ならnull。 */
  confidence: Confidence | null
  /** 種類を推定した根拠。 */
  evidence: string[]
  isGateway: boolean
  isSelf: boolean
  foundBy: FoundBy[]
  /** 見つかった時刻(スキャン開始からの秒)。 */
  foundAt: number
}

export interface ScanResult {
  startedAt: string
  durationSeconds: number
  network: {
    interfaceName: string
    address: string
    /** 実際にスキャンした範囲。例: 192.168.1.0/24 */
    range: string
    /** 広すぎるため/24に絞ったか。 */
    narrowed: boolean
    gateway: string | null
  }
  devices: ScannedDevice[]
  /** 一部の方法が使えなかったときの説明。 */
  warnings: string[]
  /** 機器を探す通信を、OSに断られたか。断られていなければ、ない。 */
  refused?: true
}

export const RANDOM_MAC_NOTE = 'MACが変わると別の機器に見えることがある'
export const CONSENT_NOTICE = '自分が管理するネットワークで使ってください'

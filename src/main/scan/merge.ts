import { SELF_ID, type FoundBy, type ScannedDevice } from '../../shared/scan-result'
import { identify } from './identify'
import type { ScanTarget } from './interfaces'
import { parseIpv4 } from './ipv4'
import { isRandomMac, type VendorLookup } from './mac'
import type { MdnsFindings, MdnsService } from './mdns'
import type { NetbiosInfo } from './netbios'
import type { UpnpDescription } from './ssdp'
import { cleanText, uniqueTexts } from './text'
import type { ArpEntry } from './command'

export interface Sighting {
  by: Set<FoundBy>
  /** 最初に見つかった時刻(スキャン開始からの秒)。 */
  at: number
}

/** それぞれの方法で集めた、IPごとの結果。 */
export interface Findings {
  target: ScanTarget
  /** このPCのIP。有線とWi-Fiの両方でつないでいると、2つ以上ある。 */
  ownIps: ReadonlySet<string>
  sightings: ReadonlyMap<string, Sighting>
  arp: readonly ArpEntry[]
  mdns: ReadonlyMap<string, MdnsFindings>
  upnp: ReadonlyMap<string, readonly UpnpDescription[]>
  netbios: ReadonlyMap<string, NetbiosInfo>
  dnsNames: ReadonlyMap<string, readonly string[]>
}

/** 1台の機器の名前の数。 */
const MAX_HOSTNAMES = 32

/** IPで突き合わせ、MACが同じものは1台にまとめる。見つかった順に並べる。 */
export function mergeFindings(findings: Findings, lookupVendor: VendorLookup): ScannedDevice[] {
  const { target, ownIps } = findings
  const macOf = new Map(findings.arp.map((e) => [e.ip, e.mac]))
  if (target.mac) macOf.set(target.address, target.mac) // 自分はARPテーブルに載らない

  const groups = new Map<string, string[]>()
  for (const ip of findings.sightings.keys()) {
    const id = ip === target.address || ownIps.has(ip) ? SELF_ID : (macOf.get(ip) ?? `ip:${ip}`)
    const ips = groups.get(id)
    if (ips) ips.push(ip)
    else groups.set(id, [ip])
  }
  return [...groups]
    .map(([id, ips]) => buildDevice(id, ips, findings, macOf, lookupVendor))
    .sort((a, b) => a.foundAt - b.foundAt)
}

function buildDevice(
  id: string,
  unsortedIps: string[],
  { target, sightings, mdns, upnp, netbios, dnsNames }: Findings,
  macOf: ReadonlyMap<string, string>,
  lookupVendor: VendorLookup
): ScannedDevice {
  // このPCは、スキャンに使っているIPを先頭にする
  const order = (ip: string): number => (ip === target.address ? -1 : parseIpv4(ip)!)
  const ips = unsortedIps.sort((a, b) => order(a) - order(b))
  const mac = macOf.get(ips[0]!) ?? null
  const isGateway = target.gateway !== null && ips.includes(target.gateway)
  const isSelf = ips.includes(target.address)
  const vendor = mac && cleanText(lookupVendor(mac))
  const services = ips.flatMap((ip) => mdns.get(ip)?.services ?? [])
  const descriptions = ips.flatMap((ip) => upnp.get(ip) ?? [])
  const netbiosNames = ips.flatMap((ip) => netbios.get(ip)?.name ?? [])
  const hostnames = uniqueTexts(
    ips
      .flatMap((ip) => [...(mdns.get(ip)?.hostnames ?? []), ...(dnsNames.get(ip) ?? [])])
      .concat(netbiosNames)
  ).slice(0, MAX_HOSTNAMES)
  const seen = ips.map((ip) => sightings.get(ip)!)

  return {
    id,
    ips,
    mac,
    randomMac: mac !== null && isRandomMac(mac),
    vendor,
    // ルーターがDNSに載せる名前は、設定画面を開くためのもの(例: setup.lan)が多く、呼び名に向かない
    name: chooseName(services, descriptions, isGateway ? netbiosNames : hostnames),
    hostnames,
    manufacturer: firstText([
      ...descriptions.map((d) => d.manufacturer),
      ...services.flatMap((s) => [s.txt.manufacturer, s.txt.usb_mfg])
    ]),
    model: firstText([
      ...services.flatMap((s) => [s.txt.md, s.txt.model, s.txt.ty]),
      ...descriptions.map((d) => d.modelName)
    ]),
    ...identify({
      isGateway,
      isSelf,
      vendor,
      hostnames,
      services,
      upnp: descriptions,
      fileServer: ips.some((ip) => netbios.get(ip)?.fileServer)
    }),
    isGateway,
    isSelf,
    foundBy: [...new Set(seen.flatMap((s) => [...s.by]))],
    foundAt: Math.min(...seen.map((s) => s.at))
  }
}

/** 人が付けた名前が入りやすいサービス。先にあるものを優先する。 */
const NAMING_SERVICES = [
  '_airplay._tcp',
  '_companion-link._tcp',
  '_hap._tcp',
  '_ipp._tcp',
  '_ipps._tcp',
  '_printer._tcp',
  '_smb._tcp'
]

function chooseName(
  services: readonly MdnsService[],
  descriptions: readonly UpnpDescription[],
  hostnames: readonly string[]
): string | null {
  return firstText([
    // Google Castだけは、名前がインスタンス名ではなくfnに入る
    ...services.filter((s) => s.type === '_googlecast._tcp').map((s) => s.txt.fn),
    ...NAMING_SERVICES.flatMap((type) =>
      services.filter((s) => s.type === type).map((s) => s.instance)
    ),
    ...descriptions.map((d) => d.friendlyName),
    ...hostnames
  ])
}

function firstText(values: readonly (string | null | undefined)[]): string | null {
  for (const v of values) {
    const text = cleanText(v)
    if (text) return text
  }
  return null
}

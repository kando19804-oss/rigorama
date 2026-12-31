import { Resolver } from 'node:dns/promises'
import { hostname, networkInterfaces } from 'node:os'
import { setTimeout as sleep } from 'node:timers/promises'
import type { FoundBy, ScannedDevice, ScanResult } from '../../shared/scan-result'
import type { ArpEntry } from './command'
import { arpConfirmTime, ping, readArpTable, readDefaultRoutes, readPortNames } from './commands'
import { listTargets, portLabel, type ScanTarget } from './interfaces'
import { formatIpv4, formatRange, hostsIn, inRange, parseIpv4, type Ipv4Range } from './ipv4'
import type { VendorLookup } from './mac'
import { MdnsClient } from './mdns'
import { mergeFindings, type Sighting } from './merge'
import { NetbiosClient } from './netbios'
import { SsdpClient } from './ssdp'
import { cleanText } from './text'

const PING_CONCURRENCY = 32
/** pingの間に、ARPテーブルを読み直す間隔(ミリ秒)。 */
const ARP_INTERVAL = 600
/** 途中経過を知らせる間隔(ミリ秒)。 */
const UPDATE_INTERVAL = 300
/** 名前の問い合わせへの返事を待つ時間(ミリ秒)。 */
const REPLY_WAIT = 1500

const MACS_HIDDEN = 'この版のmacOSでは、機器のMACアドレスとメーカーは分かりません'

export async function findTargets(): Promise<ScanTarget[]> {
  const [routes, names] = await Promise.all([
    readDefaultRoutes()
      .catch(readDefaultRoutes)
      .catch(() => []), // 出口が分からなくても選べる
    readPortNames().catch(() => new Map<string, string>())
  ])
  return listTargets(networkInterfaces(), routes).map((target) => ({
    ...target,
    portName: names.get(target.interfaceName)
  }))
}

/**
 * onUpdateには、途中で分かった機器を、変化があるたびに渡す。
 * signalで打ち切られたら、すぐに送るのをやめて失敗する。
 */
export async function scan(
  target: ScanTarget,
  lookupVendor: VendorLookup,
  onUpdate?: (devices: ScannedDevice[]) => void,
  signal: AbortSignal = new AbortController().signal
): Promise<ScanResult> {
  const startedAt = new Date()
  const startTime = performance.now()
  const elapsed = (): number => Math.round(performance.now() - startTime) / 1000
  const warnings: string[] = []
  const unavailable =
    (method: string) =>
    (error: unknown): null => {
      // エラーの文にはIPが入ることがあるので、画面に出すwarningsには含めない
      console.error(`${method}の失敗:`, error)
      warnings.push(`${method}を使えず、見つからない機器や名前があるかもしれません`)
      return null
    }

  const sightings = new Map<string, Sighting>()
  const saw = (ip: string, by: FoundBy): void => {
    const sighting = sightings.get(ip)
    if (sighting) sighting.by.add(by)
    else sightings.set(ip, { by: new Set([by]), at: elapsed() })
  }
  // 範囲の外から届いた応答や、範囲の外を指す応答は捨てる
  const accept = (ip: string): boolean => isInside(ip, target.range, target.gateway)
  saw(target.address, 'self')

  signal.throwIfAborted()
  // ソケットは、打ち切られると自分で閉じる。閉じた後に使わないように、待つたびに確かめる
  const [mdns, ssdp, netbios] = await Promise.all([
    MdnsClient.open(target.address, accept, (ip) => saw(ip, 'mdns'), signal).catch(
      unavailable('mDNS')
    ),
    SsdpClient.open(target.address, accept, (ip) => saw(ip, 'ssdp'), signal).catch(
      unavailable('SSDP')
    ),
    NetbiosClient.open(target.address, accept, (ip) => saw(ip, 'netbios'), signal).catch(
      unavailable('NetBIOS')
    )
  ])
  signal.throwIfAborted()
  mdns?.askServices()
  ssdp?.search()

  // 応答しなくなった機器は途中で一覧から消えるので、いちど見えたMACは覚えておく
  const arp = new Map<string, ArpEntry>()
  /** OSが、機器のMACアドレスを見せないか。 */
  let macsHidden = false
  const ownIps = new Set(
    Object.values(networkInterfaces()).flatMap((infos) => infos?.map((i) => i.address) ?? [])
  )
  const dnsNames = new Map([[target.address, [hostname()]]])
  const merge = (): ScannedDevice[] =>
    mergeFindings(
      {
        target,
        ownIps,
        sightings,
        arp: [...arp.values()],
        mdns: mdns?.findings() ?? new Map(),
        upnp: ssdp?.descriptions ?? new Map(),
        netbios: netbios?.found ?? new Map(),
        dnsNames
      },
      lookupVendor
    )

  let reported = ''
  const report = (): void => {
    // MACが分かる前に知らせると、後から別の機器に見えてしまう
    const devices = merge().filter((d) => d.mac !== null || d.isSelf || macsHidden)
    const snapshot = JSON.stringify(devices)
    if (snapshot === reported) return
    reported = snapshot
    onUpdate?.(devices)
  }
  const reporting = onUpdate && setInterval(report, UPDATE_INTERVAL)
  signal.addEventListener('abort', () => clearInterval(reporting), { once: true })

  const readArp = async (): Promise<string[]> => {
    const table = await readArpTable(target.address)
    macsHidden = table === null
    const entries = (table ?? []).filter((e) => accept(e.ip))
    for (const entry of entries) arp.set(entry.ip, entry)
    return entries.map((e) => e.ip)
  }

  // ARPテーブルには、もう居ない機器も残っている。スキャンの前からある記録は、それだけでは
  // 見つけたことにしない。先にpingを送ってWindowsに確かめさせ、最後まで残っていれば居ると見なす
  const unconfirmed = new Set(await readArp().catch(() => []))
  signal.throwIfAborted()
  let confirmedAt = 0

  // 範囲を絞ったときは、ルーターが範囲の外にいることがある
  const hosts = [
    ...new Set([...(target.gateway ? [target.gateway] : []), ...hostsIn(target.range).map(formatIpv4)])
  ].sort((a, b) => Number(unconfirmed.has(b)) - Number(unconfirmed.has(a)))
  let sweeping = true
  let pingError: unknown = null
  const sweep = forEachLimited(hosts, PING_CONCURRENCY, signal, async (ip) => {
    if (ip === target.address) return
    if (unconfirmed.has(ip)) confirmedAt = performance.now() + arpConfirmTime
    try {
      if (await ping(ip, target.address, signal)) saw(ip, 'ping')
    } catch (error) {
      pingError ??= error // 1回失敗しても、残りは調べる
    }
  }).finally(() => (sweeping = false))
  // ARPテーブルを見られないOSでは、pingに答えない機器を、送れたかどうかで見つける
  const searching =
    macsHidden && netbios
      ? netbios
          .findPresent(hosts.filter((ip) => ip !== target.address), signal)
          .then((ips) => ips.forEach((ip) => saw(ip, 'arp')))
          .catch(() => {}) // 打ち切られたことは、次のthrowIfAbortedで分かる
      : null
  const others = (): string[] => [...sightings.keys()].filter((ip) => ip !== target.address)
  /** 名前を尋ねる相手。居るかどうかをまだ確かめている機器にも尋ねる。 */
  const candidates = (): string[] => [...new Set([...others(), ...unconfirmed])]
  const askedNames = new Set<string>()
  while (sweeping) {
    await Promise.race([sleep(ARP_INTERVAL), sweep])
    const inArp = await readArp().catch(() => []) // 途中の失敗は、最後の読み取りで報告する
    signal.throwIfAborted()
    for (const ip of inArp) if (!unconfirmed.has(ip)) saw(ip, 'arp')
    const fresh = candidates().filter((ip) => !askedNames.has(ip))
    for (const ip of fresh) askedNames.add(ip)
    netbios?.ask(fresh)
  }
  if (pingError) unavailable('ping')(pingError)
  await searching
  signal.throwIfAborted()

  // 取りこぼしを減らすため、もう一度尋ねる
  mdns?.askServices()
  mdns?.askHostnames([target.address, ...candidates()])
  ssdp?.search()
  netbios?.ask(candidates())
  await sleep(REPLY_WAIT, undefined, { signal })
  if ([...unconfirmed].some((ip) => !sightings.has(ip))) {
    await sleep(Math.max(0, confirmedAt - performance.now()), undefined, { signal })
  }
  // この後で見つかってもMACを確かめられず、別の機器に見えてしまうので、受け付けを終える
  mdns?.close()
  netbios?.close()
  const described = ssdp?.close()
  const lastArp = await readArp().catch(readArp).catch(unavailable('ARPテーブル'))
  for (const ip of lastArp ?? []) saw(ip, 'arp')
  // 終わる直前に答えた機器は、まだARPテーブルに載っていないことがある
  const withoutMac = others().filter((ip) => !arp.has(ip) && !ownIps.has(ip))
  if (macsHidden) warnings.push(MACS_HIDDEN)
  else if (withoutMac.length) {
    await forEachLimited(withoutMac, PING_CONCURRENCY, signal, async (ip) => {
      await ping(ip, target.address, signal).catch(() => false)
    })
    await readArp().catch(() => [])
  }

  const [names] = await Promise.all([lookUpNames(others(), target, signal), described])
  signal.throwIfAborted()
  for (const [ip, found] of names) dnsNames.set(ip, found)
  clearInterval(reporting)

  return {
    startedAt: startedAt.toISOString(),
    durationSeconds: elapsed(),
    network: {
      interfaceName: portLabel(target),
      address: target.address,
      range: formatRange(target.range),
      narrowed: target.narrowed,
      gateway: target.gateway
    },
    devices: merge(),
    warnings,
    ...(mdns?.isRefused ? { refused: true } : {})
  }
}

/** 範囲の中か、その出口のルーターか。 */
function isInside(ip: string, range: Ipv4Range, gateway: string | null): boolean {
  const value = parseIpv4(ip)
  return value !== null && (inRange(value, range) || ip === gateway)
}

/**
 * DNSの逆引き。家の外のDNSサーバーに家の中のIPを知らせないように、スキャンするネットワークの
 * 中のDNSサーバー(ふつうはルーター)だけに尋ねる。VPNの先のDNSサーバーにも尋ねない。
 */
async function lookUpNames(
  ips: readonly string[],
  target: ScanTarget,
  signal: AbortSignal
): Promise<Map<string, string[]>> {
  const names = new Map<string, string[]>()
  const resolver = new Resolver({ timeout: 1000, tries: 1 })
  const servers = resolver.getServers().filter((s) => isInside(s, target.subnet, target.gateway))
  if (!servers.length) return names
  resolver.setServers(servers)
  resolver.setLocalAddress(target.address) // 途中で接続が切れても、VPNなどから送らない
  signal.addEventListener('abort', () => resolver.cancel(), { once: true })
  await forEachLimited(ips, PING_CONCURRENCY, signal, async (ip) => {
    // reverse()はhostsファイルも見るので、DNSサーバーだけに尋ねるresolvePtr()を使う
    const name = `${ip.split('.').reverse().join('.')}.in-addr.arpa`
    const found = await resolver.resolvePtr(name).catch(() => []) // 登録がないのはふつうのこと
    names.set(ip, found.map(cleanText).filter((n) => n !== null))
  })
  return names
}

/** 打ち切られたら、残りには手を付けずに終わる。 */
async function forEachLimited<T>(
  items: readonly T[],
  limit: number,
  signal: AbortSignal,
  work: (item: T) => Promise<void>
): Promise<void> {
  const queue = items.values()
  const worker = async (): Promise<void> => {
    for (const item of queue) {
      if (signal.aborted) return
      await work(item)
    }
  }
  await Promise.all(Array.from({ length: limit }, worker))
}

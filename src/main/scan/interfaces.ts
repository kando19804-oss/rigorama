import type { NetworkInterfaceInfo } from 'node:os'
import { hostsIn, isPrivate, parseIpv4, rangeOf, scanRange, type Ipv4Range } from './ipv4'
import { formatMac } from './mac'
import type { DefaultRoute } from './windows'

/** スキャンできるネットワーク。このPCが直接つながっているものだけ。 */
export interface ScanTarget {
  interfaceName: string
  address: string
  mac: string | null
  /** 直接つながっている範囲。 */
  subnet: Ipv4Range
  /** そのうち、スキャンする範囲。 */
  range: Ipv4Range
  narrowed: boolean
  gateway: string | null
}

/** インターネットへの出口があるネットワークを先に並べる。 */
export function listTargets(
  interfaces: NodeJS.Dict<NetworkInterfaceInfo[]>,
  routes: readonly DefaultRoute[]
): ScanTarget[] {
  const targets: (ScanTarget & { order: number })[] = []
  for (const [interfaceName, infos = []] of Object.entries(interfaces)) {
    for (const info of infos) {
      if (info.family !== 'IPv4' || info.internal) continue
      const address = parseIpv4(info.address)
      const prefix = Number(info.cidr?.split('/')[1])
      if (address === null || !Number.isInteger(prefix) || !isPrivate(address)) continue
      const { range, narrowed } = scanRange(address, prefix)
      if (!hostsIn(range).some((host) => host !== address)) continue // VPNの/32など

      const order = routes.findIndex((r) => r.interfaceAddress === info.address)
      const gateway = routes[order]?.gateway ?? null
      const gatewayValue = gateway === null ? null : parseIpv4(gateway)
      targets.push({
        interfaceName,
        address: info.address,
        mac: formatMac(info.mac),
        subnet: rangeOf(address, prefix),
        range,
        narrowed,
        gateway: gatewayValue !== null && isPrivate(gatewayValue) ? gateway : null,
        order: order < 0 ? Infinity : order
      })
    }
  }
  return targets
    .sort((a, b) => (a.order === b.order ? 0 : a.order - b.order))
    .map(({ order: _order, ...target }) => target)
}

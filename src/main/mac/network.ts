import { networkInterfaces } from 'node:os'
import { execute, type ArpEntry, type DefaultRoute } from '../scan/command'
import { parseIpv4 } from '../scan/ipv4'
import { formatMac } from '../scan/mac'
import { isPingReply } from '../scan/windows'

/** macOSの標準コマンドの実行と、出力の解析。 */

/**
 * macOSは、最後に何か届いてから数分の間は、機器がまだ居るかを確かめ直さない。待っても変わらないので、待たない。
 * それより前の記録は、pingを送ると確かめ直し、返事がなければ、期限切れのままになる。
 */
export const arpConfirmTime = 0

const PING = '/sbin/ping'
const ARP = '/usr/sbin/arp'
const ROUTE = '/sbin/route'
const NETWORK_SETUP = '/usr/sbin/networksetup'
const TIMEOUT = 5000

/** 途中で接続が切れても、ほかのネットワークから送らないように、送り元のIPを決めておく。 */
export async function ping(ip: string, source: string, signal?: AbortSignal): Promise<boolean> {
  return isPingReply(await execute(PING, ['-n', '-c', '1', '-W', '1000', '-S', source, ip], TIMEOUT, signal))
}

/**
 * 「arp -anl」の表。列は、IP、MAC、送った後の期限、届いた後の期限、つなぎ口の順。
 * もう居ない機器も20分ほど残るので、しばらく何も届いていないもの(expired)は除く。
 */
export function parseArpTable(output: string, interfaceName: string): ArpEntry[] {
  return output.split('\n').flatMap((line) => {
    const [ip, rawMac, , heard, name] = line.trim().split(/\s+/)
    if (!ip || !rawMac || name !== interfaceName || heard === 'expired' || parseIpv4(ip) === null) return []
    // 「0:0:5e:0:53:1」のように、前の0が省かれる
    const mac = formatMac(rawMac.split(':').map((part) => part.padStart(2, '0')).join(':'))
    return mac ? [{ ip, mac }] : []
  })
}

/**
 * macOS 27からは、Appleの許可を受けたアプリのほかには、1行もない表が返る。見えるときは、少なくとも自分の行がある。
 * 1台ずつ尋ねても、決まった偽の番号が返る。
 */
export async function readArpTable(interfaceAddress: string): Promise<ArpEntry[] | null> {
  const name = ownAddresses().find((own) => own.address === interfaceAddress)?.name
  if (name === undefined) throw new Error('つなぎ口が見つからない')
  const output = await execute(ARP, ['-anl', '-i', name], TIMEOUT)
  return isHidden(output) ? null : parseArpTable(output, name)
}

/** 見出しだけで、中身のない表か。何も書かれていなければ、コマンドの失敗なので、理由を投げる。 */
export function isHidden(output: string): boolean {
  const lines = output.trim().split('\n')
  if (!lines[0]) throw new Error('ARPテーブルを読めない')
  return lines.length === 1
}

const ownAddresses = (): { name: string; address: string }[] =>
  Object.entries(networkInterfaces()).flatMap(([name, infos = []]) =>
    infos.filter((i) => i.family === 'IPv4' && !i.internal).map(({ address }) => ({ name, address }))
  )

/** 「route -n get」の出力から、出口のルーターと、つなぎ口の名前を読む。 */
export function parseRoute(output: string): { gateway: string; interfaceName: string } | null {
  const value = (label: string): string | undefined => new RegExp(String.raw`^\s*${label}:\s*(\S+)`, 'm').exec(output)?.[1]
  const [gateway, interfaceName] = [value('gateway'), value('interface')]
  return gateway && interfaceName && parseIpv4(gateway) !== null ? { gateway, interfaceName } : null
}

/** Wi-FiとLANケーブルのように、いくつもつながっていることがあるので、つなぎ口ごとに尋ねる。 */
export async function readDefaultRoutes(): Promise<DefaultRoute[]> {
  const ask = async (...scope: string[]): Promise<ReturnType<typeof parseRoute>> =>
    parseRoute(await execute(ROUTE, ['-n', 'get', ...scope, 'default'], TIMEOUT))
  const main = await ask()
  const routes = await Promise.all(
    ownAddresses().map(async ({ name, address }): Promise<DefaultRoute[]> => {
      const route = main?.interfaceName === name ? main : await ask('-ifscope', name).catch(() => null)
      if (route?.interfaceName !== name) return []
      return [{ gateway: route.gateway, interfaceAddress: address, metric: route === main ? 0 : 1 }]
    })
  )
  return routes.flat().sort((a, b) => a.metric - b.metric)
}

/** 「en0」のような名前から、「Wi-Fi」のような名前を引く表。 */
export function parsePortNames(output: string): Map<string, string> {
  const ports = output.matchAll(/^Hardware Port: (.+)\nDevice: (\S+)$/gm)
  return new Map([...ports].flatMap(([, port, device]) => (port && device ? [[device, port.trim()] as const] : [])))
}

export const readPortNames = async (): Promise<ReadonlyMap<string, string>> =>
  parsePortNames(await execute(NETWORK_SETUP, ['-listallhardwareports'], TIMEOUT))

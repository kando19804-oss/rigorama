import type { Socket } from 'node:dgram'
import {
  decodeResponse,
  DNS_TYPE,
  encodeQuery,
  nameKey,
  type DnsName,
  type DnsQuestion,
  type DnsRecord
} from './dns-message'
import { cleanText } from './text'
import { limitPerDevice, openUdp } from './udp'

const MDNS_ADDRESS = '224.0.0.251'
const MDNS_PORT = 5353
/** mDNSの決まりで許されている、1つの応答の大きさ。 */
const MAX_PACKET_BYTES = 9000
/** 1台の機器について覚えておく、応答の中身の数。 */
const MAX_RECORDS_PER_DEVICE = 1000
/** 全部の機器を合わせて覚えておく、応答の中身の数と大きさ(文字)。 */
const MAX_RECORDS = 10000
const MAX_TOTAL_SIZE = 8_000_000
/** 1台の機器の名前とサービスの数。 */
const MAX_HOSTNAMES = 16
const MAX_SERVICES = 100
const MAX_FOLLOW_UPS = 300
const QUESTIONS_PER_PACKET = 10

/** どんなサービスがあるかを尋ねる、決まった名前。 */
const SERVICE_LIST = '_services._dns-sd._udp.local'

/** 上の問い合わせに答えない機器もあるので、家庭でよく見るものは直接尋ねる。 */
const COMMON_SERVICES = [
  '_airplay._tcp',
  '_raop._tcp',
  '_companion-link._tcp',
  '_device-info._tcp',
  '_googlecast._tcp',
  '_androidtvremote2._tcp',
  '_amzn-wplay._tcp',
  '_spotify-connect._tcp',
  '_sonos._tcp',
  '_hap._tcp',
  '_hue._tcp',
  '_matter._tcp',
  '_esphomelib._tcp',
  '_ipp._tcp',
  '_ipps._tcp',
  '_printer._tcp',
  '_pdl-datastream._tcp',
  '_uscan._tcp',
  '_smb._tcp',
  '_ssh._tcp',
  '_workstation._tcp',
  '_http._tcp'
]

export interface MdnsPacket {
  from: string
  records: DnsRecord[]
}

export interface MdnsService {
  /** 例: _ipp._tcp */
  type: string
  /** 機器やサービスの名前。例: リビングのプリンター */
  instance: string | null
  txt: Record<string, string>
}

export interface MdnsFindings {
  hostnames: string[]
  services: MdnsService[]
}

const splitName = (name: string): DnsName => name.split('.')
const ptr = (name: DnsName): DnsQuestion => ({ name, type: DNS_TYPE.PTR })
const questionKey = ({ name, type }: DnsQuestion): string => `${type} ${nameKey(name)}`

/** 機器が名乗った名前には、長すぎて送れないものが混ざることがある。 */
function isSendable(question: DnsQuestion): boolean {
  try {
    encodeQuery([question])
    return true
  } catch {
    return false
  }
}

/** 1回のスキャンの間だけ使う、mDNSの問い合わせ窓口。 */
export class MdnsClient {
  /** これまでに届いた応答。同じ内容は、機器ごとに1度だけ入る。 */
  private readonly packets: MdnsPacket[] = []
  /** 機器ごとの、もう受け取った内容。 */
  private readonly known = new Map<string, Set<string>>()
  private recordCount = 0
  private totalSize = 0
  private readonly admit: (ip: string) => boolean
  private found: ReadonlyMap<string, MdnsFindings> | null = null
  /** 続けて尋ねた問い合わせと、答えが届いた問い合わせ。 */
  private readonly asked = new Map<string, DnsQuestion>()
  private readonly answered = new Set<string>()

  private constructor(
    private readonly socket: Socket,
    private readonly accept: (ip: string) => boolean,
    private readonly onFound: (ip: string) => void
  ) {
    this.admit = limitPerDevice(accept)
    socket.on('message', (message, sender) => this.receive(message, sender.address))
  }

  /**
   * 1度でも、送ることを断られたか。macOSでは、ローカルネットワークの許可がないとこうなる。
   * 途中で許可されても、その前に尋ねた分は届いていない。
   */
  isRefused = false

  static async open(
    interfaceAddress: string,
    accept: (ip: string) => boolean,
    onFound: (ip: string) => void,
    signal?: AbortSignal
  ): Promise<MdnsClient> {
    // 5353番以外から尋ねると、返事はこのソケットだけに直接返ってくる
    const socket = await openUdp(interfaceAddress, { multicastTtl: 255, signal })
    return new MdnsClient(socket, accept, onFound)
  }

  /** もう一度呼ぶと、続けて尋ねた中で、まだ答えが届いていないものも尋ね直す。 */
  askServices(): void {
    const names = [SERVICE_LIST, ...COMMON_SERVICES.map((s) => `${s}.local`)]
    const lost = [...this.asked].filter(([key]) => !this.answered.has(key)).map(([, q]) => q)
    this.send([...names.map((n) => ptr(splitName(n))), ...lost])
  }

  /** IPから名前を引く。 */
  askHostnames(ips: readonly string[]): void {
    this.send(ips.map((ip) => ptr([...ip.split('.').reverse(), 'in-addr', 'arpa'])))
  }

  /** これまでに分かった、IPごとの名前とサービス。 */
  findings(): ReadonlyMap<string, MdnsFindings> {
    return (this.found ??= summarizeMdns(this.packets, this.accept))
  }

  close(): void {
    this.socket.close()
  }

  private receive(message: Buffer, from: string): void {
    if (!this.admit(from) || message.length > MAX_PACKET_BYTES) return
    const records = decodeResponse(message)
    if (!records?.length) return
    this.onFound(from)

    const known = this.known.get(from) ?? new Set()
    this.known.set(from, known)
    const fresh = records.filter((r) => {
      const key = JSON.stringify(r)
      if (known.has(key) || known.size >= MAX_RECORDS_PER_DEVICE) return false
      if (this.recordCount >= MAX_RECORDS || this.totalSize + key.length > MAX_TOTAL_SIZE) return false
      known.add(key)
      this.recordCount++
      this.totalSize += key.length
      return true
    })
    if (!fresh.length) return
    this.packets.push({ from, records: fresh })
    this.found = null
    this.followUp(fresh)
  }

  /** 新しく分かったサービスと、詳細が省かれた機器について、続けて尋ねる。 */
  private followUp(records: readonly DnsRecord[]): void {
    for (const r of records) this.answered.add(questionKey({ name: r.name, type: DNS_TYPE[r.type] }))
    const questions: DnsQuestion[] = []
    for (const r of records) {
      if (r.type !== 'PTR' || nameKey(r.name).endsWith('.arpa')) continue
      if (nameKey(r.name) === SERVICE_LIST) {
        questions.push(ptr(r.target))
        continue
      }
      questions.push({ name: r.target, type: DNS_TYPE.SRV }, { name: r.target, type: DNS_TYPE.TXT })
    }
    const fresh = questions.filter((question) => {
      const key = questionKey(question)
      if (this.asked.has(key) || this.answered.has(key)) return false
      if (this.asked.size >= MAX_FOLLOW_UPS || !isSendable(question)) return false
      this.asked.set(key, question)
      return true
    })
    this.send(fresh)
  }

  private send(questions: readonly DnsQuestion[]): void {
    for (let i = 0; i < questions.length; i += QUESTIONS_PER_PACKET) {
      const message = encodeQuery(questions.slice(i, i + QUESTIONS_PER_PACKET))
      // 送れなくても続ける
      this.socket.send(message, MDNS_PORT, MDNS_ADDRESS, (error) => {
        if ((error as NodeJS.ErrnoException | null)?.code === 'EHOSTUNREACH') this.isRefused = true
      })
    }
  }
}

/** 集めた応答を、IPごとの名前とサービスにまとめる。 */
export function summarizeMdns(
  packets: readonly MdnsPacket[],
  accept: (ip: string) => boolean
): Map<string, MdnsFindings> {
  const addressOfHost = new Map<string, string>()
  const addressOfInstance = new Map<string, string>()
  const txtOfInstance = new Map<string, Record<string, string>>()
  const result = new Map<string, MdnsFindings>()
  const findings = (ip: string): MdnsFindings => {
    let found = result.get(ip)
    if (!found) result.set(ip, (found = { hostnames: [], services: [] }))
    return found
  }
  const addHostname = (ip: string, host: DnsName): void => {
    const hostname = cleanText(host.join('.').replace(/\.local$/i, ''))
    const { hostnames } = findings(ip)
    if (!hostname || hostnames.length >= MAX_HOSTNAMES || hostnames.includes(hostname)) return
    hostnames.push(hostname)
  }

  for (const { records } of packets) {
    for (const r of records) {
      if (r.type === 'A' && accept(r.address)) {
        addressOfHost.set(nameKey(r.name), r.address)
        addHostname(r.address, r.name)
      } else if (r.type === 'PTR') {
        const ip = reverseNameToIp(r.name)
        if (ip && accept(ip)) addHostname(ip, r.target)
      }
    }
  }
  // 他の機器の代わりに答える機器があるので、名前の指す先のIPが分かればそちらを優先する
  for (const { from, records } of packets) {
    for (const r of records) {
      if (r.type === 'SRV') {
        addressOfInstance.set(nameKey(r.name), addressOfHost.get(nameKey(r.target)) ?? from)
      } else if (r.type === 'TXT') {
        txtOfInstance.set(nameKey(r.name), r.values)
      }
    }
  }

  const added = new Set<string>()
  const addService = (from: string, name: DnsName): void => {
    const service = parseServiceName(name)
    const key = nameKey(name)
    if (!service || added.has(key)) return
    added.add(key)
    const { services } = findings(addressOfInstance.get(key) ?? from)
    if (services.length >= MAX_SERVICES) return
    services.push({ ...service, txt: txtOfInstance.get(key) ?? {} })
  }
  for (const { from, records } of packets) {
    for (const r of records) {
      if (r.type === 'PTR') addService(from, r.target)
      else if (r.type !== 'A') addService(from, r.name)
    }
  }
  return result
}

/** 「名前._ipp._tcp.local」を分ける。名前のないもの(種類だけ)はnull。 */
function parseServiceName(name: DnsName): { type: string; instance: string | null } | null {
  const [app, protocol, domain] = name.slice(-3).map((label) => label.toLowerCase())
  if (name.length < 4 || domain !== 'local') return null
  if (!app?.startsWith('_') || (protocol !== '_tcp' && protocol !== '_udp')) return null
  const instance = name.slice(0, -3)
  if (instance.includes('_sub') || instance[0]?.startsWith('_')) return null
  return { type: `${app}.${protocol}`, instance: cleanText(instance.join('.')) }
}

function reverseNameToIp(name: DnsName): string | null {
  const match = /^(\d+)\.(\d+)\.(\d+)\.(\d+)\.in-addr\.arpa$/.exec(nameKey(name))
  return match ? match.slice(1).reverse().join('.') : null
}

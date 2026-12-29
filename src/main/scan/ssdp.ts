import type { Socket } from 'node:dgram'
import { get } from 'node:http'
import { cleanText } from './text'
import { limitPerDevice, openUdp } from './udp'

const SSDP_ADDRESS = '239.255.255.250'
const SSDP_PORT = 1900
const FETCH_TIMEOUT = 3000
const MAX_DESCRIPTION_BYTES = 256 * 1024
/** 1台の機器に取りに行く説明の数。 */
const MAX_DESCRIPTIONS_PER_DEVICE = 4

export interface UpnpDescription {
  deviceType: string | null
  friendlyName: string | null
  manufacturer: string | null
  modelName: string | null
}

/** 1回のスキャンの間だけ使う、SSDPの問い合わせ窓口。 */
export class SsdpClient {
  /** これまでに取れた説明。IPごと。 */
  readonly descriptions = new Map<string, UpnpDescription[]>()
  private readonly admit: (ip: string) => boolean
  private readonly fetches = new Map<string, Map<string, Promise<void>>>()

  private constructor(
    private readonly socket: Socket,
    private readonly interfaceAddress: string,
    accept: (ip: string) => boolean,
    private readonly onFound: (ip: string) => void,
    private readonly signal?: AbortSignal
  ) {
    this.admit = limitPerDevice(accept)
    socket.on('message', (message, sender) => this.receive(message, sender.address))
  }

  static async open(
    interfaceAddress: string,
    accept: (ip: string) => boolean,
    onFound: (ip: string) => void,
    signal?: AbortSignal
  ): Promise<SsdpClient> {
    const socket = await openUdp(interfaceAddress, { multicastTtl: 1, signal }) // ルーターの外に出さない
    return new SsdpClient(socket, interfaceAddress, accept, onFound, signal)
  }

  search(): void {
    for (const target of ['ssdp:all', 'upnp:rootdevice']) {
      const lines = [
        'M-SEARCH * HTTP/1.1',
        `HOST: ${SSDP_ADDRESS}:${SSDP_PORT}`,
        'MAN: "ssdp:discover"',
        'MX: 1', // 1秒以内に返事をもらう。待つ時間より短くしておく
        `ST: ${target}`,
        '',
        ''
      ]
      this.socket.send(lines.join('\r\n'), SSDP_PORT, SSDP_ADDRESS, () => {})
    }
  }

  /** 受付を終え、取りに行った説明がそろうのを待つ。 */
  async close(): Promise<void> {
    this.socket.close()
    await Promise.all([...this.fetches.values()].flatMap((f) => [...f.values()]))
  }

  private receive(message: Buffer, from: string): void {
    if (!this.admit(from)) return
    const location = parseSearchResponse(message.toString('utf8'))
    if (location === null) return
    this.onFound(from)
    const url = descriptionUrl(location, from)
    if (!url) return
    let fetches = this.fetches.get(from)
    if (!fetches) this.fetches.set(from, (fetches = new Map()))
    if (fetches.has(url.href) || fetches.size >= MAX_DESCRIPTIONS_PER_DEVICE) return
    fetches.set(
      url.href,
      fetchDescription(url, this.interfaceAddress, this.signal).then((description) => {
        if (!description) return
        const known = this.descriptions.get(from)
        if (known) known.push(description)
        else this.descriptions.set(from, [description])
      })
    )
  }
}

/** 応答からLOCATIONを取り出す。応答でなければnull、LOCATIONがなければ空文字。 */
export function parseSearchResponse(text: string): string | null {
  const [status = '', ...headers] = text.split(/\r?\n/)
  if (!/^HTTP\/1\.[01] 200\b/i.test(status)) return null
  const location = headers.find((h) => /^location\s*:/i.test(h))
  return location?.slice(location.indexOf(':') + 1).trim() ?? ''
}

/** 取りに行ってよいのは、応答した機器自身のIPだけ。 */
export function descriptionUrl(location: string, from: string): URL | null {
  if (!URL.canParse(location)) return null
  const url = new URL(location)
  const allowed =
    url.protocol === 'http:' && url.hostname === from && !url.username && !url.password
  return allowed ? url : null
}

/** 転送(3xx)には従わない。別の場所へ誘導されるのを防ぐため。 */
export function fetchDescription(
  url: URL,
  localAddress?: string,
  signal?: AbortSignal,
  timeout = FETCH_TIMEOUT
): Promise<UpnpDescription | null> {
  return new Promise((resolve) => {
    const finish = (description: UpnpDescription | null): void => {
      clearTimeout(timer)
      request.destroy()
      resolve(description)
    }
    const fail = (): void => finish(null)
    // 相手がどんな返し方をしても、時間が来たら必ず終える
    const timer = setTimeout(fail, timeout)
    const request = get(url, { localAddress, agent: false, signal }, (response) => {
      response.on('error', fail)
      if (response.statusCode !== 200) {
        fail()
        return
      }
      const chunks: Buffer[] = []
      let size = 0
      response.on('data', (chunk: Buffer) => {
        size += chunk.length
        if (size > MAX_DESCRIPTION_BYTES) fail()
        else chunks.push(chunk)
      })
      response.on('end', () => finish(parseDescription(Buffer.concat(chunks).toString('utf8'))))
    })
    request.on('error', fail)
    // 別の通信方式に切り替えようとする応答(101)では、上のどれも呼ばれず、接続の後始末も任される
    request.on('upgrade', (_response, socket) => {
      socket.on('error', () => {})
      socket.destroy()
      fail()
    })
  })
}

/** 説明XMLから、機器本体の項目だけを取り出す。 */
export function parseDescription(xml: string): UpnpDescription | null {
  const start = xml.search(/<(?:\w+:)?device>/i)
  if (start < 0) return null
  // 部品として含まれる機器の項目を、本体のものと取り違えないようにする
  const rest = xml.slice(start)
  const nested = rest.search(/<(?:\w+:)?deviceList>/i)
  const root = nested < 0 ? rest : rest.slice(0, nested)
  const field = (tag: string): string | null => {
    const match = new RegExp(`<(?:\\w+:)?${tag}>([^<]*)<`, 'i').exec(root)
    return cleanText(match?.[1] && decodeEntities(match[1]))
  }
  return {
    deviceType: field('deviceType'),
    friendlyName: field('friendlyName'),
    manufacturer: field('manufacturer'),
    modelName: field('modelName')
  }
}

const ENTITIES: ReadonlyMap<string, string> = new Map([
  ['amp', '&'],
  ['lt', '<'],
  ['gt', '>'],
  ['quot', '"'],
  ['apos', "'"]
])

function decodeEntities(text: string): string {
  return text.replace(/&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|(\w{1,8}));/gi, (all, dec, hex, name) => {
    if (name) return ENTITIES.get(name.toLowerCase()) ?? all
    const code = dec ? Number(dec) : parseInt(hex, 16)
    return code <= 0x10ffff ? String.fromCodePoint(code) : ''
  })
}

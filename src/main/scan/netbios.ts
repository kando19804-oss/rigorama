import type { Socket } from 'node:dgram'
import { setTimeout as sleep } from 'node:timers/promises'
import { cleanText } from './text'
import { limitPerDevice, openUdp } from './udp'

/** WindowsのPCやNASが使う、昔からの名前の仕組み。1台ずつ名前を尋ねる。 */

const NETBIOS_PORT = 137
const TYPE_STATUS = 0x21
const NAME_ENTRY_LENGTH = 18
const GROUP_FLAG = 0x8000
const SUFFIX_WORKSTATION = 0x00
const SUFFIX_FILE_SERVER = 0x20
/** 居るかを見分けるために送る回数と、間隔(ミリ秒)。居ないIPは、6回目までに断られる。余裕を足している。 */
const PRESENCE_ROUNDS = 8
const PRESENCE_INTERVAL = 1000

export interface NetbiosInfo {
  name: string
  /** ファイル共有を提供しているか。 */
  fileServer: boolean
}

/** 「持っている名前をすべて教えて」という問い合わせ。相手の名前には * を使う。 */
export function encodeStatusQuery(): Buffer {
  const header = Buffer.alloc(12)
  header.writeUInt16BE(1, 4) // 質問は1つ
  // 名前は1バイトを4ビットずつに分け、AからPの文字にして送る決まり
  const name = Buffer.alloc(16)
  name.write('*', 'latin1')
  const encoded = Buffer.from([...name].flatMap((b) => [0x41 + (b >> 4), 0x41 + (b & 15)]))
  const tail = Buffer.from([0, 0, TYPE_STATUS, 0, 1])
  return Buffer.concat([header, Buffer.from([encoded.length]), encoded, tail])
}

/** 応答から機器の名前を取り出す。壊れたデータや、名前がないときはnull。 */
export function decodeStatusResponse(message: Buffer): NetbiosInfo | null {
  try {
    const isResponse = (message.readUInt16BE(2) & 0x8000) !== 0
    if (!isResponse || message.readUInt16BE(6) === 0) return null
    const nameLength = message.readUInt8(12)
    // 名前の後ろは、種類(2)、クラス(2)、有効期間(4)、長さ(2)、名前の数(1)の順
    const type = 12 + ((nameLength & 0xc0) === 0xc0 ? 2 : nameLength + 2)
    if (message.readUInt16BE(type) !== TYPE_STATUS) return null
    const count = message.readUInt8(type + 10)

    let name: string | null = null
    let fileServer = false
    for (let i = 0; i < count; i++) {
      const start = type + 11 + i * NAME_ENTRY_LENGTH
      const suffix = message.readUInt8(start + 15)
      const isGroup = (message.readUInt16BE(start + 16) & GROUP_FLAG) !== 0
      if (isGroup) continue // ワークグループの名前
      if (suffix === SUFFIX_FILE_SERVER) fileServer = true
      if (suffix === SUFFIX_WORKSTATION || suffix === SUFFIX_FILE_SERVER) {
        // 日本語の名前はShift_JISで入っている
        const text = new TextDecoder('shift_jis').decode(message.subarray(start, start + 15))
        name ??= cleanText(text)
      }
    }
    return name ? { name, fileServer } : null
  } catch {
    return null // 範囲の外を読もうとした
  }
}

/** 1回のスキャンの間だけ使う、NetBIOSの問い合わせ窓口。 */
export class NetbiosClient {
  /** これまでに答えた機器。IPごと。 */
  readonly found = new Map<string, NetbiosInfo>()

  private constructor(
    private readonly socket: Socket,
    accept: (ip: string) => boolean,
    onFound: (ip: string) => void
  ) {
    const admit = limitPerDevice(accept)
    socket.on('message', (message, { address }) => {
      const info = admit(address) && decodeStatusResponse(message)
      if (!info) return
      this.found.set(address, info)
      onFound(address)
    })
  }

  static async open(
    interfaceAddress: string,
    accept: (ip: string) => boolean,
    onFound: (ip: string) => void,
    signal?: AbortSignal
  ): Promise<NetbiosClient> {
    return new NetbiosClient(await openUdp(interfaceAddress, { signal }), accept, onFound)
  }

  /** まだ答えていない機器に尋ねる。 */
  ask(ips: readonly string[]): void {
    const query = encodeStatusQuery()
    for (const ip of ips) {
      if (!this.found.has(ip)) this.socket.send(query, NETBIOS_PORT, ip, () => {})
    }
  }

  /**
   * pingにも名前の問い合わせにも答えない機器が居るかを、送れたかどうかで見分ける。
   * 居ないIPに何度か送ると、OSが「届かない」と断ってくる。1度も断られなかったIPを返す。
   * ARPテーブルを見られないOSで使う。
   */
  async findPresent(ips: readonly string[], signal: AbortSignal): Promise<string[]> {
    const left = new Set(ips)
    const query = encodeStatusQuery()
    for (let round = 0; round < PRESENCE_ROUNDS; round++) {
      for (const ip of left) {
        this.socket.send(query, NETBIOS_PORT, ip, (error) => {
          if (error) left.delete(ip)
        })
      }
      await sleep(PRESENCE_INTERVAL, undefined, { signal })
    }
    // 半分より多く残ったら、断る仕組みが働いていない。居ない機器をたくさん出さないように、使わない
    return left.size * 2 <= ips.length ? [...left] : []
  }

  close(): void {
    this.socket.close()
  }
}

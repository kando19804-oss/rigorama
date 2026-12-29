import { createSocket, type Socket } from 'node:dgram'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  decodeResponse,
  DNS_TYPE,
  encodeQuery,
  type DnsRecord
} from '../../src/main/scan/dns-message'
import { MdnsClient, summarizeMdns } from '../../src/main/scan/mdns'
import * as udp from '../../src/main/scan/udp'

const u16 = (...values: number[]): number[] => values.flatMap((v) => [v >> 8, v & 255])
const label = (text: string): number[] => [Buffer.byteLength(text), ...Buffer.from(text)]
const wire = (...labels: string[]): number[] => [...labels.flatMap(label), 0]
const record = (name: number[], type: number, data: number[]): number[] => [
  ...name,
  ...u16(type, 1, 0, 120, data.length),
  ...data
]
const response = (...records: number[][]): Buffer =>
  Buffer.from([...u16(0, 0x8400, 0, records.length, 0, 0), ...records.flat()])

describe('DNSメッセージ', () => {
  it('問い合わせを組み立てる', () => {
    const query = encodeQuery([{ name: ['_ipp', '_tcp', 'local'], type: DNS_TYPE.PTR }])
    expect([...query]).toEqual([
      ...u16(0, 0, 1, 0, 0, 0),
      ...wire('_ipp', '_tcp', 'local'),
      ...u16(12, 1)
    ])
  })

  it('圧縮された名前と、ドットを含む名前を読む', () => {
    const service = wire('_ipp', '_tcp', 'local') // 12バイト目から始まる
    const message = response(
      record(service, DNS_TYPE.PTR, [...label('Mr. Printer'), 0xc0, 12]),
      record([0xc0, 12], DNS_TYPE.TXT, [...label('ty=Model X'), ...label('Color')])
    )
    expect(decodeResponse(message)).toEqual([
      {
        type: 'PTR',
        name: ['_ipp', '_tcp', 'local'],
        target: ['Mr. Printer', '_ipp', '_tcp', 'local']
      },
      { type: 'TXT', name: ['_ipp', '_tcp', 'local'], values: { ty: 'Model X', color: '' } }
    ])
  })

  it.each([
    ['空', Buffer.alloc(0)],
    ['問い合わせ', encodeQuery([{ name: ['a', 'local'], type: 1 }])],
    ['自分を指す圧縮', response(record([0xc0, 12], 1, [1, 2, 3, 4]))],
    ['先を指す圧縮', response(record([0xc0, 40], 1, [1, 2, 3, 4]))],
    ['件数の偽り', Buffer.from([...u16(0, 0x8400, 0, 9, 0, 0), ...wire('a')])],
    ['多すぎる件数', Buffer.from(u16(0, 0x8400, 0, 65535, 0, 0))],
    ['長さの偽り', Buffer.from([...u16(0, 0x8400, 0, 1, 0, 0), 0, ...u16(1, 1, 0, 0, 999)])]
  ])('%sは捨てる', (_name, message) => {
    expect(decodeResponse(message)).toBeNull()
  })

  it('でたらめなデータでも、例外を出さずに終わる', () => {
    let seed = 1
    const random = (): number => (seed = (seed * 48271) % 2147483647)
    for (let i = 0; i < 20000; i++) {
      const message = Buffer.from(Array.from({ length: random() % 120 }, () => random() & 255))
      if (message.length > 3) message[2] = 0x84
      expect(() => decodeResponse(message)).not.toThrow()
    }
  })
})

describe('summarizeMdns', () => {
  const accept = (ip: string): boolean => ip.startsWith('192.168.50.')
  const service = ['居間', '_airplay', '_tcp', 'local']
  const records: DnsRecord[] = [
    { type: 'PTR', name: ['_airplay', '_tcp', 'local'], target: service },
    { type: 'SRV', name: service, target: ['living', 'local'] },
    { type: 'TXT', name: service, values: { model: 'AppleTV14,1' } }
  ]
  const airplay = { type: '_airplay._tcp', instance: '居間', txt: { model: 'AppleTV14,1' } }

  it('ふつうは、答えた機器のものとする', () => {
    const result = summarizeMdns([{ from: '192.168.50.7', records }], accept)
    expect(result.get('192.168.50.7')).toEqual({ hostnames: [], services: [airplay] })
  })

  it('他の機器の代わりに答えたときは、本来の機器のものとする', () => {
    const address: DnsRecord = { type: 'A', name: ['living', 'local'], address: '192.168.50.8' }
    const result = summarizeMdns(
      [{ from: '192.168.50.7', records: [...records, address] }],
      accept
    )
    expect(result.has('192.168.50.7')).toBe(false)
    expect(result.get('192.168.50.8')).toEqual({ hostnames: ['living'], services: [airplay] })
  })

  it('同じ応答が何度届いても1つにまとめる', () => {
    const packet = { from: '192.168.50.7', records }
    expect(summarizeMdns([packet, packet], accept).get('192.168.50.7')?.services).toHaveLength(1)
  })

  it('逆引きの結果を使い、範囲の外のIPは無視する', () => {
    const reverse = (...labels: string[]): DnsRecord => ({
      type: 'PTR',
      name: [...labels, 'in-addr', 'arpa'],
      target: ['phone', 'local']
    })
    const packets = [
      { from: '192.168.50.9', records: [reverse('9', '50', '168', '192'), reverse('8', '8', '8', '8')] }
    ]
    expect([...summarizeMdns(packets, accept)]).toEqual([
      ['192.168.50.9', { hostnames: ['phone'], services: [] }]
    ])
  })
})

describe('応答の受け取り', () => {
  const from = '192.168.50.7'
  let socket: Socket
  const open = async (): Promise<MdnsClient> => {
    socket = createSocket('udp4')
    vi.spyOn(socket, 'send').mockImplementation(() => {})
    vi.spyOn(udp, 'openUdp').mockResolvedValue(socket)
    return MdnsClient.open('192.168.50.20', (ip) => ip.startsWith('192.168.50.'), () => {})
  }
  const receive = (message: Buffer, address = from): void => {
    socket.emit('message', message, { address, family: 'IPv4', port: 5353, size: message.length })
  }
  const named = (name: string): number[] =>
    record(wire(name, 'local'), DNS_TYPE.A, from.split('.').map(Number))
  afterEach(() => {
    socket.close()
    vi.restoreAllMocks()
  })

  it('届くたびに、分かったことを足していく', async () => {
    const client = await open()
    receive(response(named('tv')))
    expect(client.findings().get(from)?.hostnames).toEqual(['tv'])
    expect(client.findings()).toBe(client.findings()) // 変わらなければ、まとめ直さない
    receive(response(named('tv'), named('living')))
    expect(client.findings().get(from)?.hostnames).toEqual(['tv', 'living'])
  })

  it('答えが届かなかった詳細だけを、もう一度尋ねる', async () => {
    const client = await open()
    const sent = (): string =>
      vi.mocked(socket.send).mock.calls.map(([message]) => String(message)).join()
    const type = wire('_ipp', '_tcp', 'local')
    const named = (name: string): number[] => [...label(name), ...type]
    receive(response(record(type, DNS_TYPE.PTR, named('one')), record(type, DNS_TYPE.PTR, named('two'))))
    expect(sent()).toContain('one')
    receive(
      response(
        record(named('one'), DNS_TYPE.TXT, label('ty=A')),
        record(named('one'), DNS_TYPE.SRV, [0, 0, 0, 0, 0, 0, ...wire('host', 'local')])
      )
    )
    vi.mocked(socket.send).mockClear()
    client.askServices()
    expect(sent()).toContain('two')
    expect(sent()).not.toContain('one')
  })

  it('送れない名前が混ざっていても、ほかの詳細は尋ねる', async () => {
    await open()
    const type = wire('_ipp', '_tcp', 'local')
    // 文字として読めないバイトは3バイトの記号に置き換わり、送れる長さを超える
    const broken = [60, ...Array<number>(60).fill(0xff), ...type]
    receive(
      response(
        record(type, DNS_TYPE.PTR, broken),
        record(type, DNS_TYPE.PTR, [...label('good'), ...type])
      )
    )
    const sent = vi.mocked(socket.send).mock.calls.map(([message]) => String(message)).join()
    expect(sent).toContain('good')
  })

  it('1台が大量に送りつけても、軽いままで、ほかの機器は見つかる', async () => {
    const client = await open()
    let seconds = 0
    for (let i = 0; i < 5000; i++) {
      receive(response(...Array.from({ length: 100 }, (_, n) => named(`h${i * 100 + n}`))))
      if (i % 100) continue
      const start = performance.now()
      client.findings()
      seconds = Math.max(seconds, performance.now() - start)
    }
    expect(client.findings().get(from)!.hostnames).toHaveLength(16)
    expect(seconds).toBeLessThan(200)
    receive(response(record(wire('nas', 'local'), DNS_TYPE.A, [192, 168, 50, 8])), '192.168.50.8')
    expect(client.findings().get('192.168.50.8')?.hostnames).toEqual(['nas'])
  })
})

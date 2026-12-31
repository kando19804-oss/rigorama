import { describe, expect, it, vi } from 'vitest'
import { decodeStatusResponse, encodeStatusQuery, NetbiosClient } from '../../src/main/scan/netbios'

const fake = vi.hoisted(() => ({ refuse: (_ip: string, _round: number): boolean => false, sent: new Map<string, number>() }))
vi.mock('../../src/main/scan/udp', () => ({
  limitPerDevice: (accept: unknown) => accept,
  openUdp: async () => ({
    on: () => {},
    send: (_message: Buffer, _port: number, ip: string, done: (error: Error | null) => void) => {
      const round = (fake.sent.get(ip) ?? 0) + 1
      fake.sent.set(ip, round)
      done(fake.refuse(ip, round) ? new Error('EHOSTUNREACH') : null)
    }
  })
}))
// 待つ時間は飛ばす
vi.mock('node:timers/promises', () => ({ setTimeout: async () => {} }))

const UNIQUE = 0x0400
const GROUP = 0x8400
const u16 = (v: number): number[] => [v >> 8, v & 255]
const entry = (name: string | number[], suffix: number, flags: number): number[] => {
  const bytes = typeof name === 'string' ? [...Buffer.from(name)] : name
  return [...bytes, ...Array(15 - bytes.length).fill(0x20), suffix, ...u16(flags)]
}
const response = (entries: number[][], count = entries.length): Buffer =>
  Buffer.from([
    ...[0, 0, 0x84, 0, 0, 0, 0, 1, 0, 0, 0, 0],
    ...[0x20, ...Array(32).fill(0x41), 0],
    ...[0, 0x21, 0, 1, 0, 0, 0, 0, ...u16(1 + entries.length * 18), count],
    ...entries.flat()
  ])

describe('NetBIOS', () => {
  it('決まった形の問い合わせを作る', () => {
    const query = encodeStatusQuery()
    expect(query).toHaveLength(50)
    expect(query.toString('latin1', 13, 45)).toBe('CK' + 'A'.repeat(30))
    expect([...query.subarray(45)]).toEqual([0, 0, 0x21, 0, 1])
  })

  it('機器の名前を読み、ワークグループの名前とは区別する', () => {
    const message = response([
      entry('WORKGROUP', 0x00, GROUP),
      entry('NAS-A', 0x00, UNIQUE),
      entry('NAS-A', 0x20, UNIQUE)
    ])
    expect(decodeStatusResponse(message)).toEqual({ name: 'NAS-A', fileServer: true })
  })

  it('日本語の名前を読む', () => {
    const shosai = [0x8f, 0x91, 0x8d, 0xd6] // 書斎
    expect(decodeStatusResponse(response([entry(shosai, 0x00, UNIQUE)]))).toEqual({
      name: '書斎',
      fileServer: false
    })
  })

  it.each([
    ['空', Buffer.alloc(0)],
    ['問い合わせ', encodeStatusQuery()],
    ['名前が0個', response([])],
    ['ワークグループだけ', response([entry('WORKGROUP', 0x00, GROUP)])],
    ['名前の数の偽り', response([entry('NAS-A', 0x00, UNIQUE)], 200)]
  ])('%sは捨てる', (_name, message) => {
    expect(decodeStatusResponse(message)).toBeNull()
  })
})

describe('pingに答えない機器の見分け方', () => {
  const ips = Array.from({ length: 10 }, (_, i) => `192.168.50.${i + 1}`)
  const find = async (refuse: typeof fake.refuse): Promise<string[]> => {
    fake.refuse = refuse
    fake.sent.clear()
    const client = await NetbiosClient.open('192.168.50.20', () => true, () => {})
    return client.findPresent(ips, new AbortController().signal)
  }

  it('1度でも断られたIPには居ない。断られたら、もう送らない', async () => {
    expect(await find((ip, round) => ip !== ips[2] && round >= 5)).toEqual([ips[2]])
    expect(fake.sent.get(ips[0]!)).toBe(5)
  })

  it('すべて断られたら、許可されていないので、1台も出さない', async () => {
    expect(await find(() => true)).toEqual([])
  })

  it('断る仕組みが働いていなければ、居ない機器を出さないように、使わない', async () => {
    expect(await find(() => false)).toEqual([])
  })
})

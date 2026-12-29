import { describe, expect, it } from 'vitest'
import { decodeStatusResponse, encodeStatusQuery } from '../../src/main/scan/netbios'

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

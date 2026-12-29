import { readFileSync } from 'node:fs'
import type { NetworkInterfaceInfo } from 'node:os'
import { describe, expect, it } from 'vitest'
import { listTargets } from '../../src/main/scan/interfaces'
import {
  formatIpv4,
  formatRange,
  hostsIn,
  inRange,
  isPrivate,
  parseIpv4,
  scanRange
} from '../../src/main/scan/ipv4'
import { createVendorLookup, formatMac, isRandomMac } from '../../src/main/scan/mac'

const ip = (text: string): number => parseIpv4(text)!

describe('IPv4', () => {
  it.each(['1.2.3', '1.2.3.256', '01.2.3.4', '1.2.3.4.5', 'a.b.c.d', '', '1.2.3.-4'])(
    '%s は不正',
    (text) => expect(parseIpv4(text)).toBeNull()
  )

  it('文字と数値を行き来できる', () => {
    for (const text of ['0.0.0.0', '192.168.50.1', '255.255.255.255']) {
      expect(formatIpv4(ip(text))).toBe(text)
    }
  })

  it.each([
    ['10.0.0.1', true],
    ['172.15.0.1', false],
    ['172.16.0.1', true],
    ['172.31.255.254', true],
    ['172.32.0.1', false],
    ['192.168.0.1', true],
    ['192.169.0.1', false],
    ['169.254.1.1', false],
    ['100.64.0.1', false],
    ['127.0.0.1', false],
    ['8.8.8.8', false]
  ])('%s はプライベートか: %s', (text, expected) => {
    expect(isPrivate(ip(text))).toBe(expected)
  })
})

describe('スキャンの範囲', () => {
  it.each([
    ['192.168.50.20', 24, '192.168.50.0/24', false, 254],
    ['10.20.30.40', 8, '10.20.30.0/24', true, 254],
    ['172.28.112.1', 20, '172.28.112.0/24', true, 254],
    ['192.168.50.200', 26, '192.168.50.192/26', false, 62],
    ['192.168.50.20', 32, '192.168.50.20/32', false, 0]
  ])('%s/%i → %s', (address, prefix, expected, narrowed, hosts) => {
    const result = scanRange(ip(address), prefix)
    expect(formatRange(result.range)).toBe(expected)
    expect(result.narrowed).toBe(narrowed)
    expect(hostsIn(result.range)).toHaveLength(hosts)
    expect(hostsIn(result.range).every((h) => inRange(h, result.range))).toBe(true)
  })
})

describe('listTargets', () => {
  const info = (address: string, prefix: number, internal = false): NetworkInterfaceInfo => ({
    address,
    netmask: '',
    family: 'IPv4',
    mac: '00:00:5e:00:53:14',
    internal,
    cidr: `${address}/${prefix}`
  })

  it('プライベートIPv4の範囲だけを、出口のあるものから並べる', () => {
    const targets = listTargets(
      {
        仮想: [info('172.28.112.1', 20)],
        VPN: [info('10.9.0.2', 32)],
        自動割り当て: [info('169.254.3.4', 16)],
        グローバル: [info('203.0.113.5', 24)],
        ループバック: [info('127.0.0.1', 8, true)],
        LAN: [info('192.168.50.20', 24)]
      },
      [{ gateway: '192.168.50.1', interfaceAddress: '192.168.50.20', metric: 25 }]
    )
    expect(targets.map((t) => [t.interfaceName, t.gateway])).toEqual([
      ['LAN', '192.168.50.1'],
      ['仮想', null]
    ])
  })

  it('広い範囲は絞ってスキャンし、もとの範囲も覚えておく', () => {
    const [target] = listTargets({ LAN: [info('10.20.30.40', 16)] }, [])
    expect(formatRange(target!.range)).toBe('10.20.30.0/24')
    expect(formatRange(target!.subnet)).toBe('10.20.0.0/16')
  })

  it('どこにもつながっていなければ空', () => {
    expect(listTargets({}, [])).toEqual([])
  })
})

describe('MAC', () => {
  it.each([
    ['00-00-5e-00-53-01', '00:00:5E:00:53:01'],
    ['ff-ff-ff-ff-ff-ff', null],
    ['01-00-5e-00-00-fb', null],
    ['00:00:00:00:00:00', null],
    ['00-00-5e', null]
  ])('%s → %s', (text, expected) => expect(formatMac(text)).toBe(expected))

  it('ローカル管理ビットでランダムなMACを見分ける', () => {
    expect(isRandomMac('DA:A1:19:00:00:01')).toBe(true)
    expect(isRandomMac('00:00:5E:00:53:01')).toBe(false)
  })

  it('細かい割り当てを優先し、ランダムなMACではメーカー名を出さない', () => {
    const lookup = createVendorLookup(
      ['00005E\t大きい割り当て', '00005E0\t中くらい', '00005E005\t小さい', 'DAA119\t別'].join('\n')
    )
    expect(lookup('00:00:5E:00:53:01')).toBe('小さい')
    expect(lookup('00:00:5E:0F:53:01')).toBe('中くらい')
    expect(lookup('00:00:5E:FF:53:01')).toBe('大きい割り当て')
    expect(lookup('00:11:22:33:44:55')).toBeNull()
    expect(lookup('DA:A1:19:00:00:01')).toBeNull()
  })

  it('同梱のデータを読める', () => {
    const lookup = createVendorLookup(
      readFileSync(new URL('../../data/oui.txt', import.meta.url), 'utf8')
    )
    expect(lookup('00:00:00:12:34:56')).toBe('XEROX CORPORATION')
  })
})

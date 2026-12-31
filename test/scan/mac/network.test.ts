import { describe, expect, it } from 'vitest'
import { isHidden, parseArpTable, parsePortNames, parseRoute } from '../../../src/main/mac/network'
import { isPingReply } from '../../../src/main/scan/windows'

// アドレスはすべて架空。MACは文書用に予約された 00:00:5E:00:53:xx を使う。

const ARP = `Neighbor                Linklayer Address Expire(O) Expire(I)          Netif Refs Prbs
192.168.50.1            0:0:5e:0:53:1     1m58s     1m58s                en0    1
192.168.50.20           0:0:5e:0:53:14    (none)    (none)               en0
192.168.50.30           0:0:5e:0:53:1e    2m22s     2m22s                en0    1
192.168.50.40           0:0:5e:0:53:28    expired   expired              en0    1
192.168.50.50           (incomplete)      (none)    (none)               en0
192.168.50.255          ff:ff:ff:ff:ff:ff (none)    (none)               en0
192.168.60.1            0:0:5e:0:53:2     1m2s      1m2s                 en1    1
224.0.0.251             1:0:5e:0:0:fb     (none)    (none)               en0
`

describe('arpの出力', () => {
  it('つなぎ口の合うものを取り出し、しばらく届いていないものを除く', () => {
    expect(parseArpTable(ARP, 'en0')).toEqual([
      { ip: '192.168.50.1', mac: '00:00:5E:00:53:01' },
      { ip: '192.168.50.20', mac: '00:00:5E:00:53:14' },
      { ip: '192.168.50.30', mac: '00:00:5E:00:53:1E' }
    ])
  })

  it('見出しだけなら、macOSが見せないことにしている', () => {
    expect(isHidden(`${ARP.split('\n')[0]}\n`)).toBe(true)
    expect(() => isHidden('')).toThrow('読めない') // コマンドの失敗と取り違えない
    expect(isHidden(ARP)).toBe(false)
  })

  it('壊れた出力からは、何も取り出さない', () => {
    expect(parseArpTable('', 'en0')).toEqual([])
    expect(parseArpTable('999.1.1.1 0:0:5e:0:53:1 1m 1m en0 1', 'en0')).toEqual([])
  })
})

describe('routeの出力', () => {
  it('ルーターと、つなぎ口を読む', () => {
    const output = '   route to: default\ndestination: default\n       mask: default\n    gateway: 192.168.50.1\n  interface: en0\n      flags: <UP,GATEWAY>\n'
    expect(parseRoute(output)).toEqual({ gateway: '192.168.50.1', interfaceName: 'en0' })
  })

  it('ルーターのIPがなければnull', () => {
    expect(parseRoute('route: writing to routing socket: not in table')).toBeNull()
    expect(parseRoute('    gateway: link#14\n  interface: utun4\n')).toBeNull()
  })
})

it('つなぎ口の、人に分かる名前を読む', () => {
  const output = '\nHardware Port: Wi-Fi\nDevice: en0\nEthernet Address: 00:00:5e:00:53:01\n\nHardware Port: USB 10/100/1000 LAN\nDevice: en7\nEthernet Address: N/A\n\nVLAN Configurations\n===\n'
  expect([...parsePortNames(output)]).toEqual([['en0', 'Wi-Fi'], ['en7', 'USB 10/100/1000 LAN']])
  expect(parsePortNames('').size).toBe(0)
})

it('pingは、返事のときだけ数える', () => {
  expect(isPingReply('64 bytes from 192.168.50.1: icmp_seq=0 ttl=64 time=3.1 ms')).toBe(true)
  expect(isPingReply('1 packets transmitted, 0 packets received, 100.0% packet loss')).toBe(false)
})

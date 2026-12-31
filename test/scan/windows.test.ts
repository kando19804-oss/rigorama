import { describe, expect, it } from 'vitest'
import { isPingReply, parseArpTable, parseDefaultRoutes, run } from '../../src/main/scan/windows'

// アドレスはすべて架空。MACは文書用に予約された 00-00-5E-00-53-xx を使う。

const ARP_JA = `
インターフェイス: 192.168.50.20 --- 0x5
  インターネット アドレス 物理アドレス           種類
  192.168.50.1          00-00-5e-00-53-01     動的
  192.168.50.30         00-00-5e-00-53-1e     動的
  192.168.50.255        ff-ff-ff-ff-ff-ff     静的
  224.0.0.251           01-00-5e-00-00-fb     静的
`
const ARP_EN = `
Interface: 192.168.50.20 --- 0x5
  Internet Address      Physical Address      Type
  192.168.50.1          00-00-5e-00-53-01     dynamic
  192.168.50.30         00-00-5e-00-53-1e     dynamic
  192.168.50.255        ff-ff-ff-ff-ff-ff     static
  224.0.0.251           01-00-5e-00-00-fb     static
`

const ROUTE_JA = `
IPv4 ルート テーブル
===========================================================================
アクティブ ルート:
ネットワーク宛先        ネットマスク          ゲートウェイ       インターフェイス  メトリック
          0.0.0.0          0.0.0.0     192.168.60.1    192.168.60.20     50
          0.0.0.0          0.0.0.0     192.168.50.1    192.168.50.20     25
          0.0.0.0          0.0.0.0        リンク上         10.9.0.2      5
===========================================================================
固定ルート:
  ネットワーク アドレス          ネットマスク  ゲートウェイ アドレス  メトリック
          0.0.0.0          0.0.0.0     192.168.70.1       1
`
const ROUTE_EN = ROUTE_JA.replace('リンク上', 'On-link')

/** 実際のコマンドはShift_JISなどで出力し、それをlatin1として読む。日本語は文字化けする。 */
const garbled = (text: string): string => Buffer.from(text, 'utf8').toString('latin1')

describe.each([
  ['日本語', ARP_JA],
  ['日本語(文字化け)', garbled(ARP_JA)],
  ['英語', ARP_EN]
])('arpの出力: %s', (_name, output) => {
  it('機器だけを取り出す', () => {
    expect(parseArpTable(output.replaceAll('\n', '\r\n'))).toEqual([
      { ip: '192.168.50.1', mac: '00:00:5E:00:53:01' },
      { ip: '192.168.50.30', mac: '00:00:5E:00:53:1E' }
    ])
  })
})

describe.each([
  ['日本語', ROUTE_JA],
  ['日本語(文字化け)', garbled(ROUTE_JA)],
  ['英語', ROUTE_EN]
])('routeの出力: %s', (_name, output) => {
  it('優先順に並べ、ゲートウェイのIPがない行と固定ルートを除く', () => {
    expect(parseDefaultRoutes(output.replaceAll('\n', '\r\n'))).toEqual([
      { gateway: '192.168.50.1', interfaceAddress: '192.168.50.20', metric: 25 },
      { gateway: '192.168.60.1', interfaceAddress: '192.168.60.20', metric: 50 }
    ])
  })
})

describe('pingの出力', () => {
  it.each([
    ['日本語の応答', '192.168.50.1 からの応答: バイト数 =32 時間 <1ms TTL=64', true],
    ['英語の応答', 'Reply from 192.168.50.1: bytes=32 time<1ms TTL=64', true],
    ['日本語の到達不能', '192.168.50.20 からの応答: 宛先ホストに到達できません。', false],
    ['英語の到達不能', 'Reply from 192.168.50.20: Destination host unreachable.', false],
    ['時間切れ', 'Request timed out.', false],
    ['空', '', false]
  ])('%s', (_name, output, expected) => {
    expect(isPingReply(output)).toBe(expected)
  })
})

describe.runIf(process.platform === 'win32')('Windowsのコマンドの実行', () => {
  it('時間切れで止めたら、途中までの出力を使わずに失敗とする', async () => {
    await expect(run('ping.exe', ['-n', '20', '127.0.0.1'], 300)).rejects.toThrow()
  })

  it('応答がなくて失敗したときは、出力を返す', async () => {
    expect(await run('ping.exe', ['-n', '1', '-w', '1', '-l', '99999', '127.0.0.1'], 5000)).toBeTruthy()
  })

  it('ないコマンドは失敗する', async () => {
    await expect(run('rigorama-none.exe', [], 300)).rejects.toThrow('ENOENT')
  })

  it('打ち切られたら、動いているコマンドを待たずに失敗とする', async () => {
    const stop = new AbortController()
    const running = run('ping.exe', ['-n', '20', '127.0.0.1'], 20_000, stop.signal)
    setTimeout(() => stop.abort(), 100)
    await expect(running).rejects.toThrow('abort')
  })
})

describe('壊れた出力', () => {
  it('何も取り出さない', () => {
    expect(parseArpTable('')).toEqual([])
    expect(parseArpTable('  999.1.1.1  00-00-5e-00-53-01  動的')).toEqual([])
    expect(parseDefaultRoutes('')).toEqual([])
  })
})

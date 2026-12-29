import { describe, expect, it } from 'vitest'
import { identify, type Clues } from '../../src/main/scan/identify'
import type { ScanTarget } from '../../src/main/scan/interfaces'
import { mergeFindings, type Findings } from '../../src/main/scan/merge'
import type { FoundBy } from '../../src/shared/scan-result'

const clues = (overrides: Partial<Clues> = {}): Clues => ({
  isGateway: false,
  isSelf: false,
  vendor: null,
  hostnames: [],
  services: [],
  upnp: [],
  fileServer: false,
  ...overrides
})
const service = (type: string, txt: Record<string, string> = {}) => ({ type, instance: null, txt })

describe('種類の推定', () => {
  it('根拠がなければ不明とする', () => {
    expect(identify(clues())).toEqual({ kind: 'unknown', confidence: null, evidence: [] })
    expect(identify(clues({ vendor: 'Example Inc.', hostnames: ['abc'] })).kind).toBe('unknown')
  })

  it.each<[string, Partial<Clues>, string, string]>([
    ['ゲートウェイ', { isGateway: true, vendor: 'Synology' }, 'router', 'high'],
    ['自分', { isSelf: true }, 'pc', 'high'],
    ['印刷の機能', { services: [service('_pdl-datastream._tcp')] }, 'printer', 'high'],
    ['HomeKitのカメラ', { services: [service('_hap._tcp', { ci: '17' })] }, 'camera', 'high'],
    ['分類の分からないHomeKit', { services: [service('_hap._tcp')] }, 'appliance', 'low'],
    ['HomeKitの照明', { services: [service('_hap._tcp', { ci: '5' })] }, 'appliance', 'high'],
    // オブジェクトがもともと持つ名前を送られても、知らない番号として扱う
    ['おかしな分類', { services: [service('_hap._tcp', { ci: 'constructor' })] }, 'appliance', 'high'],
    ['Apple TV', { services: [service('_airplay._tcp', { model: 'AppleTV14,1' })] }, 'tv', 'high'],
    ['映像つきのCast', { services: [service('_googlecast._tcp', { ca: '5' })] }, 'tv', 'medium'],
    ['詳細の届かないCast', { services: [service('_googlecast._tcp')] }, 'appliance', 'low'],
    ['音だけのCast', { services: [service('_googlecast._tcp', { ca: '4' })] }, 'appliance', 'medium'],
    ['ホスト名', { hostnames: ['Taro-no-iPhone'] }, 'phone', 'medium'],
    ['メーカーだけ', { vendor: 'Espressif Inc.' }, 'appliance', 'medium'],
    ['ノートPCの名前', { hostnames: ['LAPTOP-AB12CD'] }, 'laptop', 'medium'],
    ['途中に入ったノートPCの名前', { hostnames: ['work-laptop'], fileServer: true }, 'laptop', 'medium'],
    ['MacBook', { services: [service('_airplay._tcp', { model: 'MacBookPro18,3' })] }, 'laptop', 'high'],
    ['名前だけがMacBook', { hostnames: ['Taro-MacBook-Air'], services: [service('_airplay._tcp', { model: 'Mac14,2' })] }, 'laptop', 'medium'],
    ['MacBookでないMac', { services: [service('_airplay._tcp', { model: 'Mac14,3' })] }, 'pc', 'high'],
    ['デスクトップの名前', { hostnames: ['DESKTOP-AB12CD'] }, 'pc', 'medium'],
    ['ゲーム機の会社', { vendor: 'Nintendo Co.,Ltd' }, 'gameConsole', 'medium'],
    ['ゲーム機の名前', { hostnames: ['XBOX-1'] }, 'gameConsole', 'medium'],
    ['ノートPCの自分', { isSelf: true, hostnames: ['LAPTOP-AB12CD'] }, 'laptop', 'medium'],
    ['NASメーカーの共有', { vendor: 'BUFFALO.INC', fileServer: true }, 'server', 'medium'],
    ['ただの共有', { fileServer: true }, 'pc', 'low']
  ])('%s', (_name, overrides, kind, confidence) => {
    const result = identify(clues(overrides))
    expect(result).toMatchObject({ kind, confidence })
    expect(result.evidence.length).toBeGreaterThan(0)
  })

  it('ノートPCとパソコンの根拠は、食い違いと見なさない。ほかの種類とは食い違う', () => {
    const hostnames = ['DESKTOP-1', 'LAPTOP-1']
    expect(identify(clues({ hostnames }))).toMatchObject({ kind: 'laptop', confidence: 'medium' })
    expect(identify(clues({ hostnames, vendor: 'Synology' })).confidence).toBe('low')
  })

  it('Microsoft製というだけでは、ゲーム機ともノートPCとも決めない', () => {
    expect(identify(clues({ vendor: 'Microsoft Corporation' })).kind).toBe('unknown')
  })

  it('メディアサーバーの機能だけでは、種類を決めない', () => {
    const deviceType = 'urn:schemas-upnp-org:device:MediaServer:1'
    const upnp = { deviceType, friendlyName: null, manufacturer: null, modelName: null }
    expect(identify(clues({ upnp: [upnp] })).kind).toBe('unknown')
    expect(identify(clues({ upnp: [{ ...upnp, modelName: 'WG1234HP' }] }))).toMatchObject({
      kind: 'accessPoint',
      confidence: 'medium'
    })
  })

  it('確かな根拠を優先し、同じ確かさで食い違えば確度を下げる', () => {
    expect(
      identify(clues({ services: [service('_uscan._tcp')], vendor: 'Synology' }))
    ).toMatchObject({ kind: 'printer', confidence: 'high' })
    expect(
      identify(clues({ hostnames: ['my-iphone'], vendor: 'Synology' }))
    ).toMatchObject({ kind: 'phone', confidence: 'low' })
  })
})

describe('突き合わせ', () => {
  const target: ScanTarget = {
    interfaceName: 'LAN',
    address: '192.168.50.20',
    mac: '00:00:5E:00:53:14',
    subnet: { base: 0xc0a83200, prefix: 24 },
    range: { base: 0xc0a83200, prefix: 24 },
    narrowed: false,
    gateway: '192.168.50.1'
  }
  const seen = (at: number, ...by: FoundBy[]) => ({ at, by: new Set(by) })
  const merge = (overrides: Partial<Findings>) =>
    mergeFindings(
      {
        target,
        ownIps: new Set([target.address]),
        sightings: new Map(),
        arp: [],
        mdns: new Map(),
        upnp: new Map(),
        netbios: new Map(),
        dnsNames: new Map(),
        ...overrides
      },
      () => 'Example Inc.'
    )

  it('MACが同じなら1台にまとめ、見つかった順に並べる', () => {
    const devices = merge({
      sightings: new Map([
        ['192.168.50.20', seen(0, 'self')],
        ['192.168.50.10', seen(3, 'ping', 'arp')],
        ['192.168.50.9', seen(2, 'arp')],
        ['192.168.50.1', seen(1, 'ping')]
      ]),
      arp: [
        { ip: '192.168.50.1', mac: '00:00:5E:00:53:01' },
        { ip: '192.168.50.9', mac: '00:00:5E:00:53:09' },
        { ip: '192.168.50.10', mac: '00:00:5E:00:53:09' }
      ]
    })
    expect(devices.map((d) => [d.id, d.ips, d.foundAt])).toEqual([
      ['self', ['192.168.50.20'], 0],
      ['00:00:5E:00:53:01', ['192.168.50.1'], 1],
      ['00:00:5E:00:53:09', ['192.168.50.9', '192.168.50.10'], 2]
    ])
    expect(devices.map((d) => d.kind)).toEqual(['pc', 'router', 'unknown'])
    expect(devices[2]!.foundBy.sort()).toEqual(['arp', 'ping'])
  })

  it('有線とWi-Fiの両方でつないでいても、自分は1台にまとめる', () => {
    const devices = merge({
      ownIps: new Set(['192.168.50.20', '192.168.50.11']),
      sightings: new Map([
        ['192.168.50.20', seen(0, 'self')],
        ['192.168.50.11', seen(1, 'ping')]
      ])
    })
    expect(devices).toHaveLength(1)
    expect(devices[0]).toMatchObject({
      id: 'self',
      mac: '00:00:5E:00:53:14',
      ips: ['192.168.50.20', '192.168.50.11'],
      isSelf: true
    })
  })

  it('MACが取れなければIPで区別する', () => {
    const [device] = merge({ sightings: new Map([['192.168.50.7', seen(1, 'mdns')]]) })
    expect(device).toMatchObject({ id: 'ip:192.168.50.7', mac: null, vendor: null })
  })

  it('名前を大量に名乗られても、ほどほどで打ち切る', () => {
    const ip = '192.168.50.7'
    const dnsNames = new Map([[ip, Array.from({ length: 999 }, (_, i) => `name-${i}`)]])
    const [device] = merge({ sightings: new Map([[ip, seen(1, 'arp')]]), dnsNames })
    expect(device!.hostnames).toHaveLength(32)
  })

  it('NetBIOSの名前は、ほかに名前がなければ使う', () => {
    const ip = '192.168.50.7'
    const sightings = new Map([[ip, seen(1, 'netbios')]])
    const netbios = new Map([[ip, { name: 'NAS-A', fileServer: true }]])
    expect(merge({ sightings, netbios })[0]).toMatchObject({ name: 'NAS-A', hostnames: ['NAS-A'] })
    const dnsNames = new Map([[ip, ['nas-a', 'storage']]])
    expect(merge({ sightings, netbios, dnsNames })[0]!.hostnames).toEqual(['nas-a', 'storage'])
  })

  it('ルーターの呼び名に、設定画面用のDNSの名前を使わない', () => {
    const ip = target.gateway!
    const sightings = new Map([[ip, seen(1, 'ping')]])
    const dnsNames = new Map([[ip, ['setup.lan']]])
    expect(merge({ sightings, dnsNames })[0]).toMatchObject({ name: null, hostnames: ['setup.lan'] })
    const netbios = new Map([[ip, { name: 'RT-A', fileServer: false }]])
    expect(merge({ sightings, dnsNames, netbios })[0]!.name).toBe('RT-A')
  })

  it('ランダムなMACに印を付ける', () => {
    const [device] = merge({
      sightings: new Map([['192.168.50.7', seen(1, 'arp')]]),
      arp: [{ ip: '192.168.50.7', mac: 'DA:A1:19:00:00:01' }]
    })
    expect(device!.randomMac).toBe(true)
  })

  it('人が付けた名前を、ホスト名より優先する', () => {
    const ip = '192.168.50.7'
    const [device] = merge({
      sightings: new Map([[ip, seen(1, 'mdns')]]),
      mdns: new Map([
        [ip, { hostnames: ['cast-1234'], services: [service('_googlecast._tcp', { fn: '居間', md: 'Chromecast' })] }]
      ]),
      dnsNames: new Map([[ip, ['CAST-1234', 'cast.lan']]])
    })
    expect(device).toMatchObject({
      name: '居間',
      model: 'Chromecast',
      hostnames: ['cast-1234', 'cast.lan'],
      kind: 'tv'
    })
  })
})

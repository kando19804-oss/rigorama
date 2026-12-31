import { hostname } from 'node:os'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ScanTarget } from '../../src/main/scan/interfaces'
import type { ArpEntry } from '../../src/main/scan/command'

/** 本物のネットワークには触れず、スキャン全体の進み方だけを確かめる。 */
const fake = vi.hoisted(() => ({
  arp: [] as (() => ArpEntry[] | null)[],
  /** pingに答える機器。 */
  alive: [] as string[],
  pinged: [] as string[],
  /** pingを送るたびに呼ぶ。 */
  onPing: (): void => {},
  pingSignal: null as AbortSignal | null,
  cancelled: 0,
  /** ping.exeを起動できないIP。 */
  broken: '',
  netbiosAsked: [] as string[],
  dnsServers: [] as string[],
  asked: [] as string[],
  /** 名前を尋ねるたびに呼ぶ。 */
  onAsk: (): void => {},
  usedServers: [] as string[],
  /** pingに答えないが、居る機器。 */
  present: [] as string[]
}))

vi.mock('../../src/main/scan/udp', () => ({
  openUdp: () => Promise.reject(new Error('試験では使わない'))
}))
vi.mock('../../src/main/scan/netbios', () => ({
  NetbiosClient: {
    open: async () => ({
      found: new Map(),
      ask: (ips: string[]) => void fake.netbiosAsked.push(...ips),
      findPresent: async (ips: string[]) => ips.filter((ip) => fake.present.includes(ip)),
      close: () => {}
    })
  }
}))
vi.mock('../../src/main/scan/commands', () => ({
  arpConfirmTime: 10_000,
  ping: (ip: string, _source: string, signal: AbortSignal) => {
    fake.pinged.push(ip)
    fake.pingSignal = signal
    fake.onPing()
    if (ip === fake.broken) return Promise.reject(new Error('起動できない'))
    return Promise.resolve(fake.alive.includes(ip))
  },
  readDefaultRoutes: () => Promise.resolve([]),
  readPortNames: () => Promise.resolve(new Map([['en0', 'Wi-Fi']])),
  // 用意した結果を順に返し、最後のものを繰り返す
  readArpTable: async () => (fake.arp.length > 1 ? fake.arp.shift()! : fake.arp[0]!)()
}))
// 返事を待つ時間は飛ばす
vi.mock('node:timers/promises', () => ({
  setTimeout: () => new Promise((resolve) => setImmediate(resolve))
}))
vi.mock('node:dns/promises', () => ({
  Resolver: class {
    getServers = (): string[] => fake.dnsServers
    setServers = (servers: string[]): void => void (fake.usedServers = servers)
    setLocalAddress = (): void => {}
    cancel = (): void => void fake.cancelled++
    resolvePtr = (name: string): Promise<string[]> => {
      fake.asked.push(name)
      fake.onAsk()
      return Promise.resolve(['phone.lan'])
    }
  }
}))

const { scan } = await import('../../src/main/scan/scan')

const target: ScanTarget = {
  interfaceName: 'LAN',
  address: '192.168.50.20',
  mac: '00:00:5E:00:53:14',
  subnet: { base: 0xc0a83200, prefix: 24 },
  range: { base: 0xc0a83210, prefix: 29 },
  narrowed: false,
  gateway: '192.168.50.1'
}
const phone: ArpEntry = { ip: '192.168.50.18', mac: '00:00:5E:00:53:12' }

describe('スキャン全体', () => {
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    fake.arp = [() => []]
    fake.alive = []
    fake.pinged = []
    fake.onPing = () => {}
    fake.broken = ''
    fake.netbiosAsked = []
    fake.dnsServers = []
    fake.asked = []
    fake.onAsk = () => {}
    fake.usedServers = []
    fake.present = []
  })

  it('いちど見えたMACは、後の読み取りで消えても失敗しても覚えている', async () => {
    const failed = (): never => {
      throw new Error('時間切れ')
    }
    fake.arp = [() => [], () => [phone], failed]
    const { devices } = await scan(target, () => null)
    expect(devices.map((d) => d.id)).toEqual(['self', phone.mac])
  })

  it('スキャンの前からARPテーブルにあるだけの機器は、確かめて消えたら入れない', async () => {
    fake.arp = [() => [phone], () => [phone], () => []]
    expect((await scan(target, () => null)).devices).toHaveLength(1)
    // 早く確かめられるように、先にpingを送る
    expect(fake.pinged[0]).toBe(phone.ip)
  })

  it('スキャンの前からARPテーブルにあり、最後まで残っているか、pingに答えれば入れる', async () => {
    fake.arp = [() => [phone]]
    const [, quiet] = (await scan(target, () => null)).devices
    expect(quiet).toMatchObject({ id: phone.mac, foundBy: ['arp'] })

    fake.alive = [phone.ip]
    fake.arp = [() => [phone], () => []]
    const [, answered] = (await scan(target, () => null)).devices
    expect(answered).toMatchObject({ id: phone.mac, foundBy: ['ping'] })
  })

  it('終わる直前に答えた機器も、MACを確かめてから出す', async () => {
    fake.alive = [phone.ip]
    fake.arp = [() => [], () => [], () => [], () => [phone]]
    const { devices } = await scan(target, () => null)
    expect(devices.map((d) => d.id)).toEqual(['self', phone.mac])
  })

  it('OSがMACアドレスを見せないときは、途中でもIPだけで知らせ、分からないことを1度だけ伝える', async () => {
    fake.alive = [phone.ip]
    fake.arp = [() => null]
    const { devices, warnings } = await scan(target, () => null)
    expect(devices.map(({ id, mac }) => [id, mac])).toEqual([['self', target.mac], [`ip:${phone.ip}`, null]])
    expect(warnings.filter((text) => text.includes('MACアドレス'))).toHaveLength(1)
    expect(fake.pinged.filter((ip) => ip === phone.ip)).toHaveLength(1) // MACを確かめるための、2度目のpingは送らない
  })

  it('OSがARPテーブルを見せないときは、pingに答えない機器も、送れたかどうかで見つけて、名前を尋ねる', async () => {
    fake.present = [phone.ip]
    fake.arp = [() => null]
    const { devices } = await scan(target, () => null)
    expect(devices.map(({ id, foundBy }) => [id, foundBy])).toEqual([['self', ['self']], [`ip:${phone.ip}`, ['arp']]])
    expect(fake.netbiosAsked).toContain(phone.ip)
  })

  it('ARPテーブルを見られるOSでは、送れたかどうかでは見つけたことにしない', async () => {
    fake.present = [phone.ip]
    expect((await scan(target, () => null)).devices).toHaveLength(1)
  })

  it('居るかどうかを確かめている途中の機器にも、名前を尋ねる', async () => {
    fake.arp = [() => [phone]]
    await scan(target, () => null)
    expect(fake.netbiosAsked).toContain(phone.ip)
  })

  it('pingの起動が1回失敗しても、残りを調べて、知らせは1つだけ出す', async () => {
    fake.broken = '192.168.50.17'
    fake.alive = ['192.168.50.22']
    const { devices, warnings } = await scan(target, () => null)
    expect(new Set(fake.pinged).size).toBe(6) // ルーターも含む
    expect(devices.map((d) => d.ips[0])).toContain('192.168.50.22')
    expect(warnings.filter((w) => w.startsWith('ping'))).toHaveLength(1)
  })

  it('絞った範囲の外にいるルーターも、pingで確かめる', async () => {
    fake.alive = [target.gateway!]
    const router = { ip: target.gateway!, mac: '00:00:5E:00:53:01' }
    fake.arp = [() => [router]]
    const { devices } = await scan(target, () => null)
    expect(devices[1]).toMatchObject({ id: router.mac, isGateway: true, foundBy: ['ping', 'arp'] })
  })

  it('範囲の外の機器は、ARPテーブルにあっても入れない', async () => {
    fake.arp = [() => [phone, { ip: '192.168.50.99', mac: '00:00:5E:00:53:63' }]]
    expect((await scan(target, () => null)).devices).toHaveLength(2)
  })

  it('名前は、スキャンするネットワークの中のDNSサーバーだけに尋ねる', async () => {
    fake.arp = [() => [phone]]
    fake.dnsServers = ['10.20.0.53', '192.168.50.1', '8.8.8.8']
    const { devices } = await scan(target, () => null)
    expect(fake.usedServers).toEqual(['192.168.50.1'])
    expect(devices.map((d) => d.hostnames)).toEqual([[hostname()], ['phone.lan']])
  })

  it('絞ってスキャンしていても、同じネットワークのDNSサーバーには尋ねる', async () => {
    fake.arp = [() => [phone]]
    fake.dnsServers = ['192.168.50.200']
    await scan(target, () => null)
    expect(fake.usedServers).toEqual(['192.168.50.200'])
  })

  it('打ち切られたら、残りの機器には送らず、途中経過も知らせない', async () => {
    const run = new AbortController()
    const wide = { ...target, range: { base: 0xc0a83200, prefix: 24 } }
    fake.arp = [() => [phone]]
    fake.onPing = () => {
      if (fake.pinged.length === 40) run.abort()
    }
    const onUpdate = vi.fn()
    await expect(scan(wide, () => null, onUpdate, run.signal)).rejects.toThrow('abort')
    const [pings, names] = [fake.pinged.length, fake.netbiosAsked.length]
    expect(pings).toBeLessThan(80)
    onUpdate.mockClear()
    await new Promise((resolve) => setTimeout(resolve, 400))
    expect([fake.pinged.length, fake.netbiosAsked.length]).toEqual([pings, names])
    expect(onUpdate).not.toHaveBeenCalled()
    expect(fake.asked).toEqual([])
    expect(fake.pingSignal).toBe(run.signal) // 動いているpingも止まる
  })

  it('名前を調べている途中に打ち切られたら、待っている問い合わせも取り消す', async () => {
    const run = new AbortController()
    fake.arp = [() => [phone]]
    fake.dnsServers = ['192.168.50.1']
    fake.cancelled = 0
    fake.onAsk = () => run.abort()
    await expect(scan(target, () => null, undefined, run.signal)).rejects.toThrow('abort')
    expect(fake.cancelled).toBe(1)
  })

  it('始める前に打ち切られていたら、何も送らない', async () => {
    await expect(scan(target, () => null, undefined, AbortSignal.abort())).rejects.toThrow('abort')
    expect(fake.pinged).toEqual([])
  })

  it('外のDNSサーバーしかなければ、名前を尋ねない', async () => {
    fake.arp = [() => [phone]]
    fake.dnsServers = ['10.20.0.53', '8.8.8.8']
    await scan(target, () => null)
    expect(fake.asked).toEqual([])
  })
})

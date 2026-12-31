import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'

// 画面の部品は、読み込まれたときに、どのOSかを決める。ほかのimportより先に、Macにしておく
vi.hoisted(() => void Object.assign(globalThis, { rigorama: { platform: 'mac' } }))

import { formatBytes, formatStorage } from '../src/renderer/src/bytes'
import { CityNames } from '../src/renderer/src/city/names'
import { SampleWalk } from '../src/renderer/src/city/sample'
import { backLimit, Crowd } from '../src/renderer/src/crowd'
import { hasNobody } from '../src/renderer/src/home-screen'
import { heatColor } from '../src/renderer/src/pc/heat'
import { LaptopView } from '../src/renderer/src/pc/laptop'
import { LivePc, powerText, readouts, SamplePc } from '../src/renderer/src/pc/model'
import { HomeSession } from '../src/renderer/src/session'
import { TankNames } from '../src/renderer/src/tank/names'
import { SampleProcesses } from '../src/renderer/src/tank/sample'
import type { CityUpdate } from '../src/shared/city'
import type { PcMetrics } from '../src/shared/pc'
import { emptySaved } from '../src/shared/saved'
import type { ScannedDevice } from '../src/shared/scan-result'
import { MAC_PAGE, wordingFor } from '../src/shared/wording'

const metrics = (more: Partial<PcMetrics> = {}): PcMetrics => ({
  ...{ cpu: 20, cores: [20], memory: { used: 12 * 2 ** 30, total: 24 * 2 ** 30 }, disk: 5, gpu: 60, cpuTemperature: 48 },
  ...{ gpuTemperature: null, gpuFan: null, gpuPower: null, fans: null },
  ...more
})
const live = (more: Partial<PcMetrics> = {}): LivePc => {
  const pc = new LivePc()
  pc.receive(metrics(more))
  pc.settle()
  return pc
}

describe('OSで変わる文', () => {
  const html = readFileSync(new URL('../src/renderer/index.html', import.meta.url), 'utf8')

  it('書き換える所が、すべて画面にある', () => {
    const places = [...Object.keys(MAC_PAGE.labels), ...Object.keys(MAC_PAGE.texts), ...Object.keys(MAC_PAGE.lists), ...MAC_PAGE.hidden]
    for (const place of places) expect(html, place).toContain(`id="${place.slice(1)}"`)
  })

  it('Macの文にWindowsの言葉が、Windowsの文にMacの言葉が混ざらない', () => {
    const page = JSON.stringify([MAC_PAGE.labels, MAC_PAGE.texts, MAC_PAGE.lists, MAC_PAGE.permission])
    expect(JSON.stringify(wordingFor('mac')) + page).not.toMatch(/Windows|PC|画面右下|右クリック/)
    expect(JSON.stringify(wordingFor('windows'))).not.toMatch(/Mac|macOS|メニューバー/)
  })

  it('Windowsの文は、画面に最初から書いてあるものと同じ', () => {
    expect(html).toContain(`<span id="auto-start-name">${wordingFor('windows').autoStart}</span>`)
  })
})

describe('容量の書き方', () => {
  it('ディスクはFinderと同じ1000倍ごと、メモリは1024倍ごと', () => {
    expect(formatStorage(994_610_155_520)).toBe('994 GB')
    expect(formatStorage(2_000_000_000_000)).toBe('2.00 TB')
    expect(formatBytes(994_610_155_520)).toBe('926 GB')
  })
})

describe('許可がないときの案内', () => {
  const [self, router, printer] = [[true, false], [false, true], [false, false]].map(([isSelf, isGateway]) => ({ isSelf: isSelf!, isGateway: isGateway! }))

  it('自分とルーターのほかに見つからなければ出す', () => {
    expect(hasNobody([self!])).toBe(true)
    expect(hasNobody([self!, router!])).toBe(true)
    expect(hasNobody([self!, router!, printer!])).toBe(false)
  })
})

describe('IPアドレスが変わった機器', () => {
  it('調べ終わると、直した名前と、前の席に戻る。途中では付け替えない', () => {
    const device = (address: string, ...hostnames: string[]): ScannedDevice => ({
      ...{ id: `ip:${address}`, ips: [address], mac: null, randomMac: false, vendor: null, name: null, hostnames },
      ...{ manufacturer: null, model: null, kind: 'phone', confidence: 'low', evidence: [], isGateway: false, isSelf: false },
      ...{ foundBy: ['ping'], foundAt: 1 }
    })
    const target = { id: 't', interfaceName: 'Wi-Fi', subnet: '10.0.0.0/24', range: '10.0.0.0/24', narrowed: false, gateway: null }
    let stored = emptySaved()
    const scan = (...devices: ScannedDevice[]): HomeSession => {
      const session = new HomeSession(target, stored, (_key, saved) => void (stored = saved), () => 1)
      session.progress(devices.map((d) => ({ ...d, hostnames: [] })))
      session.finish(devices)
      return session
    }
    const others = [device('10.0.0.6'), device('10.0.0.7'), device('10.0.0.8')]
    scan(device('10.0.0.5', 'dads-phone.local'), ...others).edit('ip:10.0.0.5', { name: '父のスマホ' })
    const seat = stored.seats['ip:10.0.0.5']
    expect(seat).toBeDefined()

    const moved = scan(...others, device('10.0.0.20', 'dads-phone.local'), device('10.0.0.5', 'guest.local'))
    const nameOf = (id: string) => moved.model.nodes.find((n) => n.device.id === id)!.device.name
    expect(nameOf('ip:10.0.0.20')).toBe('父のスマホ')
    expect(nameOf('ip:10.0.0.5')).not.toBe('父のスマホ')
    expect(stored.seats['ip:10.0.0.20']).toEqual(seat)
  })
})

describe('Macの値', () => {
  it('温度はチップのものとして出し、GPUの温度とは書かない', () => {
    expect(readouts(live()).map((r) => r.note)).toEqual(['チップの温度 48℃', 'CPUと同じチップ', '24GB中', '読み書きの忙しさ'])
    expect(readouts(live({ cpuTemperature: null }))[0]!.note).toBe('チップの温度: 取得できません')
    expect(readouts(live({ cpuTemperature: null }), true)[0]!.note).toBe('') // 壁紙では書かない
    expect(powerText(live())).toBe('')
  })

  it('模型の色は、温度が読めればチップの温度、読めなければ忙しいほうの使用率で決める', () => {
    expect(live().color).toEqual(heatColor(48))
    expect([live().cpuLevel, live().gpuLevel]).toEqual([48, 48])
    expect(live({ cpuTemperature: null }).cpuLevel).toBeCloseTo(30 + 60 * 0.55)
    expect(live({ cpuTemperature: null, cpu: null, gpu: null }).cpuLevel).toBeNull()
  })

  it('見本にも、読めない値は出さない', () => {
    const pc = new SamplePc()
    pc.setMode('render')
    pc.settle()
    expect(pc.values).toMatchObject({ gpuTemperature: null, power: null, memoryTotalGb: 24 })
    expect(pc.values.cpuTemperature).toBeGreaterThan(85)
  })
})

describe('ノート型の模型', () => {
  afterEach(() => vi.unstubAllGlobals())

  /** 書いた文字と、線を引いた場所。bodyは、名札と、その線を除いた分。 */
  function draw(pc: LivePc | SamplePc, { width = 1280, height = 800, left = 208, right = 310, still = false } = {}) {
    const texts: string[] = []
    const points: [number, number][] = []
    let labelsAt = 0
    const g = new Proxy({ globalAlpha: 1 } as Record<string, unknown>, {
      get: (target, key: string) => {
        if (key in target) return target[key]
        if (key === 'measureText') return () => ({ width: 40 })
        if (key.startsWith('create')) return () => ({ addColorStop() {} })
        if (key === 'fillText') return (text: string) => {
          texts.push(text)
          if (text === 'CPU') labelsAt = points.length - 2 // 名札は最後に描き、線を引いてから文字を書く
        }
        if (key === 'moveTo' || key === 'lineTo') return (x: number, y: number) => points.push([x, y])
        return () => {}
      }
    })
    const canvas = { getContext: () => g } as unknown as HTMLCanvasElement
    vi.stubGlobal('document', { createElement: () => canvas })
    const view = new LaptopView(canvas)
    view.resize(width, height, 1, { top: 84, bottom: 149, right })
    view.camera.setLeft(left)
    view.draw(pc, 1, still)
    return { texts, points, body: points.slice(0, labelsAt) }
  }

  it('チップの上に温度を書き、読めなければ、CPUの使用率にする', () => {
    expect(draw(live()).texts[0]).toBe('48°')
    expect(draw(live({ cpuTemperature: null })).texts[0]).toBe('20%')
    expect(draw(live({ cpuTemperature: null, cpu: null })).texts[0]).toBe('—')
  })

  it('最初の値を待つ間も、値がどれも読めなくても描ける', () => {
    expect(draw(new LivePc()).points.length).toBeGreaterThan(500)
    expect(draw(live({ cpu: null, gpu: null, memory: null, disk: null, cpuTemperature: null }), { still: true }).points.length).toBeGreaterThan(500)
  })

  /** 窓の大きさと、左のメニューの幅、右の欄の幅。 */
  const SIZES = [[1280, 800, 208, 310], [1087, 768, 208, 310], [900, 700, 208, 310], [1920, 1080, 208, 310], [480, 560, 0, 0]] as const

  it.each(SIZES)('揺れている間、模型がメニュー、右の欄、見出し、下の数字に重ならない(%s×%s)', (width, height, left, right) => {
    const pc = live({ cpuTemperature: 60 })
    for (let i = 0; i < 24; i++) {
      pc.clock += 1
      const { body, points } = draw(pc, { width, height, left, right })
      const xs = body.map(([x]) => x)
      expect(Math.min(...xs)).toBeGreaterThanOrEqual(left)
      expect(Math.max(...xs)).toBeLessThanOrEqual(width - right)
      expect(Math.min(...body.map(([, y]) => y))).toBeGreaterThanOrEqual(84)
      expect(Math.max(...body.map(([, y]) => y))).toBeLessThanOrEqual(height - 149)
      expect(Math.max(...points.map(([, y]) => y))).toBeLessThanOrEqual(height - 149 + 6) // 名札の線
    }
  })
})

describe('裏方が多すぎるとき', () => {
  const back = (key: string, size: number, alarm = 0) => [key, { key, size, alarm }] as const
  const open = (most: number) => new Crowd<{ key: string; size: number; alarm: number }>(most, ({ size }) => size)
  const keys = (list: { key: string }[]): string => list.map(({ key }) => key).join('')

  it('減らすのは、Macの壁紙だけ', () => {
    expect([backLimit(true), backLimit(false)]).toEqual([150, Infinity])
  })

  it('大きいものから上限まで選び、大きさが変わっても替えない。いなくなったら、その分だけ足す', () => {
    const crowd = open(2)
    expect(keys(crowd.pick(new Map([back('a', 1), back('b', 3), back('c', 2)])))).toBe('bc')
    expect(keys(crowd.pick(new Map([back('a', 9), back('b', 3), back('c', 2)])))).toBe('bc')
    expect(keys(crowd.pick(new Map([back('a', 9), back('c', 2), back('d', 1)])))).toBe('ac')
  })

  it('知らせることのあるものは、上限を超えても描く。上限より少なければ、すべて描く', () => {
    expect(keys(open(1).pick(new Map([back('a', 1, 0.4), back('b', 3)])))).toBe('ab')
    expect(keys(open(Infinity).pick(new Map([back('a', 1), back('b', 3)])))).toBe('ab')
  })
})

describe('Macの見本', () => {
  it.each([['内蔵ディスク', 994 - 657], ['写真の控え', 2000 - 971]])('「%s」の街は、使用量のほとんどを数えて終わる', (name, gigabytes) => {
    const used = gigabytes * 1e9
    const walk = new SampleWalk(name, used, 1)
    let last: CityUpdate | null = null
    for (let i = 0; i < 40 * 60 && last?.state !== 'done'; i++) last = walk.step(1 / 60) ?? last
    expect(last!.state).toBe('done')
    expect(last!.size).toBeLessThan(used)
    expect(last!.size).toBeGreaterThan(used * 0.9)
  })

  it('大きなアプリも1棟のままで、macOSは大きさだけの街区になる', () => {
    const { blocks, buildings } = new SampleWalk('内蔵ディスク', 337e9, 1).step(0, true)!
    expect(blocks[0]!.name).toBe('macOS')
    expect(buildings.find((b) => b.name === 'macOS')).toMatchObject({ files: 0, size: 26e9 })
    expect(buildings.some((b) => b.name === 'Dev Tools.app')).toBe(true)
  })

  it('アプリは1匹ずつで、ブラウザーをたくさん開いても、1匹のまま大きくなる。場面を戻すと元に戻る', () => {
    const sample = new SampleProcesses()
    const browser = () => sample.next().processes!.filter((p) => p.name === 'webfox')
    const [usual] = browser()
    sample.setScene('tabs')
    for (let i = 0; i < 8; i++) sample.next()
    const many = browser()
    expect(many).toHaveLength(1)
    expect(many[0]!.memory).toBeGreaterThan(usual!.memory + 42 * 60 * 2 ** 20)
    sample.setScene('idle')
    expect(browser()[0]!.memory).toBeCloseTo(usual!.memory, -3)
  })

  it('Windowsの名前は出てこない', () => {
    const names = new SampleProcesses().next().processes!.map((p) => p.name).join()
    expect(names).not.toMatch(/svchost|dwm|explorer|conhost/)
  })
})

describe('名前を隠す', () => {
  it('macOSの裏方と、どのMacにもあるフォルダーだけを残す', () => {
    const tank = new TankNames()
    const city = new CityNames()
    tank.masked = city.masked = true
    expect([tank.hides('WindowServer'), tank.hides('Codepad')]).toEqual([false, true])
    expect([city.hides('Applications'), city.hides('旅の記録')]).toEqual([false, true])
  })

  it('本人が付けたディスクの名前も隠す', () => {
    const city = new CityNames()
    expect(city.drive('家族の写真')).toBe('家族の写真')
    city.masked = true
    expect(city.drive('家族の写真')).toBe('ディスク')
  })
})

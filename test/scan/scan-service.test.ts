import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { Consent } from '../../src/main/consent'
import { ScanService } from '../../src/main/scan-service'
import type { ScanTarget } from '../../src/main/scan/interfaces'
import type { ScanResult } from '../../src/shared/scan-result'

const target: ScanTarget = {
  interfaceName: 'LAN',
  address: '192.168.50.20',
  mac: null,
  subnet: { base: 0xc0a83200, prefix: 24 },
  range: { base: 0xc0a83200, prefix: 24 },
  narrowed: false,
  gateway: null
}
const result = { devices: [] } as unknown as ScanResult

function setUp({ consented = true, targets = [target] } = {}) {
  const scan = vi.fn(
    async (_target: ScanTarget, _onUpdate: unknown, _signal: AbortSignal) => result
  )
  const service = new ScanService({
    hasConsent: async () => consented,
    findTargets: async () => targets,
    scan
  })
  return { scan, service }
}

describe('スキャンの受付', () => {
  it('選んだネットワークをスキャンする', async () => {
    const { scan, service } = setUp()
    const [summary] = await service.listTargets()
    expect(summary).toMatchObject({ interfaceName: 'LAN', range: '192.168.50.0/24' })
    expect(await service.start(summary!.id, () => {})).toBe(result)
    expect(scan).toHaveBeenCalledOnce()
  })

  it('人に分かる名前を、始めるときに調べられなくても、同じネットワークとして始める', async () => {
    const targets: ScanTarget[] = [{ ...target, interfaceName: 'en0', portName: 'Wi-Fi' }]
    const { scan, service } = setUp({ targets })
    const [summary] = await service.listTargets()
    expect(summary!.interfaceName).toBe('Wi-Fi')
    delete targets[0]!.portName
    await service.start(summary!.id, () => {})
    expect(scan).toHaveBeenCalledOnce()
  })

  it('同意の前には始めない', async () => {
    const { scan, service } = setUp({ consented: false })
    const [summary] = await service.listTargets()
    await expect(service.start(summary!.id, () => {})).rejects.toThrow('同意')
    expect(scan).not.toHaveBeenCalled()
  })

  it.each(['8.8.8.0/24', 'LAN 192.168.50.20 10.0.0.0/8', '', null, { id: 'LAN' }])(
    '一覧にない指定(%j)は断る',
    async (id) => {
      const { scan, service } = setUp()
      await expect(service.start(id, () => {})).rejects.toThrow('つながっていない')
      expect(scan).not.toHaveBeenCalled()
    }
  )

  it('別の家で同じIPになっていたら、前の家のものとしては始めない', async () => {
    const targets = [{ ...target, gateway: '192.168.50.1' }]
    const { scan, service } = setUp({ targets })
    const [summary] = await service.listTargets()
    targets[0]!.gateway = '192.168.50.254'
    await expect(service.start(summary!.id, () => {})).rejects.toThrow('つながっていない')
    expect(scan).not.toHaveBeenCalled()
  })

  it('同時に2つは動かさず、失敗した後もやり直せる', async () => {
    const { scan, service } = setUp()
    const { id } = (await service.listTargets())[0]!
    scan.mockRejectedValueOnce(new Error('切断'))
    const first = service.start(id, () => {})
    await expect(service.start(id, () => {})).rejects.toThrow('すでに')
    await expect(first).rejects.toThrow('切断')
    expect(await service.start(id, () => {})).toBe(result)
  })

  it('打ち切ったら、終わるのを待たずに次を始められる', async () => {
    const { scan, service } = setUp()
    const { id } = (await service.listTargets())[0]!
    const signals: AbortSignal[] = []
    let finishFirst = (): void => {}
    scan.mockImplementationOnce((_target, _onUpdate, signal) => {
      signals.push(signal)
      return new Promise((resolve) => (finishFirst = () => resolve(result)))
    })
    const first = service.start(id, () => {})
    await vi.waitFor(() => expect(signals).toHaveLength(1))
    service.cancel()
    expect(signals[0]!.aborted).toBe(true)

    let finishSecond = (): void => {}
    scan.mockImplementationOnce(
      () => new Promise((resolve) => (finishSecond = () => resolve(result)))
    )
    const second = service.start(id, () => {})
    finishFirst()
    await first
    // 前の後片付けが終わっても、今のスキャンは動いていると分かる
    await expect(service.start(id, () => {})).rejects.toThrow('すでに')
    await vi.waitFor(() => expect(scan).toHaveBeenCalledTimes(2))
    finishSecond()
    await second
  })

  it('相手を確かめている間に打ち切ったら、何も送らない', async () => {
    const { scan, service } = setUp()
    const { id } = (await service.listTargets())[0]!
    const started = service.start(id, () => {})
    service.cancel()
    await expect(started).rejects.toThrow('abort')
    expect(scan).not.toHaveBeenCalled()
    service.cancel() // 動いていなければ、何もしない
  })
})

describe('同意の記録', () => {
  let dir: string
  beforeAll(async () => void (dir = await mkdtemp(join(tmpdir(), 'rigorama-test-'))))
  afterAll(() => rm(dir, { recursive: true }))

  it('同意すると残り、壊れていれば同意していないものとする', async () => {
    const file = join(dir, 'nested', 'consent.json')
    const consent = new Consent(file)
    expect(await consent.given()).toBe(false)
    await consent.give()
    expect(await new Consent(file).given()).toBe(true)
    await writeFile(file, '{壊れたデータ')
    expect(await consent.given()).toBe(false)
  })
})

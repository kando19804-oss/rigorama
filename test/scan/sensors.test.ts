import { connect, type Socket } from 'node:net'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { parseReading, SensorHelper, type Launch } from '../../src/main/pc/sensors'

const fan = (id: number, rpm: unknown, name = `Fan #${id}`) => ({ id: `/fan/${id}`, name, rpm })
const line = (cpu: unknown, fans: unknown): string => JSON.stringify({ cpu, fans })
const LINE = line(48.5, [fan(1, 746.2), fan(2, 0), fan(3, 1218)]) + '\n'
const reading = {
  cpuTemperature: 48.5,
  fans: [
    { id: '/fan/1', name: '端子1', rpm: 746.2 },
    { id: '/fan/2', name: '端子2', rpm: 0 },
    { id: '/fan/3', name: '端子3', rpm: 1218 }
  ]
}

describe('補助プログラムから届く値の検査', () => {
  it('決まった形だけを受け取る', () => {
    expect(parseReading(LINE)).toEqual(reading)
    expect(parseReading(line(null, []))).toEqual({ cpuTemperature: null, fans: [] })
  })

  it('端子の名前が分かれば、そのまま使う。目に見えない文字は取り除く', () => {
    const nameOf = (name: string) => parseReading(line(40, [fan(1, 900, name)]))?.fans[0]!.name
    expect(nameOf('CPU Fan')).toBe('CPU Fan')
    expect(nameOf('CPU\u202e Fan\u0000')).toBe('CPU Fan')
    expect(nameOf('\u202e')).toBeUndefined()
  })

  it('ありえないほど遅い値は、止まっていると見なす', () => {
    expect(parseReading(line(40, [fan(1, 4)]))!.fans[0]!.rpm).toBe(0)
  })

  it('ファンの1つがおかしな値でも、温度とほかのファンは使う', () => {
    const fans = [fan(9, -1), fan(1, 746.2), fan(8, 675000), fan(2, 0), fan(3, 1218)]
    expect(parseReading(line(48.5, fans))).toEqual(reading)
  })

  it('端子がいちばん多くても、1行に収まる', () => {
    const fans = Array.from({ length: 32 }, (_, i) => ({
      id: `/lpc/chip-name/0/fan/${i}`,
      name: `System Fan #${i} / Pump`,
      rpm: 12345.6
    }))
    expect(parseReading(line(48.5, fans))!.fans).toHaveLength(32)
  })

  it.each([
    '',
    'null',
    '{',
    '{"cpu":48}',
    line('48', []),
    line(999, []),
    line(48, [1]),
    line(48, [fan(1, '1')]),
    line(48, [{ id: '', name: 'a', rpm: 1 }]),
    line(48, [{ id: 'a', rpm: 1 }]),
    line(48, [{ id: 'a', name: 'x'.repeat(201), rpm: 1 }]),
    line(48, { length: 0 }),
    line(48, Array(33).fill(fan(1, 1))),
    ' '.repeat(6000)
  ])('%jは捨てる', (text) => expect(parseReading(text)).toBeNull())
})

describe('温度の読み取り', () => {
  let helper: SensorHelper | undefined
  const sockets: Socket[] = []
  const onLost = vi.fn()
  afterEach(() => {
    helper?.stop()
    for (const s of sockets.splice(0)) s.destroy()
    onLost.mockClear()
  })
  const open = (pipe: string): Promise<Socket> =>
    new Promise((resolve, reject) => {
      const socket = connect(`\\\\.\\pipe\\${pipe}`, () => resolve(socket))
      socket.on('error', reject)
      sockets.push(socket)
    })
  const create = (launch: Launch): SensorHelper => (helper = new SensorHelper(launch, onLost, 200))

  it('最初の値が届いたら始まり、止めると値もなくなる', async () => {
    const sensors = create(async (pipe) => {
      expect(pipe).toMatch(/^rigorama-[0-9a-f]{32}$/)
      ;(await open(pipe)).write(LINE)
      return 0
    })
    expect(await sensors.start()).toBe('running')
    expect(sensors.read()).toEqual(reading)
    const closed = new Promise((resolve) => sockets[0]!.once('close', resolve))
    sensors.stop()
    expect(sensors.read()).toBeNull()
    await closed // 相手から見ても切れているので、補助プログラムは終われる
    expect(onLost).not.toHaveBeenCalled()
  })

  it.each([
    [3, 'no-driver'],
    [4, 'denied'],
    [1, 'failed'],
    [99, 'failed']
  ])('終了コード%iは%s。後でやり直せる', async (code, status) => {
    const sensors = create(async () => code)
    expect(await sensors.start()).toBe(status)
    expect(await sensors.start()).toBe(status)
    expect(sensors.read()).toBeNull()
  })

  it('許可されても値が届かなければ、失敗にする', async () => {
    expect(await create(async () => 0).start()).toBe('failed')
    const garbage = create(async (pipe) => {
      ;(await open(pipe)).write('でたらめ\n')
      return 0
    })
    expect(await garbage.start()).toBe('failed')
  })

  it('起動した補助プログラムが値を送らずに終わったら、時間切れを待たない', async () => {
    helper = new SensorHelper(async (pipe) => {
      const socket = await open(pipe)
      setTimeout(() => socket.destroy(), 50)
      return 0
    }, onLost)
    expect(await helper.start()).toBe('failed')
    expect(onLost).not.toHaveBeenCalled()
  })

  it('黙った接続で埋められても、後から来た補助プログラムの値を受け取る', async () => {
    const sensors = create(async (pipe) => {
      for (let i = 0; i < 40; i++) (await open(pipe)).on('error', () => {})
      ;(await open(pipe)).write(LINE)
      return 0
    })
    expect(await sensors.start()).toBe('running')
    expect(sensors.read()).toEqual(reading)
  })

  it('途中で切れたら知らせ、古い値は出さない', async () => {
    const sensors = create(async (pipe) => {
      ;(await open(pipe)).write(LINE)
      return 0
    })
    await sensors.start()
    sockets[0]!.destroy()
    await vi.waitFor(() => expect(onLost).toHaveBeenCalledOnce())
    expect(sensors.read()).toBeNull()
  })

  it('先に黙ってつながれても、正しい値を送ってきた相手を選ぶ', async () => {
    let closed: Promise<unknown> | undefined
    const sensors = create(async (pipe) => {
      const silent = await open(pipe)
      closed = new Promise((resolve) => silent.once('close', resolve))
      ;(await open(pipe)).write(LINE)
      return 0
    })
    expect(await sensors.start()).toBe('running')
    expect(sensors.read()).toEqual(reading)
    await closed
    expect(onLost).not.toHaveBeenCalled()
  })

  it('許可を待つ間に止めて始め直しても、後のほうは止まらない', async () => {
    const finish: ((code: number) => void)[] = []
    const pipes: string[] = []
    const sensors = create((pipe) => {
      pipes.push(pipe)
      return new Promise((resolve) => finish.push(resolve))
    })
    const first = sensors.start()
    await vi.waitFor(() => expect(pipes).toHaveLength(1))
    sensors.stop()
    const second = sensors.start()
    await vi.waitFor(() => expect(pipes).toHaveLength(2))
    finish[0]!(4)
    expect(await first).toBe('denied')
    ;(await open(pipes[1]!)).write(LINE)
    finish[1]!(0)
    expect(await second).toBe('running')
    expect(sensors.read()).toEqual(reading)
  })

  it('後から別のプログラムがつないできても、相手にしない', async () => {
    let name = ''
    const sensors = create(async (pipe) => {
      name = pipe
      ;(await open(pipe)).write(LINE)
      return 0
    })
    await sensors.start()
    const intruder = await open(name)
    const closed = new Promise((resolve) => intruder.once('close', resolve))
    intruder.on('error', () => {})
    intruder.write('{"cpu":120,"fans":[]}\n')
    await closed
    expect(sensors.read()).toEqual(reading)
  })
})

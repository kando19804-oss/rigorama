import { once } from 'node:events'
import { expect, it } from 'vitest'
import { openUdp } from '../../src/main/scan/udp'

it('打ち切られると、開いているソケットは自分で閉じ、もう送れない', async () => {
  const run = new AbortController()
  const socket = await openUdp('127.0.0.1', { signal: run.signal })
  const closed = once(socket, 'close')
  run.abort()
  await closed
  expect(() => socket.send('x', 9, '127.0.0.1')).toThrow()
})

it('開いている途中に打ち切られても、待ち続けない', async () => {
  const run = new AbortController()
  const opening = openUdp('127.0.0.1', { signal: run.signal })
  run.abort()
  await expect(opening).rejects.toThrow()
  await expect(openUdp('127.0.0.1', { signal: run.signal })).rejects.toThrow()
})

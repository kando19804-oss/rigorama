import { describe, expect, it } from 'vitest'
import { execute } from '../../src/main/scan/command'

/** どのOSにもあるコマンドとして、テストを動かしているNode.jsを使う。 */
const node = (script: string, timeout: number, signal?: AbortSignal): Promise<string> =>
  execute(process.execPath, ['-e', script], timeout, signal)
const WAIT = 'setTimeout(() => {}, 20_000)'

describe('コマンドの実行', () => {
  it('失敗として終わっても、出力を返す', async () => {
    expect(await node('process.stdout.write("no reply"); process.exitCode = 2', 5000)).toBe('no reply')
  })

  it('時間切れで止めたら、途中までの出力を使わずに失敗とする', async () => {
    await expect(node(`process.stdout.write("half"); ${WAIT}`, 300)).rejects.toThrow()
  })

  it('ないコマンドは失敗する', async () => {
    await expect(execute('/rigorama-none', [], 300)).rejects.toThrow('ENOENT')
  })

  it('打ち切られたら、動いているコマンドを待たずに失敗とする', async () => {
    const stop = new AbortController()
    const running = node(WAIT, 20_000, stop.signal)
    setTimeout(() => stop.abort(), 100)
    await expect(running).rejects.toThrow('abort')
  })
})

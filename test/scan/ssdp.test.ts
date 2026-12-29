import { createServer, type RequestListener, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, describe, expect, it } from 'vitest'
import {
  descriptionUrl,
  fetchDescription,
  parseDescription,
  parseSearchResponse
} from '../../src/main/scan/ssdp'

const XML = `<?xml version="1.0"?>
<root xmlns="urn:schemas-upnp-org:device-1-0"><device>
  <deviceType>urn:schemas-upnp-org:device:MediaRenderer:1</deviceType>
  <friendlyName>居間の &lt;TV&gt; &#x26; &#38;&amp;lt;</friendlyName>
  <manufacturer>Example\u202e Inc.\u0007</manufacturer>
  <deviceList><device><modelName>部品の型番</modelName></device></deviceList>
</device></root>`

describe('SSDPの応答', () => {
  it('LOCATIONを取り出す', () => {
    const text = 'HTTP/1.1 200 OK\r\nST: upnp:rootdevice\r\nLocation: http://192.168.50.7:80/d.xml\r\n\r\n'
    expect(parseSearchResponse(text)).toBe('http://192.168.50.7:80/d.xml')
    expect(parseSearchResponse('HTTP/1.1 200 OK\r\n\r\n')).toBe('')
    expect(parseSearchResponse('NOTIFY * HTTP/1.1\r\nLOCATION: http://192.168.50.7/\r\n')).toBeNull()
  })

  it.each([
    ['http://192.168.50.7:49152/desc.xml', true],
    ['http://192.168.50.8/desc.xml', false],
    ['http://example.com/desc.xml', false],
    ['http://192.168.50.7.example.com/', false],
    ['http://192.168.50.7@example.com/', false],
    ['http://user:pass@192.168.50.7/', false],
    ['https://192.168.50.7/', false],
    ['file:///C:/Windows/win.ini', false],
    ['', false]
  ])('192.168.50.7 が示した %s を取りに行くか: %s', (location, expected) => {
    expect(descriptionUrl(location, '192.168.50.7') !== null).toBe(expected)
  })
})

describe('説明XML', () => {
  it('本体の項目だけを読み、危ない文字を取り除く', () => {
    expect(parseDescription(XML)).toEqual({
      deviceType: 'urn:schemas-upnp-org:device:MediaRenderer:1',
      friendlyName: '居間の <TV> & &&lt;',
      manufacturer: 'Example Inc.',
      modelName: null
    })
  })

  it('XMLでなければnull', () => {
    expect(parseDescription('<html>404</html>')).toBeNull()
  })
})

describe('説明の取得', () => {
  let server: Server | undefined
  afterEach(() => {
    server?.closeAllConnections()
    server?.close()
  })
  const serve = async (handler: RequestListener): Promise<URL> => {
    server = createServer(handler)
    await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve))
    return new URL(`http://127.0.0.1:${(server.address() as AddressInfo).port}/`)
  }

  it('読み取れる', async () => {
    const url = await serve((_req, res) => res.end(XML))
    expect((await fetchDescription(url))?.manufacturer).toBe('Example Inc.')
  })

  it('大きすぎるものは捨てる', async () => {
    const url = await serve((_req, res) => res.end(XML + ' '.repeat(300 * 1024)))
    expect(await fetchDescription(url)).toBeNull()
  })

  it('転送には従わない', async () => {
    const paths: (string | undefined)[] = []
    const url = await serve((req, res) => {
      paths.push(req.url)
      res.writeHead(302, { location: '/other' }).end(XML)
    })
    expect(await fetchDescription(url)).toBeNull()
    expect(paths).toEqual(['/'])
  })

  it('別の通信方式に切り替えようとされても、すぐに終える', async () => {
    const url = await serve(() => {})
    let closed: Promise<unknown> | undefined
    server!.on('connection', (socket) => {
      closed = new Promise((resolve) => socket.once('close', resolve))
      socket.on('error', () => {})
      socket.write('HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: x\r\n\r\n')
    })
    expect(await fetchDescription(url)).toBeNull()
    await closed // 接続を残さない
  })

  it('返事が終わらなければ打ち切る', async () => {
    const url = await serve((_req, res) => void res.write('<root>'))
    expect(await fetchDescription(url, undefined, undefined, 100)).toBeNull()
  })
})

import { execFile } from 'node:child_process'
import { system32 } from '../system32'
import { parseIpv4 } from './ipv4'
import { formatMac } from './mac'

/**
 * Windowsの標準コマンドの実行と、出力の解析。
 * 見出しや説明は言語によって変わるので、数字とアドレスの並びだけを手がかりにする。
 */

const IP = String.raw`(\d{1,3}(?:\.\d{1,3}){3})`

/**
 * ping.exeなどは、応答がないだけでも失敗として終わるので、そのときの出力も返す。
 * signalで打ち切られたら、動いているコマンドもすぐに止める。
 */
export function run(
  command: string,
  args: string[],
  timeout: number,
  signal?: AbortSignal
): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(
      system32(command),
      args,
      { encoding: 'latin1', timeout, windowsHide: true, signal },
      (error, stdout) => {
        // 起動できなかったか、時間切れで止めた。途中までの出力は使わない
        if (error && (typeof error.code === 'string' || error.killed)) reject(error)
        else resolve(stdout)
      }
    )
  })
}

export interface ArpEntry {
  ip: string
  mac: string
}

export interface DefaultRoute {
  gateway: string
  interfaceAddress: string
  metric: number
}

export function parseArpTable(output: string): ArpEntry[] {
  const row = new RegExp(String.raw`^\s*${IP}\s+((?:[0-9a-f]{2}-){5}[0-9a-f]{2})\s`, 'i')
  return output.split(/\r?\n/).flatMap((line) => {
    const [, ip, rawMac] = row.exec(`${line} `) ?? []
    const mac = rawMac && formatMac(rawMac)
    return ip && parseIpv4(ip) !== null && mac ? [{ ip, mac }] : []
  })
}

export function parseDefaultRoutes(output: string): DefaultRoute[] {
  // 「固定ルート」の行はインターフェイスのIPがないので、この形に合わず除かれる
  const row = new RegExp(String.raw`^\s*0\.0\.0\.0\s+0\.0\.0\.0\s+${IP}\s+${IP}\s+(\d+)\s*$`)
  return output
    .split(/\r?\n/)
    .flatMap((line) => {
      const [, gateway, interfaceAddress, metric] = row.exec(line) ?? []
      return gateway && interfaceAddress
        ? [{ gateway, interfaceAddress, metric: Number(metric) }]
        : []
    })
    .sort((a, b) => a.metric - b.metric)
}

/** 「宛先に到達できません」も応答として数えられるので、TTLの有無で見分ける。 */
export const isPingReply = (output: string): boolean => /\bTTL=\d+/i.test(output)

/** 途中で接続が切れても、ほかのネットワークから送らないように、送り元のIPを決めておく。 */
export async function ping(ip: string, source: string, signal?: AbortSignal): Promise<boolean> {
  const args = ['-n', '1', '-w', '1000', '-S', source, ip]
  return isPingReply(await run('ping.exe', args, 5000, signal))
}

export async function readArpTable(interfaceAddress: string): Promise<ArpEntry[]> {
  return parseArpTable(await run('arp.exe', ['-a', '-N', interfaceAddress], 5000))
}

export async function readDefaultRoutes(): Promise<DefaultRoute[]> {
  return parseDefaultRoutes(await run('route.exe', ['print', '-4', '0.0.0.0'], 5000))
}

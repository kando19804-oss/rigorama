import { execFile } from 'node:child_process'

/**
 * OSの標準コマンドを、場所まで指定して動かす。シェルは通さない。
 * pingなどは、応答がないだけでも失敗として終わるので、そのときの出力も返す。
 * signalで打ち切られたら、動いているコマンドもすぐに止める。
 */
export function execute(
  path: string,
  args: string[],
  timeout: number,
  signal?: AbortSignal
): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(
      path,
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

/** 機器を探すのに使う、OSの標準コマンド。 */
export interface Commands {
  /**
   * もう居ない機器が、pingの後でARPテーブルから消えるまでの時間(ミリ秒)。
   * 待っても消えないOSでは0。
   */
  readonly arpConfirmTime: number
  /** 送り元のIPを決めて送る。 */
  ping(ip: string, source: string, signal?: AbortSignal): Promise<boolean>
  /** OSが、アプリに見せないことにしていればnull。 */
  readArpTable(interfaceAddress: string): Promise<ArpEntry[] | null>
  readDefaultRoutes(): Promise<DefaultRoute[]>
  /** つなぎ口の、人に分かる名前。Node.jsの返す名前が、そのまま分かるOSでは空。 */
  readPortNames(): Promise<ReadonlyMap<string, string>>
}

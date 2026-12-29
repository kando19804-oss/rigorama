import { statfs } from 'node:fs/promises'
import type { CityState, CityTotals } from '../../shared/city'
import { CityTally } from '../../shared/city-tally'
import { openWalkIo } from './io'
import { walk } from './walk'

// ドライブの走査だけを行う、別のプロセス。大量のファイルを調べても、保存やディスクの監視を待たせない。
// 終わるか、やめると、呼び出した側がプロセスごと終わらせる。

export interface WalkRequest {
  /** 例: C:\ */
  root: string
  /** 使用量(バイト)。 */
  used: number
}

export type WalkReport = CityTotals & { state: CityState }

/** 途中経過を送る間隔(ミリ秒)。 */
const REPORT_INTERVAL = 150

async function run({ root, used }: WalkRequest): Promise<void> {
  const tally = new CityTally(used)
  const report = (state: CityState): void =>
    process.parentPort.postMessage({ ...tally.read(state !== 'scanning'), state } satisfies WalkReport)
  const timer = setInterval(() => report('scanning'), REPORT_INTERVAL)
  const isThere = (): Promise<boolean> => statfs(root).then(() => true, () => false)
  let finished = true
  try {
    await walk(root, (await statfs(root)).bsize, tally, openWalkIo())
  } catch (error) {
    console.error('ドライブを調べられない:', error)
    finished = false
  }
  clearInterval(timer)
  // 途中で抜かれると、残りのフォルダーがすべて「消えた」ことになり、すぐに終わってしまう
  report(!(await isThere()) ? 'lost' : finished ? 'done' : 'failed')
}

process.parentPort.once('message', ({ data }) => void run(data as WalkRequest))

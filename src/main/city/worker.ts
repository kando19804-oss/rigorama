import { statfs } from 'node:fs/promises'
import type { CityState, CityTotals } from '../../shared/city'
import { WINDOWS_CITY, type CityRules } from '../../shared/city-genre'
import { MAC_CITY } from '../../shared/city-mac'
import { CityTally } from '../../shared/city-tally'
import { openMacWalkIo, readOtherVolumes } from '../mac/city'
import { openWalkIo } from './io'
import { openListing } from './listing'
import { walk, type WalkIo } from './walk'

// ドライブの走査だけを行う、別のプロセス。大量のファイルを調べても、保存やディスクの監視を待たせない。
// 終わるか、やめると、呼び出した側がプロセスごと終わらせる。

export interface WalkRequest {
  /** 例: C:\、/Volumes/Backup */
  root: string
  /** 使用量(バイト)。 */
  used: number
}

export type WalkReport = CityTotals & { state: CityState }

/** 走査のしかたの、OSごとに違う所。 */
interface Guide {
  rules: CityRules
  openIo(root: string): WalkIo
  /** 同じ空きを分け合う、ほかの場所。調べずに、大きさだけを出す。 */
  others(root: string): Promise<{ name: string; size: number }[]>
}

const guide: Guide =
  process.platform === 'darwin'
    ? { rules: MAC_CITY, openIo: openMacWalkIo, others: readOtherVolumes }
    : { rules: WINDOWS_CITY, openIo: () => openWalkIo(openListing()), others: async () => [] }

/** 途中経過を送る間隔(ミリ秒)。 */
const REPORT_INTERVAL = 150

async function run({ root, used }: WalkRequest): Promise<void> {
  const tally = new CityTally(used, guide.rules)
  const report = (state: CityState): void =>
    process.parentPort.postMessage({ ...tally.read(state !== 'scanning'), state } satisfies WalkReport)
  const timer = setInterval(() => report('scanning'), REPORT_INTERVAL)
  const isThere = (): Promise<boolean> => statfs(root).then(() => true, () => false)
  let finished = true
  try {
    for (const { name, size } of await guide.others(root)) tally.addSizedBlock(name, size)
    await walk(root, (await statfs(root)).bsize, tally, guide.openIo(root))
  } catch (error) {
    console.error('ドライブを調べられない:', error)
    finished = false
  }
  clearInterval(timer)
  // 途中で抜かれると、残りのフォルダーがすべて「消えた」ことになり、すぐに終わってしまう
  report(!(await isThere()) ? 'lost' : finished ? 'done' : 'failed')
}

process.parentPort.once('message', ({ data }) => void run(data as WalkRequest))

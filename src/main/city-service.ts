import type { CityStart, CityUpdate } from '../shared/city'
import type { DiskStatus, DiskVolume, MarkedDisk } from '../shared/disk'
import { bool } from '../shared/validate'
import type { WalkReport, WalkRequest } from './city/worker'

/** 走査のプロセスを始める。返した関数を呼ぶと、すぐに終わらせる。 */
export type LaunchWalk = (
  request: WalkRequest,
  onReport: (report: WalkReport) => void,
  onExit: () => void
) => () => void

interface Target extends DiskVolume {
  asleep: boolean
}

/** 差し替えたディスクを、前のものと取り違えないように、容量も含める。 */
const volumeId = (disk: number, { drive, total }: DiskVolume): string => `${disk} ${drive} ${total}`

/** 画面からの依頼を確かめてから、ドライブを走査する。画面側の表示だけに頼らず、ここで必ず断る。 */
export class CityService {
  /** 画面に出しているドライブ。ここにないものは調べない。 */
  private targets = new Map<string, Target>()
  private end: (() => void) | null = null
  private runs = 0

  constructor(
    private readonly launch: LaunchWalk,
    /** 今つながっている、このPCのドライブ名。 */
    private readonly localDrives: () => string[],
    /** ドライブの、走査を始める場所。 */
    private readonly rootOf: (drive: string) => string = (drive) => `${drive}\\`
  ) {}

  /** 画面に出すドライブに、街を見るときに渡す印を付ける。 */
  mark<T extends DiskStatus & { number: number }>(disks: readonly T[]): (T & MarkedDisk)[] {
    this.targets = new Map()
    return disks.map((disk) => ({
      ...disk,
      volumes: disk.volumes.map((volume) => {
        const id = volumeId(disk.number, volume)
        this.targets.set(id, { ...volume, asleep: disk.asleep })
        return { ...volume, id }
      })
    }))
  }

  /** 前の走査が残っていたら、止めてから始める。休止中のディスクは、wakeがtrueのときだけ起こす。 */
  start(id: unknown, wake: unknown, onUpdate: (update: CityUpdate) => void): CityStart {
    const mayWake = bool(wake, 'wake')
    const target = typeof id === 'string' ? this.targets.get(id) : undefined
    if (!target) throw new Error('選んだドライブがない')
    // 一覧を出した後で、同じ名前がネットワークドライブに替わっていることがある
    if (!this.localDrives().includes(target.drive)) throw new Error('選んだドライブがつながっていない')
    if (target.asleep && !mayWake) return { status: 'asleep' }
    this.stop()
    const run = ++this.runs
    const { drive, free, total } = target
    const used = Math.max(1, total - free)
    let last: WalkReport = { size: 0, files: 0, blocks: [], buildings: [], state: 'scanning' }
    const finish = (): void => {
      if (run === this.runs) this.stop()
    }
    const end = this.launch(
      { root: this.rootOf(drive), used },
      (report) => {
        if (run !== this.runs || !this.end) return // 止めた後に届いたもの
        last = report
        onUpdate({ ...report, run })
        if (report.state !== 'scanning') finish()
      },
      () => {
        if (run !== this.runs || !this.end) return
        onUpdate({ ...last, run, state: 'failed' })
        finish()
      }
    )
    this.end = end
    return { status: 'started', run, used, total }
  }

  /** 途中の走査をやめる。後片付けを待たずに、次を始められる。 */
  stop(): void {
    const { end } = this
    this.end = null
    end?.()
  }
}

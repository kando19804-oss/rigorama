import type { TargetSummary } from '../shared/ipc'
import type { ScannedDevice, ScanResult } from '../shared/scan-result'
import { portLabel, type ScanTarget } from './scan/interfaces'
import { formatRange } from './scan/ipv4'

interface Dependencies {
  hasConsent(): Promise<boolean>
  findTargets(): Promise<ScanTarget[]>
  scan(
    target: ScanTarget,
    onUpdate: (devices: ScannedDevice[]) => void,
    signal: AbortSignal
  ): Promise<ScanResult>
}

/** つなぎ口の名前は、調べられないこともあるportNameではなく、いつも同じinterfaceNameを使う。別の家で同じIPになっても見分けられるように、ルーターも含める。 */
const targetId = (t: ScanTarget): string =>
  [t.interfaceName, t.address, formatRange(t.subnet), t.gateway ?? '-'].join(' ')

/** 画面からの依頼を確かめてからスキャンする。画面側の表示だけに頼らず、ここで必ず断る。 */
export class ScanService {
  private running: AbortController | null = null

  constructor(private readonly deps: Dependencies) {}

  async listTargets(): Promise<TargetSummary[]> {
    return (await this.deps.findTargets()).map((t) => ({
      id: targetId(t),
      interfaceName: portLabel(t),
      subnet: formatRange(t.subnet),
      range: formatRange(t.range),
      narrowed: t.narrowed,
      gateway: t.gateway
    }))
  }

  async start(id: unknown, onUpdate: (devices: ScannedDevice[]) => void): Promise<ScanResult> {
    if (this.running) throw new Error('スキャンはすでに動いている')
    const run = new AbortController()
    this.running = run
    try {
      if (!(await this.deps.hasConsent())) throw new Error('同意がまだない')
      // 一覧を出した後に切断されたり、つなぎ替えられたりしていないかを確かめる
      const target = (await this.deps.findTargets()).find((t) => targetId(t) === id)
      if (!target) throw new Error('選んだネットワークにつながっていない')
      run.signal.throwIfAborted()
      return await this.deps.scan(target, onUpdate, run.signal)
    } finally {
      if (this.running === run) this.running = null // 打ち切られた後で、次が始まっていることがある
    }
  }

  /** 途中のスキャンを打ち切る。後片付けを待たずに、次を始められる。 */
  cancel(): void {
    this.running?.abort()
    this.running = null
  }
}

import { coreFoundation } from './core-foundation'
import { registry, type Entry } from './registry'

/** GPUを使っている口の1つ。1つのプロセスが、いくつも開くことがある。 */
export interface GpuClient {
  id: number
  pid: number
  /** これまでに使った時間(ナノ秒)。 */
  used: number
}

/** 「pid 123, 名前」の番号。名前は使わない。 */
export const pidIn = (creator: string | null): number | null => {
  const pid = /^pid (\d+),/.exec(creator ?? '')?.[1]
  return pid === undefined ? null : Number(pid)
}

/**
 * 前に読んだときから、GPUが使われていた時間の割合(0〜100)。skipの番号のプロセスは数えない。
 * beforeになかった口は、その間に開いたものなので、すべて数える。
 */
export function gpuShare(
  before: ReadonlyMap<number, number>,
  after: readonly GpuClient[],
  elapsed: number,
  skip: ReadonlySet<number>
): number | null {
  if (elapsed <= 0 || !after.length) return null
  const spent = after
    .filter(({ pid }) => !skip.has(pid))
    .reduce((sum, { id, used }) => sum + Math.max(0, used - (before.get(id) ?? 0)), 0)
  return Math.min(100, (spent / 1e6 / elapsed) * 100)
}

function readClients(): GpuClient[] {
  const { each, eachBelow, read, idOf } = registry()
  const cf = coreFoundation()
  const readClient = (client: Entry): GpuClient[] => {
    const pid = pidIn(read(client, 'IOUserClientCreator', cf.text))
    if (pid === null) return []
    const used = read(client, 'AppUsage', (list) =>
      cf.items(list).reduce<number>((sum, one) => sum + (cf.number(cf.get(one, 'accumulatedGPUTime')) ?? 0), 0)
    )
    return [{ id: idOf(client), pid, used }]
  }
  return each('IOAccelerator', (gpu) => eachBelow(gpu, readClient).flat()).flat()
}

/** ほかのアプリが使っている、GPUの割合を読む口。 */
export class GpuShare {
  private before: ReadonlyMap<number, number>
  private at = performance.now()

  constructor(private readonly clients: () => GpuClient[] = readClients) {
    this.before = this.look(clients())
  }

  read(skip: ReadonlySet<number>): number | null {
    const now = performance.now()
    const after = this.clients()
    const share = gpuShare(this.before, after, now - this.at, skip)
    this.before = this.look(after)
    this.at = now
    return share
  }

  close(): void {}

  private look(clients: readonly GpuClient[]): ReadonlyMap<number, number> {
    return new Map(clients.map(({ id, used }) => [id, used]))
  }
}

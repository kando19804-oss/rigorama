import type { MemoryUse } from '../../../shared/pc'
import type { ProcessUpdate } from '../../../shared/processes'
import type { WallScene } from '../../../shared/wallpaper'
import { element, watchSize } from '../dom'
import { PANEL_ROOM } from '../tank/list'
import { MISSED, TankModel } from '../tank/model'
import { TankNames } from '../tank/names'
import { TankSpace } from '../tank/space'
import { TankView } from '../tank/view'
import { rowsFor } from './fit'
import { WallList } from './list'

/** 壁紙の、プロセスの水槽。 */
export class WallTank {
  private readonly names = new TankNames()
  private readonly space = new TankSpace()
  private readonly view: TankView
  private readonly list = new WallList(this.names)
  private readonly checkRatio: () => void
  private readonly model: TankModel
  private cores = 1
  private memory: MemoryUse | null = null
  private run: number | null = null
  /** 最後に描いた時刻と、値が届いた時刻(ミリ秒)。まだなら-Infinity。 */
  private drawnAt = -Infinity
  private receivedAt = -Infinity

  constructor(private scene: WallScene) {
    const canvas = element<HTMLCanvasElement>('tank-scene')
    this.view = new TankView(canvas, this.space, this.names)
    this.checkRatio = watchSize(canvas, (width, height, ratio) => this.view.resize(width, height, ratio))
    this.model = new TankModel(this.space) // 魚は、水槽の広さが決まってから置く
    this.names.masked = scene.masked
  }

  update(scene: WallScene): void {
    this.scene = scene
    this.names.masked = scene.masked
    this.showList()
  }

  receive({ run, cores, memory, processes }: ProcessUpdate): void {
    this.memory = memory
    if (!processes) return this.showList() // 次に読めるまで、前の値のまま泳がせる
    const now = performance.now()
    const isLong = (since: number): boolean => now - since > MISSED * 1000
    const missed = isLong(this.receivedAt) || run !== this.run // 読み取りが変わると、印も振り直される
    this.receivedAt = now
    this.run = run
    this.cores = cores
    this.model.receive(processes, missed || isLong(this.drawnAt), missed)
    this.showList()
  }

  frame(seconds: number, still: boolean): void {
    if (still) this.model.arrange()
    else this.model.step(seconds)
    this.checkRatio()
    const { insets } = this.scene
    const right = this.space.width - insets.right - PANEL_ROOM
    this.view.draw(this.model, still, [insets.left, right])
    this.drawnAt = performance.now()
  }

  /** 隠れている間は書き換えない。見えるようになると、updateが呼ばれる。 */
  private showList(): void {
    const { masked, order, insets, resting } = this.scene
    const bare = masked || this.receivedAt === -Infinity
    if (bare) this.list.clear()
    if (resting || !this.memory) return
    this.list.showMemory(this.memory)
    if (bare) return
    const { apps, worries } = this.model
    this.list.show(apps, worries, order, this.cores, rowsFor(this.space.height, insets, worries.length))
  }
}

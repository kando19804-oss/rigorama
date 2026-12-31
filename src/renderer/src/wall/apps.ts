import type { MemoryUse } from '../../../shared/pc'
import type { AppPlace, ProcessUpdate } from '../../../shared/processes'
import type { WallScene } from '../../../shared/wallpaper'
import { element, watchSize } from '../dom'
import { openForest } from '../forest/forest'
import { MISSED, type Census } from '../tank/census'
import type { HabitatView } from '../tank/habitat'
import { PANEL_ROOM } from '../tank/list'
import { TankNames } from '../tank/names'
import { openTank } from '../tank/tank'
import { rowsFor } from './fit'
import { WallList } from './list'

/** 壁紙の、プロセスの水槽か森。 */
export class WallApps {
  private readonly names = new TankNames()
  private readonly view: HabitatView
  private readonly list: WallList
  private readonly checkRatio: () => void
  private readonly model: Census
  private size: [width: number, height: number] = [1, 1]
  private cores = 1
  private memory: MemoryUse | null = null
  private run: number | null = null
  /** 最後に描いた時刻と、値が届いた時刻(ミリ秒)。まだなら-Infinity。 */
  private drawnAt = -Infinity
  private receivedAt = -Infinity

  constructor(
    private scene: WallScene,
    place: AppPlace
  ) {
    const canvas = element<HTMLCanvasElement>('tank-scene')
    const habitat = place === 'tank' ? openTank(canvas, this.names) : openForest(canvas, this.names, true)
    this.view = habitat.view
    this.list = new WallList(this.names, habitat.icons)
    this.checkRatio = watchSize(canvas, (width, height, ratio) => {
      this.size = [width, height]
      this.view.resize(width, height, ratio)
    })
    this.model = habitat.newModel()
    this.names.masked = scene.masked
  }

  update(scene: WallScene): void {
    this.scene = scene
    this.names.masked = scene.masked
    this.showList()
  }

  receive({ run, cores, memory, signedIn, processes }: ProcessUpdate): void {
    this.memory = memory
    if (!processes) return this.showList() // 次に読めるまで、前の値のまま見せる
    const now = performance.now()
    const isLong = (since: number): boolean => now - since > MISSED * 1000
    const missed = isLong(this.receivedAt) || run !== this.run // 読み取りが変わると、印も振り直される
    this.receivedAt = now
    this.run = run
    this.cores = cores
    this.model.receive(processes, missed || isLong(this.drawnAt), missed, { cores, signedIn })
    this.showList()
  }

  frame(seconds: number, still: boolean): void {
    if (still) this.model.arrange()
    else this.model.step(seconds)
    this.checkRatio()
    const { insets } = this.scene
    const right = this.size[0] - insets.right - PANEL_ROOM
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
    this.list.show(apps, worries, order, this.cores, rowsFor(this.size[1], insets, worries.length))
  }
}

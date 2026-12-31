import {
  HEALTH_NAMES,
  PROBLEM_NOTES,
  worstHealth,
  type DiskHealth,
  type DiskStatus,
  type DiskVolume,
  type MarkedDisk,
  type MarkedVolume
} from '../../../shared/disk'
import { UNAVAILABLE } from '../../../shared/pc'
import { formatStorage } from '../bytes'
import { create, element } from '../dom'
import { onMac } from '../os'
import { WAITING } from './model'

/** 色が見分けにくくても分かるように、印の形も変える。 */
const HEALTH_LABELS: Record<DiskHealth, string> = {
  good: `● ${HEALTH_NAMES.good}`,
  caution: `▲ ${HEALTH_NAMES.caution}`,
  bad: `■ ${HEALTH_NAMES.bad}`,
  'no-warning': HEALTH_NAMES['no-warning'],
  unknown: `健康状態は${HEALTH_NAMES.unknown}`
}
const MARKED: ReadonlySet<DiskHealth> = new Set(['good', 'caution', 'bad'])

const ASLEEP = '休止中'
const HOT = '(高温)'

/** 空きが少ないと見なす割合。エクスプローラーの棒が赤くなるのと同じ。 */
const LOW_SPACE = 0.1

export const isAlmostFull = ({ free, total }: DiskVolume): boolean => free < total * LOW_SPACE

/** 種類、つなぎ方、温度、残りの寿命。 */
export function diskNotes(d: DiskStatus): string[] {
  const heat = d.temperature === null ? `温度は${UNAVAILABLE}` : `${d.temperature}℃`
  const life = d.life === null ? `残りの寿命は${UNAVAILABLE}` : `残りの寿命 ${d.life}%`
  return [
    d.kind ?? '',
    d.usb ? 'USB' : '',
    d.asleep ? ASLEEP : d.hot ? `${heat}${HOT}` : heat,
    d.kind === 'SSD' && d.health !== null ? life : ''
  ].filter(Boolean)
}


const disk = (overrides: Partial<MarkedDisk>): MarkedDisk => ({
  model: null,
  kind: 'HDD',
  usb: false,
  asleep: false,
  health: 'good',
  problem: null,
  temperature: null,
  hot: false,
  life: null,
  volumes: [],
  ...overrides
})
const GB = onMac ? 1000 ** 3 : 1024 ** 3
const volume = (drive: string, freeGb: number, totalGb: number): MarkedVolume => ({
  id: `見本 ${drive}`,
  drive,
  free: freeGb * GB,
  total: totalGb * GB
})

/** 見本の、架空のディスク。 */
const WINDOWS_DISKS: readonly MarkedDisk[] = [
  disk({
    model: 'サンプルSSD 1TB',
    kind: 'SSD',
    temperature: 35,
    life: 97,
    volumes: [volume('C:', 412, 930)]
  }),
  disk({
    model: 'サンプルHDD 4TB',
    temperature: 33,
    volumes: [volume('D:', 1240, 1862), volume('E:', 148, 1862)]
  }),
  disk({
    model: 'サンプルUSBディスク 2TB',
    usb: true,
    health: 'unknown',
    volumes: [volume('F:', 905, 1862)]
  })
]

const MAC_DISKS: readonly MarkedDisk[] = [
  disk({ model: 'サンプル内蔵SSD 1TB', kind: 'SSD', temperature: 35, life: 97, volumes: [volume('内蔵ディスク', 657, 994)] }),
  disk({ model: 'サンプルUSBディスク 2TB', usb: true, health: 'unknown', volumes: [volume('写真の控え', 971, 2000)] })
]
const SAMPLE_DISKS = onMac ? MAC_DISKS : WINDOWS_DISKS

/** PCの画面の右にある、ディスクの欄。 */
export class DiskPanel {
  private readonly panel = element<HTMLDetailsElement>('disks')
  private readonly list = element('disk-list')
  private readonly worst = element('disk-worst')
  /** 実際のディスク。まだ届いていなければnull。 */
  private disks: readonly MarkedDisk[] | null = null
  private sample = false

  constructor(
    narrow: MediaQueryList,
    /** 「ディスクの街を見る」が押された。 */
    private readonly onVisit: (volume: MarkedVolume, asleep: boolean) => void
  ) {
    const fold = (): void => void (this.panel.open = !narrow.matches)
    narrow.addEventListener('change', fold)
    fold()
    this.render()
  }

  receive(disks: readonly MarkedDisk[]): void {
    this.disks = disks
    this.render()
  }

  setSample(sample: boolean): void {
    this.sample = sample
    this.render()
  }

  private render(): void {
    const disks = this.sample ? SAMPLE_DISKS : this.disks
    const worst = disks && worstHealth(disks)
    this.worst.textContent = worst ? HEALTH_LABELS[worst] : disks ? '' : WAITING
    this.worst.className = worst ? `health-${worst}` : ''
    if (disks?.length) {
      // 値が変わるたびに作り直すので、キーボードで選んでいたボタンに焦点を戻す
      const focused = document.activeElement?.getAttribute('data-volume')
      this.list.replaceChildren(...disks.map((d) => this.diskSection(d)))
      if (focused) this.visitButtons().find((b) => b.dataset.volume === focused)?.focus()
    } else {
      const text = disks ? `ディスクの情報は${UNAVAILABLE}` : WAITING
      this.list.replaceChildren(create('section', '', create('p', '', text)))
    }
  }

  private visitButtons(): HTMLButtonElement[] {
    return [...this.list.querySelectorAll('button')]
  }

  private diskSection(d: MarkedDisk): HTMLElement {
    const name = d.model ?? 'ディスク'
    const title = create('span', '', name)
    title.title = name // 長い型番は途中で切れるので、指すと全部読めるようにする
    const { health, problem } = d
    const marked = health !== null && MARKED.has(health)
    const notes = diskNotes(d).flatMap((note) => [
      create('span', note.endsWith(HOT) ? 'health-bad' : '', note),
      '　'
    ])
    return create(
      'section',
      '',
      create('h2', '', title, ...(marked ? [create('b', `health-${health}`, HEALTH_LABELS[health])] : [])),
      ...(health !== null && !marked ? [create('p', '', HEALTH_LABELS[health])] : []),
      create('p', '', ...notes),
      ...(problem ? [create('p', 'problem', PROBLEM_NOTES[problem])] : []),
      ...d.volumes.map((v) => this.volumeRow(v, d.asleep))
    )
  }

  private volumeRow(v: MarkedVolume, asleep: boolean): HTMLElement {
    const bar = create('b', isAlmostFull(v) ? 'full' : '')
    bar.style.width = `${Math.max(0, Math.min(100, (1 - v.free / v.total) * 100))}%`
    const visit = create('button', '', 'ディスクの街を見る')
    visit.dataset.volume = v.id
    visit.setAttribute('aria-label', `${v.drive} のディスクの街を見る`)
    visit.addEventListener('click', () => this.onVisit(v, asleep))
    return create(
      'div',
      'volume',
      create('b', '', v.drive),
      create('span', '', `空き ${formatStorage(v.free)} / ${formatStorage(v.total)}`),
      create('i', '', bar),
      visit
    )
  }
}

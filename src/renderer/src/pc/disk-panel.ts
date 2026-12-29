import {
  HEALTH_NAMES,
  PROBLEM_NOTES,
  worstHealth,
  type DiskHealth,
  type DiskStatus,
  type DiskVolume
} from '../../../shared/disk'
import { UNAVAILABLE } from '../../../shared/pc'
import { create, element } from '../dom'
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

const UNITS = ['バイト', 'KB', 'MB', 'GB', 'TB', 'PB']

/** エクスプローラーと同じ書き方。1000以上なら次の単位に上げ、3桁より下は切り捨てる。 */
export function formatBytes(bytes: number): string {
  let value = bytes
  let unit = 0
  while (value >= 1000 && unit < UNITS.length - 1) {
    value /= 1024
    unit++
  }
  const digits = unit === 0 || value >= 100 ? 0 : value >= 10 ? 1 : 2
  const scale = 10 ** digits
  return `${(Math.floor(value * scale) / scale).toFixed(digits)} ${UNITS[unit]}`
}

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


const disk = (overrides: Partial<DiskStatus>): DiskStatus => ({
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
const volume = (drive: string, freeGb: number, totalGb: number): DiskVolume => ({
  drive,
  free: freeGb * 1024 ** 3,
  total: totalGb * 1024 ** 3
})

/** 見本の、架空のディスク。 */
const SAMPLE_DISKS: readonly DiskStatus[] = [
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

/** PCの画面の右にある、ディスクの欄。 */
export class DiskPanel {
  private readonly panel = element<HTMLDetailsElement>('disks')
  private readonly list = element('disk-list')
  private readonly worst = element('disk-worst')
  /** 実際のディスク。まだ届いていなければnull。 */
  private disks: readonly DiskStatus[] | null = null
  private sample = false

  constructor(narrow: MediaQueryList) {
    const fold = (): void => void (this.panel.open = !narrow.matches)
    narrow.addEventListener('change', fold)
    fold()
    this.render()
  }

  receive(disks: readonly DiskStatus[]): void {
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
    if (disks?.length) this.list.replaceChildren(...disks.map(diskSection))
    else {
      const text = disks ? `ディスクの情報は${UNAVAILABLE}` : WAITING
      this.list.replaceChildren(create('section', '', create('p', '', text)))
    }
  }
}

function diskSection(d: DiskStatus): HTMLElement {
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
    ...d.volumes.map(volumeRow)
  )
}

function volumeRow(v: DiskVolume): HTMLElement {
  const bar = create('b', isAlmostFull(v) ? 'full' : '')
  bar.style.width = `${Math.max(0, Math.min(100, (1 - v.free / v.total) * 100))}%`
  return create(
    'div',
    'volume',
    create('b', '', v.drive),
    create('span', '', `空き ${formatBytes(v.free)} / ${formatBytes(v.total)}`),
    create('i', '', bar)
  )
}

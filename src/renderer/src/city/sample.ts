import type { CityUpdate } from '../../../shared/city'
import { NO_GENRES, oneGenre, type Genre } from '../../../shared/city-genre'
import { CityTally, type Folder } from '../../../shared/city-tally'

/** 見本の、架空のドライブの中身。大きさの偏りは、実際のドライブに似せてある。 */

const GB = 2 ** 30

interface Item {
  name: string
  gb: number
  /** 1GBあたりのファイルの数。 */
  density: number
  genre: Genre | null
  children: Item[]
}

interface Block {
  name: string
  /** 小さいものも含めた、1つ下のフォルダーの数。 */
  folders: number
  /** ドライブ直下のファイル。 */
  root?: boolean
  locked?: boolean
  items: Item[]
}

/** 「名前 容量」を読点で区切ったもの。1つだけ種類が違えば、「名前 容量|種類」と書く。 */
const items = (density: number, text: string, all: Genre | null = null): Item[] =>
  text.split('、').map((entry) => {
    const [body, own] = entry.split('|') as [string, Genre?]
    const at = body.lastIndexOf(' ')
    const [name, gb] = [body.slice(0, at), Number(body.slice(at + 1))]
    return { name, gb, density, genre: own ?? all, children: [] }
  })
const holding = (name: string, ...children: Item[]): Item => ({ name, gb: 0, density: 0, genre: null, children })
const block = (name: string, folders: number, ...all: Item[]): Block => ({ name, folders, items: all })
const locked = (name: string): Block => ({ name, folders: 0, locked: true, items: [] })

const DRIVES: Record<string, { seconds: number; blocks: Block[] }> = {
  'C:': {
    seconds: 14,
    blocks: [
      block(
        'Program Files (x86)',
        37,
        holding(
          'GameShelf',
          holding(
            'library',
            ...items(
              70,
              '星海オデッセイ 84、NEON DRIFT 5 49、荒野の開拓者 24、Dragon Vale 19、幻影街 13、ロケットサッカーZ 8.6、Deep Rail 6.1、Shader Cache 4.2、Pixel Kingdom 1.4、Tiny Farm 0.5',
              'game'
            )
          ),
          ...items(900, 'bin 0.7')
        ),
        ...items(
          700,
          'VR Home 2.6、Chat Tower 1.1、Microsoft 0.9、RGB Control 0.8、Common Files 0.5、Old Printer Tools 0.35、Legacy Player 0.22、Mouse Suite 0.18、Driver Kit 0.12',
          'tool'
        )
      ),
      block(
        'Users',
        4,
        holding(
          'sample',
          ...items(
            1500,
            'AppData 37、動画 27|video、写真 17、仮想マシン 14|store、ダウンロード 11.5|store、旧PCから 8.6、ドキュメント 5.2|docs、.cache 3.1、デスクトップ 1.9、音楽 1.2|music、.editor 0.9、Saved Games 0.6'
          )
        ),
        ...items(400, 'Public 0.2')
      ),
      block(
        'Windows',
        84,
        ...items(
          5200,
          'System32 12.4、WinSxS 9.1、Installer 4.9、SoftwareDistribution 2.7、SysWOW64 1.7、assembly 1.6、SystemApps 1.1、Fonts 0.9、Microsoft.NET 0.9、servicing 0.8、Temp 0.4、Logs 0.3、INF 0.2、Speech 0.12'
        )
      ),
      block(
        'Program Files',
        51,
        ...items(
          1900,
          'Aurora Studio 8.8、RenderMill 6.7、Common Files 4.9、CodeForge 4.1、Lumen Photo 3.6、SoundLoom 2.9、WindowsApps 2.7、TinyCAD 2.1、Nimbus Sync 1.4、Zephyr Browser 1.1、Quill Writer 0.9、PixelBench 0.7、WaveDeck 0.5、BlueNote 0.4、VoltMeter 0.3、MapSketch 0.22、ClipNest 0.17、FontHouse 0.13',
          'tool'
        )
      ),
      block(
        'ProgramData',
        58,
        ...items(1200, 'Package Cache 4.6|tool、Microsoft 2.4、CodeForge 0.8、Nimbus Sync 0.5、RGB Control 0.3、Updates 0.2')
      ),
      block('Games', 2, ...items(90, 'Skyline Racer 15.2、はじまりの島 2.8', 'game')),
      block('旧データ_2019', 6, ...items(600, '写真整理前 5.6、卒業制作 3.1、その頃の仕事 2.2|docs、ソフト置き場 1.1|tool、年賀状 0.4|docs')),
      { ...block('', 0, ...items(0, 'hiberfil.sys 25.6、pagefile.sys 4')), root: true },
      block('$Recycle.Bin', 2, ...items(300, '古い下書き 1.3')),
      block('Drivers', 5, ...items(900, 'Audio 0.3、LAN 0.1')),
      locked('System Volume Information'),
      locked('Recovery'),
      block('PerfLogs', 0)
    ]
  },
  'D:': {
    seconds: 20,
    blocks: [
      block(
        '写真',
        22,
        ...items(
          320,
          '2025 31、2024 38、2023 27、2022 24、2021 19、2020 9、2019 21、2018 17、2017 14、2016 11、2015 8、2014 6、2013 5、2012 4、2011 3、2010 2.4、2009 2、2008 1.4、2007 1、2006 0.6'
        )
      ),
      block('動画編集', 14, ...items(60, '旅の記録 52、組み立て動画 41、運動会 23、素材 18、書き出し 12、テスト 3、予告編 2.2、BGM 1.4|music', 'video')),
      block(
        '開発',
        48,
        ...items(
          9000,
          'ml-notes 8.8、rig-tools 6.1、packages 5.2、web-shop 4.4、game-jam 3.2、archive 2.6、sandbox 2.3、compiler 1.7、playground 1.1、bot 0.9、blog 0.6'
        )
      ),
      block('仮想マシン', 5, ...items(4, 'win-test 46、linux-lab 34、router 3', 'store')),
      block('音楽', 90, ...items(120, 'ライブラリ 22、録音 6、サントラ 4、練習 0.7', 'music')),
      block('仕事', 31, ...items(700, '納品 7.1、図面 4.4、2024年度 3.3、2019年度 2.6、2018年度 2.1、打ち合わせ 1.2、見積もり 0.2', 'docs')),
      block('ダウンロード', 12, ...items(200, 'ISO 12|store、インストーラー 6|tool、あとで見る 2.2')),
      locked('System Volume Information')
    ]
  },
  'E:': {
    seconds: 24,
    blocks: [
      block('録画', 4, ...items(2, '2025 588、2024 461、2023 322、2022 96', 'video')),
      block('ゲームの予備', 9, ...items(80, '星海オデッセイ 84、NEON DRIFT 5 49、Old Heroes 22', 'game')),
      block('ディスクイメージ', 3, ...items(1, '毎週の控え 58、初期状態 12', 'store')),
      block('配信', 2, ...items(3, '切り抜き 9', 'video')),
      locked('System Volume Information')
    ]
  },
  'F:': {
    seconds: 18,
    blocks: [
      block('PC_2017', 9, ...items(900, '動画 88|video、写真 61、音楽 24|music、ドキュメント 7|docs、デスクトップ 3、メール 2')),
      block('PC_2020', 11, ...items(900, '動画 136|video、写真 94、仮想マシン 42|store、音楽 26|music、ドキュメント 11|docs、デスクトップ 5')),
      block('写真_控え', 8, ...items(320, '2024 38、2023 27、2022 24、2021 19、2020 9')),
      block('動画_控え', 6, ...items(20, '旅の記録 52、組み立て動画 41、運動会 23', 'video')),
      block('毎月の控え', 12, ...items(5, '2025-12 71、2025-11 69、2025-10 68', 'store')),
      locked('System Volume Information')
    ]
  }
}

const INNER_NAMES = ['data', 'media', 'cache', 'assets', 'logs']
const INNER_SHARES = [0.52, 0.21, 0.12, 0.06, 0.03]
const REPORT_INTERVAL = 0.15

/** 少しずつ数えられていく、1つのフォルダー。 */
interface Growing {
  folder: Folder
  bytes: number
  files: number
  genre: Genre | null
  /** 中身のうち、種類どおりのファイルが占める割合。 */
  share: number
  /** 数え始めと数え終わり(全体の0〜1)。 */
  from: number
  to: number
  /** 数えた割合。 */
  counted: number
}

/** 見本の間の走査。ディスクは読まず、実際の走査と同じ集計に、架空の値を少しずつ渡す。 */
export class SampleWalk {
  private readonly tally: CityTally
  private readonly growing: Growing[] = []
  private readonly seconds: number
  private time = 0
  private reportAt = 0
  private done = false

  constructor(
    drive: string,
    used: number,
    private readonly run: number
  ) {
    const { seconds, blocks } = DRIVES[drive] ?? DRIVES['C:']!
    this.seconds = seconds
    this.tally = new CityTally(used)
    for (const b of blocks) {
      if (b.root) {
        this.tally.addRootBlock()
        for (const i of b.items) this.tally.addRootFile(i.name, i.gb * GB, 0, i.genre)
        continue
      }
      const folder = this.tally.addBlock(b.name)
      if (b.locked) this.tally.lock(folder)
      for (const item of b.items) this.add(folder, item, used)
      for (let i = b.items.length; i < b.folders; i++) this.tally.addFolder(folder, `folder ${i}`)
    }
    this.tally.open()
  }

  private add(parent: Folder, item: Item, used: number): void {
    const folder = this.tally.addFolder(parent, item.name)
    for (const child of item.children) this.add(folder, child, used)
    if (!item.gb) return
    const bytes = Math.round(item.gb * GB)
    const files = Math.max(1, Math.round(item.gb * item.density))
    // 多くはすぐに見つかり、大きいものほど後まで増え続ける
    const spread = (this.growing.length * 0.618) % 1
    const from = spread * 0.22
    const to = Math.min(1, from + 0.05 + 0.75 * (bytes / used) ** 0.22 * (0.6 + spread * 0.5))
    const share = 0.68 + spread * 0.3
    this.growing.push({ folder, bytes, files, genre: item.genre, share, from, to, counted: 0 })
  }

  /** 時間を進める。知らせることがあれば返す。allなら、終わりまで進める。 */
  step(seconds: number, all = false): CityUpdate | null {
    if (this.done) return null
    this.time += seconds
    if (!all && this.time < this.reportAt) return null
    this.reportAt = this.time + REPORT_INTERVAL
    const progress = all ? 1 : Math.min(1, this.time / this.seconds)
    for (const g of this.growing) this.count(g, progress)
    this.done = progress === 1
    return { ...this.tally.read(this.done), run: this.run, state: this.done ? 'done' : 'scanning' }
  }

  private count(g: Growing, progress: number): void {
    const now = Math.max(0, Math.min(1, (progress - g.from) / (g.to - g.from)))
    if (now === g.counted) return
    const part = (total: number): number => Math.round(total * now) - Math.round(total * g.counted)
    const named = now < 1 ? [] : INNER_NAMES.map((name, i) => ({ name, size: g.bytes * INNER_SHARES[i]! }))
    const size = part(g.bytes)
    const genres = g.genre ? oneGenre(g.genre, size * g.share) : NO_GENRES
    this.tally.addFiles(g.folder, { size, count: part(g.files), newest: 0, named, genres })
    g.counted = now
  }
}

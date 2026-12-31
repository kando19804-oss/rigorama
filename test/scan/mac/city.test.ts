import { describe, expect, it } from 'vitest'
import { otherVolumes } from '../../../src/main/mac/city'
import { NO_GENRES, type Place } from '../../../src/shared/city-genre'
import { MAC_CITY } from '../../../src/shared/city-mac'
import { CityTally, type Folder } from '../../../src/shared/city-tally'

/** 上から順に並べたフォルダーの、いちばん下の場所。 */
const placeOf = (path: string): Place => {
  const names = path.split('/')
  return names.reduce<Place | null>(
    (above, name, i) => MAC_CITY.placeOf(name, above, [names[i - 1] ?? '', names[i - 2] ?? '']),
    null
  )!
}

describe('Macのフォルダーの種類', () => {
  it.each([
    ['Applications/Notes.app/Contents', 'apps'],
    ['Users/sample/Applications', 'apps'],
    ['Users/sample/Downloads/Tool.app', 'apps'],
    ['opt/homebrew/bin', 'apps'],
    ['private/var/folders', 'system'],
    ['macOS/macOS', 'system'],
    ['Users/sample/Movies', 'open'],
    ['Users/sample/Library/Application Support/Steam/steamapps/common/Star Harbor/Star Harbor.app', 'game'],
    ['Users/sample/Library/Application Support/Steam/steamapps/music', 'open']
  ])('%sは%s', (path, place) => expect(placeOf(path)).toBe(place))

  it('Macでよく使うファイルの種類も見分ける', () => {
    expect(MAC_CITY.genreOfFile('open', 'installer.dmg', 1)).toBe('store')
    expect(MAC_CITY.genreOfFile('open', '旅の記録.mov', 1)).toBe('video')
    expect(MAC_CITY.genreOfFile('open', '発表.key', 1)).toBe('docs')
    expect(MAC_CITY.genreOfFile('open', '名前だけ', 1)).toBeNull()
    expect(MAC_CITY.genreOfFile('system', 'a.dmg', 1)).toBeNull()
  })
})

const GB = 2 ** 30
const fill = (tally: CityTally, folder: Folder, gigabytes: number): void =>
  tally.addFiles(folder, { size: gigabytes * GB, count: 1, newest: 0, named: [], genres: NO_GENRES })

describe('アプリは1棟', () => {
  it('どれだけ大きくても分けず、中のフォルダーの名前も出さない', () => {
    const tally = new CityTally(100 * GB, MAC_CITY)
    const apps = tally.addBlock('Applications')
    const editor = tally.addFolder(apps, 'Editor.app')
    const inside = tally.addFolder(editor, 'Contents')
    fill(tally, tally.addFolder(inside, 'Resources'), 30)
    fill(tally, tally.addFolder(inside, 'Frameworks'), 20)
    fill(tally, tally.addFolder(apps, 'Small.app'), 1)
    tally.open()
    expect(tally.read(true).buildings.map((b) => [b.name, b.size / GB, b.largest])).toEqual([
      ['Editor.app', 50, []],
      ['Small.app', 1, []]
    ])
  })

  it('フォルダーのほとんどを1つのアプリが占めていても、アプリの中には分け入らない', () => {
    const tally = new CityTally(100 * GB, MAC_CITY)
    const folder = tally.addFolder(tally.addBlock('Users'), 'sample')
    const inside = tally.addFolder(tally.addFolder(folder, 'Editor.app'), 'Contents')
    fill(tally, tally.addFolder(inside, 'A'), 30)
    fill(tally, tally.addFolder(inside, 'B'), 30)
    tally.open()
    expect(tally.read(true).buildings.map((b) => b.name)).toEqual(['sample'])
  })
})

it('調べない場所は、大きさだけの街区にする', () => {
  const tally = new CityTally(100 * GB, MAC_CITY)
  tally.addSizedBlock('macOS', 24 * GB)
  tally.open()
  const { size, files, blocks, buildings } = tally.read(true)
  expect([size, files, blocks.map((b) => b.name)]).toEqual([24 * GB, 0, ['macOS']])
  expect(buildings).toMatchObject([{ name: 'macOS', size: 24 * GB, files: 0, kind: 'folder', genre: null }])
})

describe('同じ入れ物の、ほかのボリューム', () => {
  const volume = (id: string, name: string, size: number, ...roles: string[]) => ({ DeviceIdentifier: id, Name: name, CapacityInUse: size, Roles: roles })
  const list = {
    Containers: [
      { ContainerReference: 'disk1', Volumes: [volume('disk1s1', 'xART', 9, 'xART')] },
      {
        ContainerReference: 'disk3',
        Volumes: [
          ...[volume('disk3s1', 'Sample HD', 13, 'System'), volume('disk3s2', 'Preboot', 10, 'Preboot')],
          ...[volume('disk3s5', 'Data', 120, 'Data'), volume('disk3s6', 'VM', 1, 'VM'), volume('disk3s7', '開発用', 5), volume('disk3s8', '試用版 - Data', 80, 'Data')]
        ]
      },
      { ContainerReference: 'disk5', Volumes: [volume('disk5s1', '写真', 40), volume('disk5s2', '動画', 60), volume('disk5s3', '空', 0)] }
    ]
  }

  it('macOSが使うものは、まとめて「macOS」にする', () => {
    expect(otherVolumes(list, 'disk3s5')).toEqual([
      { name: 'macOS', size: 24 },
      { name: '開発用', size: 5 },
      { name: '試用版 - Data', size: 80 } // もう1つのmacOSに置いた、本人のデータ
    ])
  })

  it('Time Machineの保存先は、macOSに含めず、名前で出す', () => {
    const box = { ContainerReference: 'disk7', Volumes: [volume('disk7s1', '写真', 40), volume('disk7s2', '控え', 1500, 'Backup')] }
    expect(otherVolumes({ Containers: [box] }, 'disk7s1')).toEqual([{ name: '控え', size: 1500 }])
  })

  it('外付けでは、調べるもののほかを出す', () => {
    expect(otherVolumes(list, 'disk5s1')).toEqual([{ name: '動画', size: 60 }])
  })

  it('APFSでないか、読めなければ、何も出さない', () => {
    expect(otherVolumes(list, 'disk4s1')).toEqual([])
    expect(otherVolumes(null, 'disk3s5')).toEqual([])
  })
})

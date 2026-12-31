import { block, holding, items, locked, type SampleDrive } from './sample-parts'

/** 見本のMacの、架空のディスクの中身。名前は、disk-panel.tsの見本とそろえる。 */
export const MAC_DRIVES: Record<string, SampleDrive> = {
  内蔵ディスク: {
    seconds: 14,
    blocks: [
      { ...block('macOS', 1), sized: 26 },
      block(
        'Applications',
        31,
        ...items(
          700,
          'Dev Tools.app 22、3D Modeler.app 8.9、Movie Studio.app 6.8、Photo Room.app 5.6、Music Maker.app 4.1、Codepad.app 2.4、Office Writer.app 2.3、Office Table.app 2.1、GameShelf.app 1.2、Webfox.app 1.1、Capture Kit.app 0.9、Notecard.app 0.3',
          'tool'
        )
      ),
      block(
        'Users',
        2,
        holding(
          'sample',
          holding('Library', ...items(900, 'Application Support 22、Containers 14、Caches 9、Mail 6')),
          ...items(
            260,
            'Movies 52|video、Pictures 31、星海オデッセイ 24|game、Documents 17|docs、Downloads 15|store、Developer 14、Music 12|music、Desktop 4'
          )
        ),
        ...items(200, 'Shared 0.6')
      ),
      block('Library', 24, ...items(500, 'Developer 7.4、Application Support 4.1、Audio 1.8|music、Fonts 0.4、Printers 0.3')),
      block('opt', 1, ...items(9000, 'tools 6', 'tool')),
      block('private', 3, ...items(800, 'var 5')),
      locked('.DocumentRevisions-V100')
    ]
  },
  写真の控え: {
    seconds: 20,
    blocks: [
      block('動画の素材', 5, ...items(20, '旅の記録 228、運動会 171、発表会 122、書き出し 68、予告編 23', 'video')),
      block('写真', 9, ...items(320, '2025 71、2024 64、2023 48、2022 39、2021 27、2020 18、2019 12、2018 9')),
      block('毎月の控え', 3, ...items(5, '2025-12 41、2025-11 32、2025-10 23', 'store')),
      locked('.Spotlight-V100')
    ]
  }
}

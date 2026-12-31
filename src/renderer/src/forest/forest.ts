import { words } from '../os'
import type { Habitat } from '../tank/habitat'
import type { TankNames } from '../tank/names'
import { ForestModel } from './model'
import { ForestSpace } from './space'
import { ForestView } from './view'

/** プロセスの森。isWallは、壁紙に映すか。 */
export function openForest(canvas: HTMLCanvasElement, names: TankNames, isWall = false): Habitat {
  const space = new ForestSpace()
  return {
    title: 'プロセスの森',
    label: `動いているアプリを、光る木として見せる夜の森。メモリが多いほど高く、CPUを使うほど明るい。${words.whole}が静かだと、鹿が出てくる`,
    guide: '木を押すと、何のアプリかが分かります',
    icons: {
      small: 'M6 18v-6M14 18v-6M6 13a3.6 3.6 0 1 1 .1 0M14 13a3.6 3.6 0 1 1 .1 0M10 8a3.4 3.4 0 1 1 .1 0',
      fish: 'M10 18V9M10 14l3-3M10 12a5 5 0 1 1 .1 0',
      big: 'M8 18q1-3 1-6M12 18q-1-3-1-6M10 14C2 15 1 7 6 6C7 1 13 1 14 6C19 7 18 15 10 14',
      shrimp: 'M8.6 17l.6-6M11.4 17l-.6-6M3 11q1-7 7-7t7 7q-7 2-14 0'
    },
    view: new ForestView(canvas, space, names, isWall),
    newModel: () => new ForestModel(space),
    bundleNote: (count, kind) => `${count}個のプロセスを、${kind === 'shrimp' ? '1つ' : '1本'}にまとめています`
  }
}

import { backLimit } from '../crowd'
import type { Habitat } from './habitat'
import { TankModel } from './model'
import type { TankNames } from './names'
import { TankSpace } from './space'
import { TankView } from './view'

/** プロセスの水槽。isWallは、壁紙に映すか。 */
export function openTank(canvas: HTMLCanvasElement, names: TankNames, isWall = false): Habitat {
  const space = new TankSpace()
  return {
    title: 'プロセスの水槽',
    label: '動いているプロセスを、光る魚として見せる水槽。メモリが多いほど大きく、CPUを使うほど速く泳ぐ',
    guide: '魚を押すと、何のアプリかが分かります',
    icons: {
      small: 'M2 10q6-3 12 0q-6 3-12 0zM14 10l4-2.6v5.2z',
      fish: 'M2 10q5-6.5 11 0q-6 6.5-11 0zM13 10l5-4v8z',
      big: 'M1 10q6-8.5 13 0q-7 8.5-13 0zM14 10l5-6.5q-1.8 6.5 0 13z',
      shrimp: 'M3 8q7-6 12 1q2 4-1 7M3 8q3 4 9 3M3 8L1 3M6 11v4M9 11.4v4'
    },
    view: new TankView(canvas, space, names, backLimit(isWall)),
    newModel: () => new TankModel(space),
    bundleNote: (count) => `${count}個のプロセスを、1匹にまとめています`
  }
}

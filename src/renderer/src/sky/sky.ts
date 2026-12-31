import type { Creature } from '../../../shared/processes'
import type { Habitat } from '../tank/habitat'
import type { TankNames } from '../tank/names'
import { SkyModel } from './model'
import { SkyReplay } from './replay'
import { SkySpace } from './space'
import { SkyView } from './view'

const SHAPES: Record<Creature, string> = { small: '星団', fish: '星座', big: '星', shrimp: '星' }

/** プロセスの星空。isWallは、壁紙に映すか。 */
export function openSky(canvas: HTMLCanvasElement, names: TankNames, isWall = false): Habitat {
  const space = new SkySpace()
  const replay = new SkyReplay()
  return {
    title: 'プロセスの星空',
    label:
      '動いているアプリを、星座として見せる夜空。プロセスの数だけ星があり、メモリが多いほど大きく、CPUを使うほど明るくまたたく。GPUががんばっていると、オーロラが出る',
    guide: '星を押すと、何のアプリかが分かります',
    icons: {
      small: 'M6 8v.1M9.6 5.4v.1M13.4 7.6v.1M8.6 11v.1M12.6 12v.1M5.4 13.4v.1M15.6 11.4v.1M10.2 15v.1',
      fish: 'M3.6 14.4l4-7.4 5 4.6L16.6 5M3.6 14.4v.1M7.6 7v.1M12.6 11.6v.1M16.6 5v.1',
      big: 'M10 2l1.7 6.3L18 10l-6.3 1.7L10 18l-1.7-6.3L2 10l6.3-1.7z',
      shrimp: 'M10 6.4v7.2M6.4 10h7.2'
    },
    view: new SkyView(canvas, space, names, replay, isWall),
    replay,
    tellsAge: true,
    newModel: () => new SkyModel(space),
    bundleNote: (count, kind) => `${count}個のプロセスを、1つの${SHAPES[kind]}にまとめています`
  }
}

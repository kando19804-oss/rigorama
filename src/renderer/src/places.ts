import type { AppPlace } from '../../shared/processes'
import { openForest } from './forest/forest'
import { openSky } from './sky/sky'
import type { Habitat } from './tank/habitat'
import type { TankNames } from './tank/names'
import { openTank } from './tank/tank'

/** 動いているアプリを見せる場所を作る。窓の画面と、壁紙で使う。 */
export function openPlace(place: AppPlace, canvas: HTMLCanvasElement, names: TankNames, isWall = false): Habitat {
  const open = { tank: openTank, forest: openForest, sky: openSky }[place]
  return open(canvas, names, isWall)
}

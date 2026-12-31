import type { CaseConfig } from './pc'
import { APP_PLACES, type AppPlace } from './processes'
import { bool, oneOf, record } from './validate'

/** 壁紙にできるもの。 */
export const WALL_KINDS = ['pc', ...APP_PLACES] as const
export type WallKind = (typeof WALL_KINDS)[number]

/** 動いているアプリを映すものか。アプリの名前が、デスクトップに出る。 */
export const showsApps = (kind: WallKind | null): kind is AppPlace => kind !== null && kind !== 'pc'

/** 水槽、森、星空の、アプリの一覧の並べ方。 */
export const ORDERS = ['name', 'cpu', 'memory'] as const
export type Order = (typeof ORDERS)[number]

/** 保存しておく設定。名前を隠すかと並べ方は、水槽、森、星空の画面と壁紙で、同じものを使う。 */
export interface WallSettings {
  /** 壁紙に選んだもの。選んでいなければnull。 */
  kind: WallKind | null
  masked: boolean
  order: Order
  /** アプリの名前がデスクトップに出ることを、もう伝えたか。 */
  told: boolean
}

export const DEFAULT_WALL: WallSettings = { kind: null, masked: false, order: 'memory', told: false }

export function parseWallSettings(input: unknown): WallSettings {
  const { kind, masked, order, told } = record(input, 'wall')
  return {
    kind: kind === null ? null : oneOf(kind, WALL_KINDS, 'wall.kind'),
    masked: bool(masked, 'wall.masked'),
    order: oneOf(order, ORDERS, 'wall.order'),
    told: bool(told, 'wall.told')
  }
}

/** 窓の画面に知らせる、今の様子。 */
export interface WallState extends WallSettings {
  /** このWindowsで使えるか。 */
  supported: boolean
  /** 電池で動いているので、消しているか。 */
  onBattery: boolean
  /** 出せなかったことを、まだ伝えていないか。 */
  failed: boolean
}

/** 画面の端から、タスクバーなどに隠れる幅。 */
export interface Insets {
  top: number
  right: number
  bottom: number
  left: number
}

/** 壁紙用の窓に渡す、映すもの。 */
export interface WallScene extends Pick<WallSettings, 'masked' | 'order'> {
  kind: WallKind
  /** 「自分のPCに合わせる」で選んだ形。 */
  config: CaseConfig
  /** 拡大率によらない、実際のピクセル。 */
  insets: Insets
  /** すっかり隠れているか、画面が消えているので、描かなくてよいか。 */
  resting: boolean
}

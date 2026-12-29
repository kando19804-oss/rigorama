import type { Genre } from './city-genre'

/** ディスクの街。ドライブを走査した結果を、街を描くのに要る分だけに集計したもの。 */

/** lost=ドライブが見つからなくなった、failed=走査が思いがけず終わった。 */
export type CityState = 'scanning' | 'done' | 'lost' | 'failed'

export interface CityItem {
  name: string
  /** バイト数。 */
  size: number
}

/** 街区。最上位のフォルダー。 */
export interface CityBlock {
  id: number
  name: string
  /** どのフォルダーにも入っていないファイルを集めた街区か。 */
  root: boolean
  /** 1つ下にあるフォルダーの数。街区の広さを決めるのに使う。 */
  folders: number
  /** 許可がないか、傷んでいて、中を読めないか。 */
  locked: boolean
}

/**
 * ビルの種類。files=フォルダーにまとめずに置かれたファイル、file=ドライブ直下のファイル1つ、
 * rest=小さいものをまとめた「その他」、locked=許可がないか、傷んでいて読めないフォルダー。
 */
export type BuildingKind = 'folder' | 'files' | 'file' | 'rest' | 'locked'

export interface CityBuilding {
  /** 中のフォルダーごとに分かれた後も、いちばん大きい棟が同じ番号を引き継ぐ。 */
  id: number
  /** 建っている街区の番号。 */
  block: number
  kind: BuildingKind
  name: string
  /** バイト数。読めないフォルダーでは0だが、画面には「不明」と出す。 */
  size: number
  files: number
  /** 中のファイルの、更新日時と作成日時のうち、いちばん新しいもの(ミリ秒)。なければ0。 */
  newest: number
  /** 中の大きいもの。大きい順に5つまで。 */
  largest: CityItem[]
  /** 大きいビルから分かれた棟なら、元のビルの番号。その近くに建てる。 */
  near: number | null
  /** 中身の種類と、容量に占める割合(0〜1)。分からないか、混ざっていればnull。 */
  genre: { name: Genre; share: number } | null
}

export interface CityTotals {
  /** ここまでに数えたバイト数。 */
  size: number
  files: number
  /** 街区の数と広さが決まるまでは空。 */
  blocks: CityBlock[]
  buildings: CityBuilding[]
}

export interface CityUpdate extends CityTotals {
  /** どの走査のものか。 */
  run: number
  state: CityState
}

/** 走査を始めた結果。asleep=休止しているので、起こしてよいかを先に聞く。 */
export type CityStart =
  | {
      status: 'started'
      run: number
      /** 始めたときの使用量と容量(バイト)。 */
      used: number
      total: number
    }
  | { status: 'asleep' }

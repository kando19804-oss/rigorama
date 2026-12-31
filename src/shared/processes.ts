/** プロセスの水槽、森、星空。動いているプロセスを、生き物や木や星として描くのに要る分だけにしたもの。 */

import type { MemoryUse } from './pc'

/** 動いているアプリを見せる場所。 */
export const APP_PLACES = ['tank', 'forest', 'sky'] as const
export type AppPlace = (typeof APP_PLACES)[number]

/** 生き物の種類。small=ブラウザー、big=ゲーム、shrimp=Windowsの裏方や常駐するもの、fish=そのほか。 */
export type Creature = 'small' | 'big' | 'fish' | 'shrimp'

export interface ProcessStatus {
  /** メイン側が付けた印。Windowsの番号と違い、使い回さない。 */
  id: number
  /** 実行ファイルの名前。「.exe」は付かない。 */
  name: string
  kind: Creature
  /** バイト数。 */
  memory: number
  /** 1コアを使い切ると100。始まったばかりで、まだ測れなければnull。 */
  cpu: number | null
  /** 見えている窓を、Windowsが「応答なし」と見なしているか。 */
  hung: boolean
  /** 動いている長さ(秒)。森か星空を見ていないか、読めなければnull。 */
  age: number | null
}

export interface ProcessUpdate {
  /** 読み始めるたびに変わる番号。 */
  run: number
  /** 論理コアの数。 */
  cores: number
  /** PC全体のメモリ。 */
  memory: MemoryUse
  /** サインインしてからの長さ(秒)。森か星空を見ていないか、読めなければnull。 */
  signedIn: number | null
  /** このアプリの分を除いた、GPUの使用率(%)。星空を見ていないか、読めなければnull。 */
  gpu: number | null
  /** 読めなければnull。 */
  processes: ProcessStatus[] | null
}

/** 魚や木や星を選んだときに、その分だけを調べたもの。本物かどうかは確かめていない。 */
export interface ProcessDetail {
  /** 実行ファイルの説明文と会社名。読めないか、まとめた中で違っていればnull。 */
  description: string | null
  company: string | null
  /** サービスとしての名前。多ければ、はじめの数個だけ。 */
  services: string[]
  /** servicesに入れなかった、残りの数。 */
  moreServices: number
}

export const NO_DETAIL: ProcessDetail = { description: null, company: null, services: [], moreServices: 0 }

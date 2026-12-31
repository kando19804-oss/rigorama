/** プロセスの水槽。動いているプロセスを、生き物として描くのに要る分だけにしたもの。 */

import type { MemoryUse } from './pc'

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
}

export interface ProcessUpdate {
  /** 水槽を開くたびに変わる番号。 */
  run: number
  /** 論理コアの数。 */
  cores: number
  /** PC全体のメモリ。 */
  memory: MemoryUse
  /** 読めなければnull。 */
  processes: ProcessStatus[] | null
}

/** 魚を選んだときに、その分だけを調べたもの。本物かどうかは確かめていない。 */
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

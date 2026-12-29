import { bool, record } from './validate'

/** 画面の設定。どの画面でも同じものを使い、次に始めたときも引き継ぐ。 */
export interface ViewSettings {
  /** 左のメニューを開いているか。 */
  menuOpen: boolean
  /** 走査の輪に合わせて、音を鳴らすか。 */
  sound: boolean
}

export const DEFAULT_VIEW: ViewSettings = { menuOpen: true, sound: true }

export function parseViewSettings(input: unknown): ViewSettings {
  const { menuOpen, sound } = record(input, 'view')
  return {
    menuOpen: bool(menuOpen, 'view.menuOpen'),
    // 前の版では、音がなかった
    sound: sound === undefined ? DEFAULT_VIEW.sound : bool(sound, 'view.sound')
  }
}

import { APP_NAME } from './app'
import type { Platform } from './platform'

/** OSで変わる文。ほかの文は、どのOSでも同じものを使う。 */
export interface Wording {
  /** PCの中の画面の題名。入口のボタンにも、同じ言葉を使う。 */
  insideTitle: string
  /** 動かしているPCの呼び方。 */
  self: string
  own: string
  whole: string
  /** 見えない所で動く、OSの部品。 */
  backstage: string
  /** 水槽と森の、数の前に付ける言葉。 */
  running: string
  autoStart: string
  autoStartFailed: string
  /** 窓を閉じても動き続けることの知らせ。 */
  resident: string
  wallUnsupported: string
}

const windows: Wording = {
  insideTitle: 'PCの中身',
  self: 'このPC',
  own: '自分のPC',
  whole: 'PC',
  backstage: 'Windowsの裏方',
  running: '動いているプロセス ',
  autoStart: 'Windowsと一緒に始める',
  autoStartFailed: '「Windowsと一緒に始める」を変えられませんでした。',
  resident:
    'ディスクに異常があれば知らせます。終わらせるには、画面右下のアイコンを右クリックして「終了」を選びます。',
  wallUnsupported: 'Windows 11の24H2から使えます'
}

const mac: Wording = {
  insideTitle: 'Macの中身',
  self: 'このMac',
  own: '自分のMac',
  whole: 'Mac',
  backstage: 'macOSの裏方',
  // アプリの中のプロセスを1つにまとめているので、プロセスの数ではない
  running: '動いているアプリと裏方 ',
  autoStart: 'Macと一緒に始める',
  autoStartFailed:
    '「Macと一緒に始める」を変えられませんでした。「システム設定」の「一般」にある「ログイン項目」を確かめてください。',
  resident:
    'ディスクに異常があれば知らせます。終わらせるには、メニューバーのアイコンを押して「終了」を選びます。',
  wallUnsupported: 'このMacでは使えません'
}

export const wordingFor = (platform: Platform): Wording => (platform === 'mac' ? mac : windows)

/**
 * 画面の最初の文(index.html)は、Windowsのもので書いてある。Macでは、ここに挙げた所だけを書き換える。
 * 左は、書き換える要素の場所。
 */
export const MAC_PAGE = {
  labels: {
    '#pc-scene': 'Macの中身の立体模型。チップが熱くなると赤く光る',
    '#city-scene':
      'ディスクの中身を街にした立体図。最上位のフォルダーが街区、その1つ下のフォルダーがビルで、高さが容量を表す'
  },
  texts: {
    '#pc-sample': '架空のデータです',
    '#case-open': '設定',
    '#case-title': '設定',
    '#case-figure': '図について',
    '#start-range': '調べるのは、このMacが直接つながっている範囲だけです。',
    '#auto-start-name': mac.autoStart,
    '#auto-start-note': '窓は出さず、メニューバーのアイコンだけで始めます。'
  },
  /** 並びの中身を、まるごと入れ替える。 */
  lists: {
    '#case-notes': [
      '図は、見本の形です。お使いのMacの中身とは、部品の位置や数が違うことがあります。',
      'チップの数字は、チップの中でいちばん熱い所の温度です。',
      '熱の広がりと信号の動きは演出です。測定値ではありません。'
    ]
  },
  hidden: ['#case-fields'],
  /** macOSの「ローカルネットワーク」の許可がないときの案内。 */
  permission: `「システム設定」の「プライバシーとセキュリティ」にある「ローカルネットワーク」で、${APP_NAME}をオンにしてください。`
} as const

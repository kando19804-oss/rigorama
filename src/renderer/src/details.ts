import { KIND_LABELS, type Device } from '../../shared/network'
import { RANDOM_MAC_NOTE, type Confidence } from '../../shared/scan-result'
import { create } from './dom'

const CONFIDENCE_LABELS: Record<Confidence, string> = { high: '高', medium: '中', low: '低' }

type Row = readonly [label: string, value: string | null]

/** 選んだ機器の詳細。隠すときは、メーカー名や型番も手がかりになるので種類だけにする。 */
export function renderDetails(device: Device, masked: boolean): Node[] {
  const d = device.scanned
  const guessed = d?.kind === device.kind && d.confidence !== null
  const kind =
    KIND_LABELS[device.kind] +
    (guessed ? `(確度: ${CONFIDENCE_LABELS[d.confidence!]})` : '') +
    (d && d.kind !== device.kind ? '(自分で設定)' : '')
  if (masked) {
    return [rows([['種類', kind]]), create('p', '', '名前やアドレスなどは隠しています。')]
  }
  if (!d) return [rows([['種類', kind]]), create('p', '', '手で追加した機器です。')]
  return [
    rows([
      ['種類', kind],
      ['根拠', guessed ? d.evidence.slice(0, 3).join('、') : null],
      // 名乗った名前は偽れるので、MACから分かったメーカーと分けて出す
      ['メーカー', d.vendor ?? (d.manufacturer ? null : '不明')],
      ['名乗ったメーカー', d.manufacturer !== d.vendor ? d.manufacturer : null],
      ['型番', d.model],
      ['ホスト名', d.hostnames.join('、')],
      ['IP', d.ips.length > 1 ? d.ips.join('、') : null],
      ['MAC', d.mac ? d.mac + (d.randomMac ? '(ランダム)' : '') : '不明']
    ]),
    ...(d.randomMac ? [create('p', '', `${RANDOM_MAC_NOTE}。`)] : [])
  ]
}

function rows(items: readonly Row[]): HTMLElement {
  const list = create('dl', '')
  for (const [label, value] of items) {
    if (value) list.append(create('dt', '', label), create('dd', '', value))
  }
  return list
}

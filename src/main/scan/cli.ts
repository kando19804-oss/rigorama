import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { parseArgs } from 'node:util'
import { KIND_LABELS } from '../../shared/network'
import {
  CONSENT_NOTICE,
  RANDOM_MAC_NOTE,
  type Confidence,
  type ScanResult
} from '../../shared/scan-result'
import { portLabel, type ScanTarget } from './interfaces'
import { formatRange } from './ipv4'
import { createVendorLookup } from './mac'
import { findTargets, scan } from './scan'

// 画面なしでスキャンを試すためのコマンド。結果のJSONは--outに書き、表は画面に出す。

const CONFIDENCE_LABELS: Record<Confidence, string> = { high: '高', medium: '中', low: '低' }

/** 全角文字を2文字分として数え、列をそろえる。 */
function pad(text: string, width: number): string {
  let used = 0
  let out = ''
  for (const c of text) {
    const w = /[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\uff00-\uff60\uffe0-\uffe6]/.test(c) ? 2 : 1
    if (used + w > width) break
    used += w
    out += c
  }
  return out + ' '.repeat(width - used + 2)
}

function chooseTarget(targets: ScanTarget[], choice: string | undefined): ScanTarget | null {
  if (choice === undefined) return targets.length === 1 ? targets[0]! : null
  return targets.find((t, i) => [t.interfaceName, t.portName].includes(choice) || String(i + 1) === choice) ?? null
}

function printTable({ devices, network, durationSeconds, warnings }: ScanResult): void {
  const row = (cells: string[]): string =>
    [16, 20, 30, 28, 17].map((width, i) => pad(cells[i]!, width)).join('')
  console.log(row(['IP', '種類(確度)', '名前', 'メーカー', 'MAC']))
  for (const d of devices) {
    const confidence = d.confidence ? `(${CONFIDENCE_LABELS[d.confidence]})` : ''
    const vendor = d.vendor ?? d.manufacturer ?? '不明'
    console.log(
      row([
        d.ips.join(' '),
        KIND_LABELS[d.kind] + confidence,
        d.name ?? '-',
        d.randomMac ? `${vendor} ※` : vendor,
        d.mac ?? '-'
      ])
    )
  }
  if (devices.some((d) => d.randomMac)) console.log(`※ ${RANDOM_MAC_NOTE}`)
  console.log(`\n${network.range} で${devices.length}台を検出(${durationSeconds.toFixed(1)}秒)`)
  for (const warning of warnings) console.log(`注意: ${warning}`)
}

async function main(): Promise<number> {
  const { values } = parseArgs({
    options: { interface: { type: 'string' }, out: { type: 'string' } }
  })
  const targets = await findTargets()
  if (!targets.length) {
    console.error('スキャンできるネットワークが見つからない。Wi-FiやLANケーブルを確認してください')
    return 1
  }
  const target = chooseTarget(targets, values.interface)
  if (!target) {
    console.error('スキャンするネットワークを、--interface に番号か名前で指定してください')
    targets.forEach((t, i) => {
      const exit = t.gateway ? `ルーター ${t.gateway}` : 'ルーターなし'
      console.error(`  ${i + 1}: ${portLabel(t)}  ${formatRange(t.range)}  ${exit}`)
    })
    return 2
  }

  console.log(`${CONSENT_NOTICE}\n${portLabel(target)} をスキャン中...\n`)
  const oui = await readFile(join(__dirname, '../../data/oui.txt'), 'utf8')
  const result = await scan(target, createVendorLookup(oui))
  printTable(result)
  if (values.out) {
    await mkdir(dirname(values.out), { recursive: true })
    await writeFile(values.out, JSON.stringify(result, null, 2) + '\n')
    console.log(`JSON: ${values.out}`)
  }
  return 0
}

main().then(
  (code) => (process.exitCode = code),
  (error: unknown) => {
    console.error(error)
    process.exitCode = 1
  }
)

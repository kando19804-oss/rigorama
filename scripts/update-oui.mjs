// MACアドレスの先頭からメーカー名を引くデータ(data/oui.txt)を、IEEEの公開リストから作り直す。
// 使い方: node scripts/update-oui.mjs [ダウンロード済みのCSVがあるフォルダ]
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

const LISTS = { 'oui.csv': 'oui/oui.csv', 'mam.csv': 'oui28/mam.csv', 'oui36.csv': 'oui36/oui36.csv' }
const localDir = process.argv[2]

async function load([file, path]) {
  if (localDir) return readFile(join(localDir, file), 'utf8')
  const response = await fetch(`https://standards-oui.ieee.org/${path}`)
  if (!response.ok) throw new Error(`${path}: HTTP ${response.status}`)
  return response.text()
}

function parseCsv(text) {
  const rows = []
  let row = []
  for (const [, quoted, plain, end] of text.matchAll(/(?:"((?:[^"]|"")*)"|([^",\r\n]*))(,|\r?\n|$)/g)) {
    row.push(quoted === undefined ? plain : quoted.replaceAll('""', '"'))
    if (end === ',') continue
    if (row.length > 1) rows.push(row)
    row = []
  }
  return rows
}

const vendors = new Map()
for (const text of await Promise.all(Object.entries(LISTS).map(load))) {
  for (const [, prefix, name] of parseCsv(text).slice(1)) {
    const vendor = name.replace(/\s+/g, ' ').trim()
    // 非公開の割り当てと、さらに細かい割り当てへの親は、メーカー名として使えない
    if (!vendor || vendor === 'Private' || vendor === 'IEEE Registration Authority') continue
    if (!/^[0-9A-F]{6,9}$/.test(prefix)) throw new Error(`想定外の番号: ${prefix}`)
    if (!vendors.has(prefix)) vendors.set(prefix, vendor)
  }
}
if (vendors.size < 40000) throw new Error(`件数が少なすぎる: ${vendors.size}`)
const lines = [...vendors].sort(([a], [b]) => (a < b ? -1 : 1)).map(([p, v]) => `${p}\t${v}`)
await writeFile(new URL('../data/oui.txt', import.meta.url), lines.join('\n') + '\n')
console.log(`${vendors.size}件を書き出した`)

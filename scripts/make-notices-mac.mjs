// Mac版が使っている部品のライセンスを、1つの文書(data/third-party-notices-mac.txt)にまとめる。
// Windows版と違い、温度を読む補助プログラムの部品は入らない。使い方: npm ci の後に、node scripts/make-notices-mac.mjs
import { readFile, writeFile } from 'node:fs/promises'

const root = new URL('../', import.meta.url)
const local = async (path) => (await readFile(new URL(path, root), 'utf8')).replace(/\r\n/g, '\n').trim()

/** 名前、入手先、ライセンス名、全文の場所。 */
const parts = [
  ['mediabunny', 'https://github.com/Vanilagy/mediabunny', 'Mozilla Public License 2.0', 'LICENSE'],
  ['@fontsource/ibm-plex-sans-jp', 'https://github.com/IBM/plex', 'SIL Open Font License 1.1', 'LICENSE'],
  ['koffi', 'https://koffi.dev/', 'MIT License', 'LICENSE.txt']
]
const NOTES = { mediabunny: '変更せずに使っています。ソースコードは、上のページから入手できます。' }

const body = await Promise.all(
  parts.map(async ([name, url, license, file]) => {
    const { version } = JSON.parse(await local(`node_modules/${name}/package.json`))
    const text = await local(`node_modules/${name}/${file}`)
    const note = NOTES[name] ? [NOTES[name]] : []
    return ['='.repeat(72), `${name} ${version}\n  ${url}`, '', `ライセンス: ${license}`, ...note, '', text].join('\n')
  })
)
const intro = `このアプリは、次の部品を使っています。

ElectronとChromiumのライセンスは、アプリの中の Contents/Resources にある
LICENSE.electron.txt と LICENSES.chromium.html に入っています。
(Finderでアプリを右クリックし、「パッケージの内容を表示」を選ぶと開けます)
MACアドレスのメーカー名には、IEEEが公開している一覧を使っています。
`
await writeFile(new URL('data/third-party-notices-mac.txt', root), [intro, ...body].join('\n') + '\n')
console.log(`${parts.length}個の部品をまとめた`)

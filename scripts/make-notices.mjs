// 使っている部品のライセンスを1つの文書(data/third-party-notices.txt)にまとめる。
// 使い方: npm install と npm run build:helper の後に、node scripts/make-notices.mjs
import { readFile, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'

const root = new URL('../', import.meta.url)
const read = async (path) => (await readFile(path, 'utf8')).replace(/\r\n/g, '\n').trim()
const local = (path) => read(new URL(path, root))
const json = async (path) => JSON.parse(await local(path))
const nuget = (path) => read(join(homedir(), '.nuget/packages', path))

const lock = await json('helper/packages.lock.json')
const nugetVersions = Object.assign({}, ...Object.values(lock.dependencies))
const net = (name) => [name, nugetVersions[name].resolved]
const npm = async (name) => [name, (await json(`node_modules/${name}/package.json`)).version]

const mit = await nuget('system.security.accesscontrol/6.0.0/LICENSE.TXT')
const mpl = await local('node_modules/mediabunny/LICENSE')
const lgpl = await local('licenses/LGPL-2.1.txt')
const [hidName, hidVersion] = net('HidSharp')

/** [名前, 版]の並び、ライセンス名、入手先、全文。 */
const groups = [
  {
    items: [
      [...(await npm('mediabunny')), 'https://github.com/Vanilagy/mediabunny'],
      [...net('LibreHardwareMonitorLib'), 'https://github.com/LibreHardwareMonitor/LibreHardwareMonitor'],
      [...net('BlackSharp.Core'), 'https://github.com/Blacktempel/BlackSharp'],
      [...net('DiskInfoToolkit'), 'https://github.com/Blacktempel/DiskInfoToolkit'],
      [...net('RAMSPDToolkit-NDD'), 'https://github.com/Blacktempel/RAMSPDToolkit']
    ],
    license: 'Mozilla Public License 2.0',
    note: '変更せずに使っています。ソースコードは、上の各ページから入手できます。',
    text: mpl
  },
  {
    items: [['PawnIO.Modules', 'LibreHardwareMonitorLibに含まれる版', 'https://github.com/namazso/PawnIO.Modules']],
    license: 'GNU Lesser General Public License 2.1',
    note: '変更せずに使っています。ソースコードは、上のページから入手できます。',
    text: lgpl
  },
  {
    items: [[...(await npm('@fontsource/ibm-plex-sans-jp')), 'https://github.com/IBM/plex']],
    license: 'SIL Open Font License 1.1',
    text: await local('node_modules/@fontsource/ibm-plex-sans-jp/LICENSE')
  },
  {
    items: [[...(await npm('koffi')), 'https://koffi.dev/']],
    license: 'MIT License',
    text: await local('node_modules/koffi/LICENSE.txt')
  },
  {
    items: [[hidName, hidVersion, 'https://software.seekye.com/hidsharp']],
    license: 'Apache License 2.0',
    text: await nuget(`hidsharp/${hidVersion}/LICENSE.txt`)
  },
  {
    items: Object.keys(nugetVersions)
      .filter((name) => name.startsWith('System.'))
      .map((name) => [...net(name), 'https://github.com/dotnet']),
    license: 'MIT License',
    text: mit
  }
]

const line = '='.repeat(72)
const body = groups.map(({ items, license, note, text }) =>
  [
    line,
    ...items.map(([name, version, url]) => `${name} ${version}\n  ${url}`),
    '',
    `ライセンス: ${license}`,
    ...(note ? [note] : []),
    '',
    text
  ].join('\n')
)
const intro = `このアプリは、次の部品を使っています。

ElectronとChromiumのライセンスは、アプリのフォルダにある
LICENSE.electron.txt と LICENSES.chromium.html に入っています。
MACアドレスのメーカー名には、IEEEが公開している一覧を使っています。
`
await writeFile(new URL('data/third-party-notices.txt', root), [intro, ...body].join('\n') + '\n')
console.log(`${groups.flatMap((g) => g.items).length}個の部品をまとめた`)

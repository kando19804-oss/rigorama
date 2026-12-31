import { join } from 'node:path'
import { stampApp } from './scripts/mach-uuid.ts'
import { APP_ID, APP_NAME, EXE_NAME } from './src/shared/app.ts'

/** ほかのOSだけで使うファイル。 */
const OTHER_FILES =
  process.platform === 'darwin'
    ? ['!data/*.ico', '!data/third-party-notices.txt']
    : ['!data/*Template*.png', '!data/third-party-notices-mac.txt']

/** macOSの許可画面に出る、使う理由。 */
const NETWORK_REASON =
  '「ネットワークを調べる」を押したときに、家の中の機器を探すために使います。結果は、外部に送信しません。'
const FOLDER_REASON =
  '「ディスクの街を見る」を押したときに、フォルダーとファイルの名前と大きさを読むために使います。中身は開きません。'

/** @type {import('electron-builder').Configuration} */
export default {
  appId: APP_ID,
  productName: APP_NAME,
  directories: { output: 'dist', buildResources: 'build' },
  // コマンド版のスキャンは開発用なので入れない
  // winやmacの中に、除くものだけを書くと、フォルダーの中身がすべて入ってしまうので、ここにまとめる
  files: ['out/**', '!out/main/scan.js', 'data/**', ...OTHER_FILES, 'package.json'],
  electronLanguages: ['ja', 'en-US'],
  npmRebuild: false,
  async afterPack({ electronPlatformName, appOutDir, packager }) {
    if (electronPlatformName !== 'darwin') return
    await stampApp(join(appOutDir, `${APP_NAME}.app`), APP_NAME, packager.appInfo.version)
  },
  publish: null,
  win: {
    target: [{ target: 'nsis', arch: ['x64'] }],
    icon: 'build/icon.ico',
    executableName: EXE_NAME,
    // 温度を読む補助プログラム。別のプログラムとして起動するので、外に置く
    extraResources: [{ from: 'helper/bin/Release/net48/win-x64', to: 'helper' }]
  },
  mac: {
    target: [{ target: 'dmg', arch: ['arm64'] }],
    icon: 'build/icon.icns',
    category: 'public.app-category.utilities',
    electronLanguages: ['ja', 'en'],
    // Windowsでは、アプリのフォルダーに自動で入る
    extraResources: [
      { from: 'node_modules/electron/dist/LICENSE', to: 'LICENSE.electron.txt' },
      { from: 'node_modules/electron/dist/LICENSES.chromium.html', to: 'LICENSES.chromium.html' }
    ],
    // Appleに登録した署名はない。「-」は、壊れていないことだけを確かめられる、その場の署名
    identity: '-',
    notarize: false,
    hardenedRuntime: true,
    entitlements: 'build/entitlements.mac.plist',
    entitlementsInherit: 'build/entitlements.mac.plist',
    extendInfo: {
      CFBundleDevelopmentRegion: 'ja',
      NSLocalNetworkUsageDescription: NETWORK_REASON,
      NSDesktopFolderUsageDescription: FOLDER_REASON,
      NSDocumentsFolderUsageDescription: FOLDER_REASON,
      NSDownloadsFolderUsageDescription: FOLDER_REASON,
      NSRemovableVolumesUsageDescription: FOLDER_REASON,
      NSFileProviderDomainUsageDescription: FOLDER_REASON,
      NSAppDataUsageDescription: FOLDER_REASON
    }
  },
  dmg: {
    artifactName: '${productName}-${version}-${arch}.${ext}',
    title: '${productName} ${version}'
  },
  nsis: {
    oneClick: false,
    // 補助プログラムは管理者権限で動く。ほかのプログラムに書き換えられないように、
    // 管理者しか書き込めないProgram Filesに入れ、場所は変えさせない
    perMachine: true,
    allowToChangeInstallationDirectory: false,
    installerLanguages: ['ja_JP'],
    language: '1041',
    artifactName: '${productName}-Setup-${version}.${ext}',
    // 直した内容は消さない。入れ直しても続きから使える
    deleteAppDataOnUninstall: false
  },
  // 使わない機能を閉じ、アプリの中身が書き換えられていたら動かないようにする
  electronFuses: {
    runAsNode: false,
    enableNodeOptionsEnvironmentVariable: false,
    enableNodeCliInspectArguments: false,
    enableEmbeddedAsarIntegrityValidation: true,
    onlyLoadAppFromAsar: true
  }
}

import { APP_ID, APP_NAME, EXE_NAME } from './src/shared/app.ts'

/** @type {import('electron-builder').Configuration} */
export default {
  appId: APP_ID,
  productName: APP_NAME,
  directories: { output: 'dist', buildResources: 'build' },
  // コマンド版のスキャンは開発用なので入れない
  files: ['out/**', '!out/main/scan.js', 'data/**', 'package.json'],
  // 温度を読む補助プログラム。別のプログラムとして起動するので、外に置く
  extraResources: [{ from: 'helper/bin/Release/net48/win-x64', to: 'helper' }],
  electronLanguages: ['ja', 'en-US'],
  npmRebuild: false,
  publish: null,
  win: {
    target: [{ target: 'nsis', arch: ['x64'] }],
    icon: 'build/icon.ico',
    executableName: EXE_NAME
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

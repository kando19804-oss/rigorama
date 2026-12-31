import { defineConfig } from 'electron-vite'
import type { Plugin } from 'vite'
import { version } from './package.json'
import { APP_NAME, COPYRIGHT, MAKER } from './src/shared/app'

// 完成版の画面は、同梱したファイル以外を読み込めず、外部にも通信できないようにする。
// 開発中はViteの自動更新が動かなくなるため付けない。
const CSP = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self'",
  "font-src 'self'",
  "img-src 'self'",
  "base-uri 'none'",
  "form-action 'none'"
].join('; ')

const contentSecurityPolicy: Plugin = {
  name: 'rigorama-csp',
  apply: 'build',
  transformIndexHtml: () => [
    {
      tag: 'meta',
      attrs: { 'http-equiv': 'Content-Security-Policy', content: CSP },
      injectTo: 'head-prepend'
    }
  ]
}

const appInfo: Plugin = {
  name: 'rigorama-info',
  transformIndexHtml: (html) =>
    html
      .replaceAll('%APP_NAME%', APP_NAME)
      .replaceAll('%APP_VERSION%', version)
      .replaceAll('%MAKER%', MAKER)
      .replaceAll('%COPYRIGHT%', COPYRIGHT.replace('&', '&amp;'))
}

export default defineConfig({
  main: {
    build: {
      rolldownOptions: {
        input: {
          index: 'src/main/index.ts',
          city: 'src/main/city/worker.ts',
          scan: 'src/main/scan/cli.ts'
        }
      }
    }
  },
  preload: {
    build: {
      // 画面の守り(sandbox)の中では、分かれたファイルを読み込めないので、それぞれ1つにまとめる
      isolatedEntries: true,
      externalizeDeps: false,
      rolldownOptions: { input: { index: 'src/preload/index.ts', wall: 'src/preload/wall.ts' } }
    }
  },
  renderer: {
    plugins: [appInfo, contentSecurityPolicy],
    // 小さいフォントがdata:URLに変換されると、上のCSPで止まってしまう
    build: {
      assetsInlineLimit: 0,
      rolldownOptions: { input: { index: 'src/renderer/index.html', wall: 'src/renderer/wall.html' } }
    }
  }
})

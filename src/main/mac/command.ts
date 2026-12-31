import { execFile, execFileSync } from 'node:child_process'

/** 名前の日本語が、記号に置き換わらないようにする。ほかの設定は渡さない。 */
const OPTIONS = { encoding: 'utf8', env: { LC_ALL: 'en_US.UTF-8' }, maxBuffer: 2 ** 24 } as const

/** macOSの標準コマンドを、場所まで指定して動かし、出力を受け取る。シェルは通さない。 */
export const readCommand = (path: string, args: string[], timeout: number): Promise<string> =>
  new Promise((resolve, reject) => {
    execFile(path, args, { ...OPTIONS, timeout }, (error, stdout) => (error ? reject(error) : resolve(stdout)))
  })

/** 終わるまで、アプリの本体を止めて待つ。すぐに終わるものだけに使う。 */
export const readCommandNow = (path: string, args: string[], timeout: number): string =>
  execFileSync(path, args, { ...OPTIONS, timeout, stdio: ['ignore', 'pipe', 'ignore'] })

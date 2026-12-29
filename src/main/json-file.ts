import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

/** 1つのJSONファイルの読み書き。書き込みは順番に行い、いつも最後の内容が残るようにする。 */
export class JsonFile<T> {
  private writing: Promise<void> = Promise.resolve()

  constructor(
    private readonly file: string,
    private readonly parse: (data: unknown) => T
  ) {}

  /** まだ保存していないか、壊れていればnull。壊れたファイルは上書きせず、別の名前で残す。 */
  async read(): Promise<T | null> {
    await this.idle()
    let content: string
    try {
      content = await retryWhileBusy(() => readFile(this.file, 'utf8'))
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
      throw error
    }
    try {
      return this.parse(JSON.parse(content))
    } catch (error) {
      const backup = `${this.file}.broken-${Date.now()}`
      console.error(`保存した内容を読めないので、${backup} に移した:`, error)
      await retryWhileBusy(() => rename(this.file, backup))
      return null
    }
  }

  write(data: unknown): Promise<void> {
    // 呼ばれた時点の内容を書く。前の書き込みが失敗していても続ける
    const content = JSON.stringify(data, null, 2) + '\n'
    const write = this.idle().then(() => this.replace(content))
    this.writing = write
    return write
  }

  /** 書き込みが終わるのを待つ。アプリを閉じる前に使う。 */
  async idle(): Promise<void> {
    await this.writing.catch(() => {})
  }

  /** 途中で落ちても元のファイルが壊れないように、別のファイルに書いてから入れ替える。 */
  private async replace(content: string): Promise<void> {
    const temporary = `${this.file}.tmp`
    await mkdir(dirname(this.file), { recursive: true })
    // 直後に電源が切れても空のファイルにならないように、ディスクに書き終えてから入れ替える
    await retryWhileBusy(() => writeFile(temporary, content, { flush: true }))
    await retryWhileBusy(() => rename(temporary, this.file))
  }
}

const BUSY_CODES = new Set(['EPERM', 'EACCES', 'EBUSY'])

/** ウイルス対策やバックアップのソフトがファイルを開いている間は失敗するので、少し待ってやり直す。 */
async function retryWhileBusy<T>(work: () => Promise<T>): Promise<T> {
  for (const wait of [50, 100, 200, 400, 800]) {
    try {
      return await work()
    } catch (error) {
      if (!BUSY_CODES.has((error as NodeJS.ErrnoException).code ?? '')) throw error
    }
    await sleep(wait)
  }
  return work()
}

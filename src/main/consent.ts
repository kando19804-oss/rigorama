import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'

/** 「自分が管理するネットワークで使う」ことへの同意の記録。 */
export class Consent {
  constructor(private readonly file: string) {}

  async given(): Promise<boolean> {
    try {
      const saved: unknown = JSON.parse(await readFile(this.file, 'utf8'))
      return typeof saved === 'object' && saved !== null && 'consentedAt' in saved
    } catch {
      return false // まだないか、壊れている。もう一度同意してもらう
    }
  }

  async give(): Promise<void> {
    await mkdir(dirname(this.file), { recursive: true })
    await writeFile(this.file, JSON.stringify({ consentedAt: new Date().toISOString() }) + '\n')
  }
}

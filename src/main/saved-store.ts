import { emptySaved, parseSaved, type SavedNetwork } from '../shared/saved'
import { record, text } from '../shared/validate'
import { JsonFile } from './json-file'

type Networks = Map<string, SavedNetwork>

function parseFile(data: unknown): Networks {
  const { networks } = record(data, 'ファイル')
  return new Map(
    Object.entries(record(networks, 'networks')).map(([k, v]) => [k, parseSaved(v, k)])
  )
}

/** 直した内容を、ネットワークごとにこのPCのファイルへ保存する。 */
export class SavedStore {
  private readonly file: JsonFile<Networks>
  private networks: Promise<Networks> | null = null

  constructor(path: string) {
    this.file = new JsonFile(path, parseFile)
  }

  async load(key: unknown): Promise<SavedNetwork> {
    return (await this.all()).get(text(key, 'key')) ?? emptySaved()
  }

  async save(key: unknown, data: unknown): Promise<void> {
    const saved = parseSaved(data)
    const networks = await this.all()
    networks.set(text(key, 'key'), saved)
    await this.file.write({ version: 1, networks: Object.fromEntries(networks) })
  }

  idle(): Promise<void> {
    return this.file.idle()
  }

  private all(): Promise<Networks> {
    this.networks ??= this.file.read().then(
      (networks) => networks ?? new Map(),
      (error: unknown) => {
        this.networks = null // 次に呼ばれたら、もう一度読んでみる
        throw error
      }
    )
    return this.networks
  }
}

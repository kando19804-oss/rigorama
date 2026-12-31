import { execFile } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { createServer, type Server, type Socket } from 'node:net'
import { setTimeout as sleep } from 'node:timers/promises'
import type { SensorStatus } from '../../shared/ipc'
import { parsePumpChoice, type FanPort } from '../../shared/pc'
import { fail, finite, record } from '../../shared/validate'
import { cleanText } from '../scan/text'

/** 管理者権限の補助プログラムから届く値。 */
export interface SensorReading {
  cpuTemperature: number | null
  /** マザーボードのファンの端子。止まっているか、つながっていない端子は0rpm。 */
  fans: FanPort[]
}

/** 補助プログラムの終了コード。 */
const EXIT: ReadonlyMap<number, SensorStatus> = new Map([
  [0, 'running'],
  [3, 'no-driver'],
  [4, 'denied']
])
/** 許可された後、最初の値が届くまで待つ時間(ミリ秒)。 */
const CONNECT_TIMEOUT = 15000
/** これより古い値は、今の値として出さない(ミリ秒)。 */
const MAX_AGE = 5000
const MAX_LINE = 5000
/** ありえる値の上限。ファンは、これを超えたら読み取りの間違いと見なす。 */
const MAX_TEMPERATURE = 150
const MAX_FAN_SPEED = 20000
/** これより遅ければ、止まっていると見なす。わずかな値が残る端子がある。 */
const MIN_FAN_SPEED = 10
const MAX_FANS = 32
/** 正しい値がまだ届いていない接続を、同時にいくつまで待つか。 */
const MAX_CANDIDATES = 32

/** pipeは、補助プログラムに値を送らせる先の名前。終了コードを返す。 */
export type Launch = (pipe: string) => Promise<number>

export const launchHelper =
  (path: string): Launch =>
  (pipe) =>
    new Promise((resolve) => {
      // 許可画面が閉じるまで終わらないので、時間切れは付けない
      execFile(path, ['request', pipe], { windowsHide: true }, (error) => {
        resolve(error ? (typeof error.code === 'number' ? error.code : 1) : 0)
      })
    })

/** 補助プログラムを動かし、届いた値のうち新しいものを持っておく。 */
export class SensorHelper {
  private server: Server | null = null
  /** 正しい値を送ってきた相手。 */
  private socket: Socket | null = null
  private readonly candidates = new Set<Socket>()
  private latest: { reading: SensorReading; at: number } | null = null

  constructor(
    private readonly launch: Launch,
    /** 補助プログラムが、止めていないのに終わったとき。 */
    private readonly onLost: () => void,
    private readonly connectTimeout = CONNECT_TIMEOUT
  ) {}

  /** 値が届いているか。 */
  get running(): boolean {
    return this.latest !== null
  }

  async start(): Promise<SensorStatus> {
    if (this.server) return this.latest ? 'running' : 'failed'
    // 名前を毎回変えて、ほかのプログラムに先回りされないようにする
    const pipe = `rigorama-${randomBytes(16).toString('hex')}`
    const server = createServer()
    this.server = server
    let launched = false
    try {
      await new Promise<void>((resolve, reject) => {
        server.once('error', reject)
        server.listen(`\\\\.\\pipe\\${pipe}`, resolve)
      })
      const first = this.receive(server, () => launched)
      const status = EXIT.get(await this.launch(pipe)) ?? 'failed'
      if (status !== 'running') {
        this.stop(server)
        return status
      }
      launched = true
      // 許可を待つ時間は含めず、許可された後だけ時間を区切る
      const arrived = await Promise.race([first, sleep(this.connectTimeout, false, { ref: false })])
      if (arrived && this.server === server) return 'running'
      this.stop(server)
      return 'failed'
    } catch (error) {
      console.error('温度の読み取りを始められない:', error)
      this.stop(server)
      return 'failed'
    }
  }

  /** つながりを切ると、補助プログラムは自分で終わる。すでに次を始めていたら、そちらは止めない。 */
  stop(server = this.server): void {
    if (!server || server !== this.server) return
    const sockets = [...this.candidates, ...(this.socket ? [this.socket] : [])]
    this.server = this.socket = this.latest = null
    this.candidates.clear()
    for (const socket of sockets) socket.destroy()
    server.close()
  }

  read(): SensorReading | null {
    if (!this.latest || Date.now() - this.latest.at > MAX_AGE) return null
    return this.latest.reading
  }

  /**
   * 値を受け取り始める。最初の値が届いたらtrueになる。その前に止められたか、
   * 補助プログラムを起動した後で、つないできた相手がみんな切れたらfalseになる。
   */
  private receive(server: Server, launched: () => boolean): Promise<boolean> {
    return new Promise((resolve) => {
      server.once('close', () => resolve(false))
      server.on('connection', (socket) => {
        // 相手が決まった後は受け付けない。決まるまでは、黙ってつなぐだけの相手に枠を取らせない
        if (this.server !== server || this.socket) {
          socket.destroy()
          return
        }
        this.candidates.add(socket)
        const [oldest] = this.candidates
        if (this.candidates.size > MAX_CANDIDATES) oldest!.destroy()
        let rest = ''
        socket.setEncoding('utf8')
        socket.on('data', (text: string) => {
          const lines = (rest + text).split('\n')
          rest = lines.pop()!
          if (rest.length > MAX_LINE) socket.destroy()
          for (const line of lines) {
            const reading = parseReading(line)
            if (!reading) continue
            if (!this.socket && this.candidates.has(socket)) this.choose(socket)
            if (this.socket !== socket) return
            this.latest = { reading, at: Date.now() }
            resolve(true)
          }
        })
        socket.on('error', () => {})
        socket.on('close', () => {
          this.candidates.delete(socket)
          if (!this.socket && !this.candidates.size && launched()) resolve(false)
          if (this.socket !== socket) return // 自分で止めたか、選ばなかった相手
          this.stop()
          this.onLost()
        })
      })
    })
  }

  /** 正しい値を最初に送ってきた相手に決め、ほかの接続は切る。 */
  private choose(socket: Socket): void {
    this.candidates.delete(socket)
    this.socket = socket
    for (const other of this.candidates) other.destroy()
    this.candidates.clear()
  }
}

/** 決まった形の値だけを受け取る。ファンは読み間違いが混ざりやすいので、おかしな値だけを除く。 */
export function parseReading(line: string): SensorReading | null {
  if (line.length > MAX_LINE) return null
  let data: unknown
  try {
    data = JSON.parse(line)
  } catch {
    return null
  }
  if (typeof data !== 'object' || data === null || !('cpu' in data) || !('fans' in data)) return null
  const { cpu, fans } = data
  if (cpu !== null && !(typeof cpu === 'number' && cpu >= 0 && cpu <= MAX_TEMPERATURE)) return null
  if (!Array.isArray(fans) || fans.length > MAX_FANS) return null
  try {
    return { cpuTemperature: cpu, fans: fans.map(parsePort).filter((f) => f.rpm >= 0 && f.rpm <= MAX_FAN_SPEED) }
  } catch {
    return null
  }
}

function parsePort(input: unknown): FanPort {
  const rpm = finite(record(input, 'fan').rpm, 'fan.rpm')
  const { id, name } = parsePumpChoice(input, 'fan')
  const shown = cleanText(name) ?? fail('fan.name', '空にできない')
  return {
    id,
    // マザーボードを知らないときの名前は「Fan #2」のような番号になる
    name: shown.replace(/^Fan #(\d+)$/, '端子$1'),
    rpm: rpm >= 0 && rpm < MIN_FAN_SPEED ? 0 : rpm
  }
}

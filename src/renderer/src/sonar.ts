/** 走査の輪に合わせて鳴らす、潜水艦のソナーのような短い音。音のファイルは持たず、その場で計算して作る。 */

/** 音の高さ(Hz)。鳴っている間に、わずかに下がる。 */
const PITCH = 1420
const PITCH_END = 1390
/** 消えるまでの時間(秒)。 */
const DECAY = 0.55
const ATTACK = 0.012
/** 1オクターブ上を混ぜる量。 */
const OVERTONE = 0.05
const LOUDNESS = 0.55
const VOLUME = 0.35
/** 海の中のような響きの強さと長さ(秒)。 */
const ECHO = 0.35
const ECHO_TIME = 3.2
/** 響きが消えてから、音の出口を休ませる(ミリ秒)。 */
const REST_AFTER = 4000

interface Output {
  context: AudioContext
  dry: GainNode
  echo: ConvolverNode
}

/** 輪を出す画面から使う分。 */
export type RingSound = Pick<Sonar, 'prepare' | 'ping'>

export class Sonar {
  private output: Output | null = null
  private rest: ReturnType<typeof setTimeout> | undefined

  constructor(private on: boolean) {}

  /** 切ると、鳴っている音もすぐに止める。 */
  setOn(on: boolean): void {
    this.on = on
    if (on) this.prepare()
    else this.close()
  }

  /** もうすぐ鳴らす。初めて音の出口を開くときは0.1秒ほど画面が止まるので、輪が出る前に済ませる。 */
  prepare(): void {
    this.use(() => {})
  }

  /** 1回鳴らす。 */
  ping(): void {
    this.use((output) => sound(output, output.context.currentTime + 0.02))
  }

  /** 音を出せないPCでも、画面はふつうに使えるようにする。 */
  private use(work: (output: Output) => void): void {
    if (!this.on) return
    try {
      this.output ??= openOutput()
      const { context } = this.output
      void context.resume().catch(() => {})
      work(this.output)
      clearTimeout(this.rest)
      this.rest = setTimeout(() => void context.suspend().catch(() => {}), REST_AFTER)
    } catch (error) {
      console.warn('音を鳴らせない:', error)
      this.close()
    }
  }

  private close(): void {
    clearTimeout(this.rest)
    void this.output?.context.close().catch(() => {})
    this.output = null
  }
}

function openOutput(): Output {
  const context = new AudioContext()
  const dry = context.createGain()
  dry.gain.value = VOLUME
  dry.connect(context.createDynamicsCompressor()).connect(context.destination)
  const echo = context.createConvolver()
  echo.buffer = seaEcho(context)
  echo.connect(dry)
  return { context, dry, echo }
}

/** だんだん小さく、こもっていく雑音。これを重ねると、広い水の中で響いたように聞こえる。 */
function seaEcho(context: AudioContext): AudioBuffer {
  const length = Math.floor(context.sampleRate * ECHO_TIME)
  const buffer = context.createBuffer(2, length, context.sampleRate)
  for (let channel = 0; channel < 2; channel++) {
    const data = buffer.getChannelData(channel)
    let low = 0
    for (let i = 0; i < length; i++) {
      const t = i / length
      low += (Math.random() * 2 - 1 - low) * (0.55 - 0.45 * t)
      data[i] = low * (1 - t) ** 3.2
    }
  }
  return buffer
}

function sound({ context, dry, echo }: Output, at: number): void {
  const envelope = context.createGain()
  envelope.gain.setValueAtTime(0, at)
  envelope.gain.linearRampToValueAtTime(LOUDNESS, at + ATTACK)
  envelope.gain.exponentialRampToValueAtTime(0.0004, at + DECAY)
  for (const [octave, amount] of [[1, 1], [2, OVERTONE]] as const) {
    const tone = context.createOscillator()
    tone.frequency.setValueAtTime(PITCH * octave, at)
    tone.frequency.exponentialRampToValueAtTime(PITCH_END * octave, at + DECAY)
    const level = context.createGain()
    level.gain.value = amount
    tone.connect(level).connect(envelope)
    tone.start(at)
    tone.stop(at + DECAY + 0.05)
  }
  const wet = context.createGain()
  wet.gain.value = ECHO
  envelope.connect(dry)
  envelope.connect(wet).connect(echo)
}

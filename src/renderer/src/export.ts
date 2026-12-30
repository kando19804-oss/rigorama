import {
  BufferTarget,
  CanvasSource,
  canEncodeVideo,
  Output,
  QUALITY_VERY_HIGH,
  WebMOutputFormat
} from 'mediabunny'
import { APP_NAME, COPYRIGHT } from '../../shared/app'

const EXPORT_SIZE = { width: 1920, height: 1080 }
/** 1280×720の画面として描き、1.5倍の細かさで書き出す。文字が小さくなりすぎないようにするため。 */
export const EXPORT_RATIO = 1.5
export const EXPORT_WIDTH = EXPORT_SIZE.width / EXPORT_RATIO
export const EXPORT_HEIGHT = EXPORT_SIZE.height / EXPORT_RATIO

export const VIDEO_SECONDS = 10
export const FRAME_RATE = 60
export const EXPORT_FONT = '"IBM Plex Sans JP",sans-serif'

/** 書き出せる画面。 */
export interface ExportScene {
  /** 「隠す」で伏せるものが写るか。 */
  readonly hasNames: boolean
  /** 図に出てくる文字。フォントを先に読んでおくために使う。 */
  readonly text: string
  /** 今の画面を1枚描く。 */
  drawStill(canvas: HTMLCanvasElement, masked: boolean): void
  /** 動画を始める。返した関数を、先頭のコマから順に呼ぶ。 */
  startVideo(canvas: HTMLCanvasElement, masked: boolean): (time: number) => void
}

export async function exportPng(
  canvas: HTMLCanvasElement,
  scene: ExportScene,
  masked: boolean
): Promise<Uint8Array> {
  await loadFonts(scene)
  scene.drawStill(canvas, masked)
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve))
  if (!blob) throw new Error('画像を作れなかった')
  return new Uint8Array(await blob.arrayBuffer())
}

/** 10秒の動画。1コマずつ描くので、PCが遅くてもコマは落ちない。 */
export async function exportWebm(
  canvas: HTMLCanvasElement,
  scene: ExportScene,
  masked: boolean,
  onProgress: (ratio: number) => void,
  signal: AbortSignal
): Promise<Uint8Array> {
  await loadFonts(scene)
  const drawFrame = scene.startVideo(canvas, masked)
  const codec = (await canEncodeVideo('vp9', EXPORT_SIZE)) ? 'vp9' : 'vp8'
  const target = new BufferTarget()
  const output = new Output({ format: new WebMOutputFormat(), target })
  const video = new CanvasSource(canvas, { codec, quality: QUALITY_VERY_HIGH })
  output.addVideoTrack(video, { frameRate: FRAME_RATE })
  try {
    await output.start()
    const frames = VIDEO_SECONDS * FRAME_RATE
    for (let i = 0; i < frames; i++) {
      signal.throwIfAborted()
      drawFrame(i / FRAME_RATE)
      await video.add(i / FRAME_RATE, 1 / FRAME_RATE)
      onProgress((i + 1) / frames)
    }
    await output.finalize()
  } catch (error) {
    await output.cancel().catch(() => {})
    throw error
  }
  return new Uint8Array(target.buffer!)
}

/** 見出しと、その下の小さな文。strongは白く、restは控えめに書く。 */
export function drawHeading(
  canvas: HTMLCanvasElement,
  title: string,
  strong: string,
  rest: string
): void {
  const g = canvas.getContext('2d')!
  g.textAlign = 'left'
  g.fillStyle = '#eefaf9'
  g.font = `700 36px ${EXPORT_FONT}`
  g.fillText(title, 20, 50)
  g.font = `600 14px ${EXPORT_FONT}`
  g.fillText(strong, 21, 76)
  const width = g.measureText(strong).width
  g.fillStyle = '#9dbbc0'
  g.font = `400 14px ${EXPORT_FONT}`
  g.fillText(rest, 21 + width, 76)
}

/** 右下の隅に、アプリの名前と作った人を小さく入れる。人に渡った後でも、何で、だれが作ったかが分かるようにする。 */
export function drawCredit(canvas: HTMLCanvasElement): void {
  const g = canvas.getContext('2d')!
  const right = EXPORT_WIDTH - 20
  const bottom = EXPORT_HEIGHT - 14
  g.textAlign = 'left'
  g.fillStyle = '#9dbbc0'
  g.font = `400 12px ${EXPORT_FONT}`
  const start = right - g.measureText(COPYRIGHT).width
  g.fillText(COPYRIGHT, start, bottom)
  g.fillStyle = '#eefaf9'
  g.font = `600 14px ${EXPORT_FONT}`
  g.fillText(APP_NAME, start - 8 - g.measureText(APP_NAME).width, bottom)
}

/** フォントは使う文字の分だけ後から読まれるので、描く前にそろえておく。 */
async function loadFonts({ text }: ExportScene): Promise<void> {
  await Promise.all(
    [400, 600, 700].map((weight) => document.fonts.load(`${weight} 14px ${EXPORT_FONT}`, text + APP_NAME + COPYRIGHT))
  )
}

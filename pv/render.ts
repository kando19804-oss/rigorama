/** コマを順に描いて、動画か静止画にする。Electronの中で動く。 */
import '@fontsource/ibm-plex-sans-jp/400.css'
import '@fontsource/ibm-plex-sans-jp/600.css'
import '@fontsource/ibm-plex-sans-jp/700.css'
import { CityFilm } from './city'
import { FPS, SECONDS } from './clock'
import { Film } from './film'
import { HowTo } from './howto'
import { HEIGHT, RATIO, WIDTH, type Movie } from './parts'
import { TankFilm } from './tank'
import { WallFilm } from './wall'

// ビルドに取り込まれないように、動かすときに読む
const load = (globalThis as unknown as { require: (name: string) => any }).require
const { ipcRenderer } = load('electron')
const { spawn } = load('node:child_process')
const { writeFileSync, mkdirSync } = load('node:fs')

const MOVIES: Record<string, { create(canvas: HTMLCanvasElement): Promise<Movie> }> = {
  ...{ pv: Film, howto: HowTo, city: CityFilm },
  ...{ tank: TankFilm, wall: WallFilm }
}
/** 描き出す前に、捨てるコマの数。水槽の魚は何コマかに1回だけ描き直すので、つなぎ目でずれないようにする。 */
const WARM_UP = 16
const option = (name: string): string | undefined =>
  process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3)

async function run(): Promise<void> {
  const canvas = document.createElement('canvas')
  canvas.width = WIDTH * RATIO
  canvas.height = HEIGHT * RATIO
  const film: Movie = await (MOVIES[option('movie') ?? 'pv'] ?? Film).create(canvas)
  const out = option('out')!
  const stills = option('stills')

  if (stills) {
    mkdirSync(out, { recursive: true })
    const wanted = new Set(stills.split(',').map((s) => Math.round(Number(s) * FPS)))
    for (let i = 0; i <= Math.max(...wanted); i++) {
      film.step(i)
      if (!wanted.has(i)) continue
      film.draw(i / FPS)
      const blob = await new Promise<Blob>((done) => canvas.toBlob((b) => done(b!)))
      const name = (i / FPS).toFixed(2).padStart(5, '0')
      writeFileSync(`${out}/${name}.png`, new Uint8Array(await blob.arrayBuffer()))
    }
    return
  }

  const from = Number(option('from') ?? 0)
  const to = Number(option('to') ?? SECONDS * FPS)
  const args =
    `-y -loglevel error -f rawvideo -pix_fmt rgba -s ${canvas.width}x${canvas.height} -r ${FPS} -i - ` +
    '-vf scale=out_color_matrix=bt709:out_range=tv,format=yuv420p ' +
    '-color_primaries bt709 -color_trc bt709 -colorspace bt709 -color_range tv ' +
    '-c:v libx264 -preset medium -crf 17 -maxrate 18M -bufsize 27M -profile:v high -g 60'
  const ffmpeg = spawn('ffmpeg', [...args.split(' '), out], { stdio: ['pipe', 'ignore', 'pipe'] })
  ffmpeg.stderr.on('data', (d: unknown) => ipcRenderer.send('log', String(d)))
  const ended = new Promise<number>((done) => ffmpeg.on('close', done))
  const g = canvas.getContext('2d')!
  const started = performance.now()
  for (let i = 0; i < to; i++) {
    film.step(i)
    if (i < from - WARM_UP) continue
    film.draw(i / FPS)
    if (i < from) continue
    const { data } = g.getImageData(0, 0, canvas.width, canvas.height)
    if (!ffmpeg.stdin.write(new Uint8Array(data.buffer))) {
      await new Promise((done) => ffmpeg.stdin.once('drain', done))
    }
  }
  ffmpeg.stdin.end()
  const code = await ended
  ipcRenderer.send('log', `${from}〜${to} ${((performance.now() - started) / 1000).toFixed(1)}秒 ffmpeg ${code}`)
  if (code) throw new Error('ffmpegが失敗した')
}

run().then(
  () => ipcRenderer.send('done', 0),
  (error: unknown) => {
    ipcRenderer.send('log', String((error as Error)?.stack ?? error))
    ipcRenderer.send('done', 1)
  }
)

// PVを作る。使い方: node pv/make.mjs(1本目。pv/out/rigorama-pv.mp4) か node pv/make.mjs howto(使い方。pv/out/rigorama-howto.mp4)か node pv/make.mjs city(ディスクの街。pv/out/rigorama-city.mp4)か node pv/make.mjs tank(プロセスの水槽。pv/out/rigorama-tank.mp4)か node pv/make.mjs wall(動く壁紙と、森と星空。pv/out/rigorama-wall.mp4)
import { execFileSync, spawn } from 'node:child_process'
import { rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { FPS, SECONDS } from './clock.ts'

const SOUNDS = { pv: 'sound.ts', howto: 'howto-sound.ts', city: 'city-sound.ts', tank: 'tank-sound.ts', wall: 'wall-sound.ts' }
const movie = process.argv[2] ?? 'pv'
if (!Object.hasOwn(SOUNDS, movie)) throw new Error(`知らないPV: ${movie}`)
const sound = SOUNDS[movie]
const here = import.meta.dirname
const out = join(here, 'out')
const electron = createRequire(import.meta.url)('electron')
const run = (program, args) =>
  new Promise((done, failed) => {
    const child = spawn(program, args, { stdio: 'inherit', cwd: join(here, '..') })
    child.on('close', (code) => (code ? failed(new Error(`${args[0]} が ${code} で終わった`)) : done()))
  })

execFileSync(process.execPath, ['node_modules/vite/bin/vite.js', 'build', '-c', 'pv/vite.config.mts'], {
  cwd: join(here, '..'),
  stdio: 'inherit'
})

// 映像は時刻だけで決まるので、分けて同時に描いても、つなぎ目は合う
const PARTS = 5
const size = (SECONDS * FPS) / PARTS
const parts = Array.from({ length: PARTS }, (_, i) => join(out, `part${i}.mp4`))
await Promise.all([
  run(process.execPath, ['--no-warnings', join(here, sound), join(out, 'sound.wav')]),
  ...parts.map((path, i) =>
    run(electron, [join(here, 'main.cjs'), `--movie=${movie}`, `--from=${i * size}`, `--to=${(i + 1) * size}`, `--out=${path}`])
  )
])
const list = join(out, 'parts.txt')
writeFileSync(list, parts.map((p) => `file '${p.replaceAll('\\', '/')}'`).join('\n'))
const mix =
  '-c:v copy -af alimiter=limit=0.84:level=disabled:attack=2:release=60 -c:a aac -b:a 256k -ar 48000 -movflags +faststart'
await run('ffmpeg', [
  ...['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', list],
  ...['-i', join(out, 'sound.wav'), '-map', '0:v', '-map', '1:a', ...mix.split(' ')],
  ...['-t', String(SECONDS), join(out, `rigorama-${movie}.mp4`)]
])
for (const path of [...parts, list]) rmSync(path)
rmSync(join(out, 'profile'), { recursive: true, force: true })

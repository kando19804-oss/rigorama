import '@fontsource/ibm-plex-sans-jp/400.css'
import '@fontsource/ibm-plex-sans-jp/600.css'
import '@fontsource/ibm-plex-sans-jp/700.css'
import '../style.css'
import './wall.css'
import type { WallApi } from '../../../shared/ipc'
import type { WallScene } from '../../../shared/wallpaper'
import { WallApps } from './apps'
import { WallPc } from './pc'

/**
 * 次のコマまで休む時間(ミリ秒)。休んだ後の、画面の書き換えに合わせて描く。
 * 毎回の書き換えを受け取ってから捨てるより、休んだほうがCPUを使わない。
 */
const REST = 25
/** 動きを減らす設定のときは、値が変わる早さで描けば足りる。 */
const STILL_REST = 1000
/** 1コマで進める時間の上限(秒)。 */
const MAX_STEP = 0.1

const api = (window as unknown as { rigorama: WallApi }).rigorama
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)')

let pc: WallPc | null = null
let apps: WallApps | null = null
let resting = false
/** 次のコマを頼んであるか。 */
let scheduled = false
let lastFrame = 0

/** 映すものは、窓ができたときに決まる。別のものを映すときは、窓ごと作り直される。 */
function show(sent: WallScene): void {
  const { top, right, bottom, left } = sent.insets
  const fit = (pixels: number): number => pixels / devicePixelRatio
  const insets = { top: fit(top), right: fit(right), bottom: fit(bottom), left: fit(left) }
  const scene = { ...sent, insets }
  for (const side of ['top', 'right', 'bottom', 'left'] as const) {
    document.body.style.setProperty(`--${side}`, `${insets[side]}px`)
  }
  if (!pc && !apps) {
    document.body.classList.add(scene.kind)
    if (scene.kind === 'pc') pc = new WallPc(scene)
    else apps = new WallApps(scene, scene.kind)
  } else (pc ?? apps)!.update(scene)
  resting = scene.resting
  schedule(0) // 休む間も1度は描く。名前を隠したのに、前の絵に残っていると、見えたときに出てしまう
}

function schedule(wait: number): void {
  if (scheduled) return
  scheduled = true
  setTimeout(() => requestAnimationFrame(frame), wait)
}

function frame(now: number): void {
  scheduled = false
  const still = reducedMotion.matches
  const seconds = Math.min(MAX_STEP, (now - lastFrame) / 1000)
  lastFrame = now
  ;(pc ?? apps)?.frame(seconds, still)
  if (!resting) schedule(still ? STILL_REST : REST)
}

api.onPcMetrics((metrics) => pc?.receive(metrics))
api.onProcessUpdate((update) => apps?.receive(update))
api.onScene(show)

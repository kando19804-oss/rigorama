import '@fontsource/ibm-plex-sans-jp/400.css'
import '@fontsource/ibm-plex-sans-jp/600.css'
import '@fontsource/ibm-plex-sans-jp/700.css'
import './style.css'
import type { RigoramaApi } from '../../shared/ipc'
import { APP_PLACES } from '../../shared/processes'
import type { ViewSettings } from '../../shared/view'
import { CITY_TITLE, CityScreen } from './city/screen'
import { create, element } from './dom'
import { ExportDialog } from './export-dialog'
import { HOME_TITLE } from './export-home'
import { HomeScreen } from './home-screen'
import { SideMenu } from './menu'
import { fitPage, onMac, words } from './os'
import { PcScreen } from './pc/screen'
import { Sonar } from './sonar'
import { AppsScreen } from './tank/screen'
import { Transition } from './transition'
import { WallSwitch } from './wall-switch'

declare global {
  interface Window {
    rigorama: RigoramaApi
  }
}

/**
 * 1コマにかける時間の下限(ミリ秒)。リフレッシュレートの高い画面でも、描きすぎないようにする。
 * ほかのアプリを使っている間は、さらに半分に落とす。Macでは、電池の減りを抑えるために、
 * 模型がゆっくり揺れているだけの間も、半分に落とす。
 */
const FRAME_FOCUSED = 1000 / 60
const FRAME_BACKGROUND = 1000 / 30
/** 画面の更新は少し早まることがあるので、その分だけ大目に見る(ミリ秒)。 */
const FRAME_SLACK = 3

const api = window.rigorama
const page = document.body.classList
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)')

async function start(): Promise<void> {
  fitPage(document)
  const [sample, config, savedView, wallState] = await Promise.all([
    api.loadSample(),
    api.loadCase(),
    api.loadView(),
    api.loadWall()
  ])
  let view = savedView
  const keep = (change: Partial<ViewSettings>): void => {
    view = { ...view, ...change }
    api.saveView(view).catch((error: unknown) => console.error(error))
  }
  const menu = new SideMenu(view.menuOpen, (menuOpen) => keep({ menuOpen }))
  const sonar = new Sonar(view.sound)
  // どの画面のメニューにもあり、同じ設定を切り替える
  const soundButtons = document.querySelectorAll('.sound')
  const showSound = (): void => {
    for (const button of soundButtons) button.setAttribute('aria-pressed', String(view.sound))
  }
  for (const button of soundButtons) {
    button.addEventListener('click', () => {
      keep({ sound: !view.sound })
      sonar.setOn(view.sound)
      showSound()
    })
  }
  showSound()
  const closeMenu = (): void => menu.close()
  const city = new CityScreen(
    api,
    () => {
      page.toggle('in-city', city.isOpen)
      showPlace()
    },
    closeMenu,
    sonar
  )
  const apps = new AppsScreen(
    api,
    () => {
      if (apps.isOpen) city.leave() // 街が始まるのを待っていたら、やめる。2つ同時には開かない
      page.toggle('in-tank', apps.isOpen)
      for (const place of APP_PLACES) page.toggle(`at-${place}-place`, apps.isOpen && apps.place === place)
      showPlace()
    },
    closeMenu,
    (look) => wall.change(look)
  )
  const wall = new WallSwitch(api, wallState, (state) => apps.setLook(state))
  const pc = new PcScreen(api, config, (volume, asleep) => city.visit(volume, asleep), closeMenu)
  const home = new HomeScreen(api, sample, {
    onEnterPc: () => transition.go('pc'),
    onShowHome: () => transition.go('home'),
    onSampleChange: (isSample) => {
      pc.setSample(isSample)
      city.setSample(isSample)
      apps.setSample(isSample)
      wall.setSample(isSample)
    },
    onEditingChange: (editing) => menu.setEditing(editing),
    onBlank: closeMenu,
    sound: sonar
  })
  /** 街か、水槽などを開いていたら閉じて、trueを返す。 */
  const leaveOverlays = (): boolean => {
    if (city.isOpen) city.leave()
    else if (apps.isOpen) apps.leave()
    else return false
    return true
  }
  const showPlace = (): void => {
    const inside = transition.target === 'pc'
    page.toggle('in-pc', inside)
    const over = city.isOpen ? CITY_TITLE : apps.isOpen ? apps.title : null
    element('title').textContent = over ?? (inside ? words.insideTitle : HOME_TITLE)
  }
  const moveLabel = (): string => {
    if (transition.target === 'home' || city.isOpen || apps.isOpen) return `${words.insideTitle}へ`
    return home.hasDiagram ? `${HOME_TITLE}へ` : 'ネットワークを調べる'
  }
  const transition = new Transition(
    () => {
      // 街と、水槽などは、PCの画面の上にだけ重ねる
      city.leave()
      apps.leave()
      page.add('moving')
      menu.dismiss()
      menu.setMoving(true)
      home.leave()
    },
    () => {
      page.remove('moving')
      menu.setMoving(false)
      showPlace()
    }
  )
  showPlace()

  // 開いている間は図の回転を止め、プレビューと同じ角度で書き出す
  const exportDialog = new ExportDialog(api, () => home.setPaused(false))
  element('export-start').addEventListener('click', () => {
    home.setPaused(true)
    exportDialog.open(home.exportScene(pc.color))
  })
  element('pc-export').addEventListener('click', () => exportDialog.open(pc.exportScene()))

  element('project-open').addEventListener('click', () => void api.openProjectSite())
  const notices = element<HTMLDialogElement>('notices')
  element('notices-close').addEventListener('click', () => notices.close())
  element('notices-open').addEventListener('click', () => {
    api.loadNotices().then(
      (text) => {
        element('notices-text').textContent = text
        notices.showModal()
      },
      (error: unknown) => console.error(error)
    )
  })

  api.onShowPc(() => {
    if (home.isEditing || exportDialog.isOpen) return
    home.endSample() // 見本のPCには、架空のディスクが出ている
    city.leave()
    apps.leave()
    transition.go('pc')
  })

  const move = element('move')
  move.addEventListener('click', () => {
    if (leaveOverlays()) return
    if (transition.target === 'home') transition.go('pc')
    else if (home.hasDiagram) transition.go('home')
    else home.begin()
  })
  addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || e.isComposing) return // 日本語の変換を取り消すEscは別
    if (document.querySelector('dialog[open]')) return
    if (menu.dismiss()) return
    if (apps.endReplay()) return
    if (leaveOverlays()) return
    if (home.isEditing) home.setEditing(false)
    else transition.go('pc')
  })

  let lastFrame = 0
  const frame = (now: number): void => {
    requestAnimationFrame(frame)
    const isCalm = onMac && transition.dive === 1 && !city.isOpen && !apps.isOpen && !pc.isTouched
    const interval = document.hasFocus() && !isCalm ? FRAME_FOCUSED : FRAME_BACKGROUND
    if (now - lastFrame < interval - FRAME_SLACK) return
    const seconds = Math.min(0.05, (now - lastFrame) / 1000 || 0)
    lastFrame = now
    const still = reducedMotion.matches
    transition.step(seconds, still)
    menu.step(seconds, still)
    const { dive, show } = transition
    // 完全に中へ入ったら、隠れている家の図は描かない
    if (dive < 1) home.frame(seconds, dive, pc.color, menu.left, still)
    city.frame(seconds, menu.left, still)
    apps.frame(seconds, menu.left, still)
    // 街や水槽などに隠れている間は、PCの模型を描かない。値は進める
    pc.frame(seconds, Math.max(city.cover, apps.cover) < 1 ? show : 0, dive === 1, menu.left, still)
    const label = moveLabel()
    if (move.textContent !== label) move.textContent = label
  }
  requestAnimationFrame(frame)
}

start().catch((error: unknown) => {
  console.error(error)
  element('info').replaceChildren(
    create('b', '', 'データを読み込めませんでした'),
    create('span', '', '窓を閉じて、開き直してみてください')
  )
})

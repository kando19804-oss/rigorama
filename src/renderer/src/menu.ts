import { element } from './dom'

/** メニューを図の横に並べる、窓の幅の下限。style.cssと合わせる。 */
const WIDE = '(width >= 900px)'
/** 横に並べたときの幅。style.cssと合わせる。 */
export const MENU_WIDTH = 208

/** メニューの開け閉め。広い窓では図の横に並べて状態を覚え、狭い窓では図に重ねて、いつも閉じて始める。 */
export class MenuState {
  /** 狭い窓で、図に重ねて開いているか。 */
  private over = false
  /** 編集を終える手がかりがなくならないように、編集中は開いたままにする。 */
  private editing = false

  constructor(
    /** 広い窓で開いているか。 */
    private kept: boolean,
    private wide: boolean
  ) {}

  get open(): boolean {
    return this.wide ? this.kept || this.editing : this.over
  }

  /** 開け閉めできるか。 */
  get locked(): boolean {
    return this.editing
  }

  /** 図の左に空ける幅。重ねて出すときは空けない。 */
  get room(): number {
    return this.wide && this.open ? MENU_WIDTH : 0
  }

  /** 覚えておく状態が変わったら、新しい状態を返す。 */
  toggle(): boolean | null {
    if (this.locked) return null
    if (!this.wide) {
      this.over = !this.over
      return null
    }
    this.kept = !this.kept
    return this.kept
  }

  /** 開いていたら閉じる。覚えておく状態が変わったら、新しい状態を返す。 */
  close(): boolean | null {
    return this.open ? this.toggle() : null
  }

  /** 図に重ねて出していたら閉じて、trueを返す。 */
  dismiss(): boolean {
    const was = !this.wide && this.over
    this.over = false
    return was
  }

  setWide(wide: boolean): void {
    this.wide = wide
    this.over = false
  }

  setEditing(editing: boolean): void {
    this.editing = editing
  }
}

/** 左のメニュー。 */
export class SideMenu {
  /** 図の左に空けている幅。開け閉めに合わせて、なめらかに変わる。 */
  left: number
  private readonly panel = element('menu')
  private readonly button = element<HTMLButtonElement>('menu-toggle')
  private readonly state: MenuState

  constructor(
    open: boolean,
    /** 覚えておく状態が変わった。 */
    private readonly onKeep: (open: boolean) => void
  ) {
    const wide = matchMedia(WIDE)
    this.state = new MenuState(open, wide.matches)
    wide.addEventListener('change', () => {
      this.state.setWide(wide.matches)
      this.show()
    })
    this.button.addEventListener('click', () => this.apply(this.state.toggle()))
    element('menu-back').addEventListener('click', () => this.dismiss())
    // 押したボタンの処理より先に閉じ、開いた画面を閉じたときに、焦点が戻る先を残す
    this.panel.addEventListener(
      'click',
      (e) => {
        if (e.target instanceof Element && e.target.closest('button')) this.dismiss()
      },
      true
    )
    this.show()
    this.left = this.state.room
    this.finishMoving() // 開いた状態で始めるときに、横から滑り込んでくるのを見せない
  }

  /** 図の何もない所が押された。 */
  close(): void {
    this.apply(this.state.close())
  }

  /** 図に重ねて出していたら閉じて、trueを返す。 */
  dismiss(): boolean {
    const focused = this.panel.contains(document.activeElement)
    const was = this.state.dismiss()
    this.show()
    if (was && focused) this.button.focus()
    return was
  }

  setEditing(editing: boolean): void {
    this.state.setEditing(editing)
    this.show()
    this.finishMoving() // 下に並べたボタンが、左のメニューの形に戻って滑り出ていくのを見せない
  }

  /** 画面を切り替えている間は、中身を押せないようにする。 */
  setMoving(moving: boolean): void {
    this.panel.inert = moving
  }

  /** stillなら、途中の動きを見せない。 */
  step(seconds: number, still: boolean): void {
    const goal = this.state.room
    const rest = goal - this.left
    this.left = still || Math.abs(rest) < 0.5 ? goal : this.left + rest * (1 - Math.exp(-seconds * 14))
  }

  private apply(kept: boolean | null): void {
    this.show()
    if (kept !== null) this.onKeep(kept)
  }

  private finishMoving(): void {
    for (const animation of document.getAnimations()) animation.finish()
  }

  private show(): void {
    const { open, locked } = this.state
    document.body.classList.toggle('menu-open', open)
    this.button.setAttribute('aria-expanded', String(open || locked)) // 編集中は、狭い窓でも中身が見えている
    this.button.disabled = locked
  }
}

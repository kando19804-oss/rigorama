import { element } from './dom'

interface Question {
  title: string
  /** 何が起きるか。 */
  note: string
  /** 実行するボタンの文字。「はい」ではなく、することを書く。 */
  action: string
}

/** 取り消せない操作の前に、本当にするかを確かめる窓。始めは「やめる」に焦点を置く。 */
export class ConfirmDialog {
  private readonly dialog = element<HTMLDialogElement>('confirm')
  private readonly go = element<HTMLButtonElement>('confirm-go')
  private run: () => void = () => {}

  constructor() {
    this.go.addEventListener('click', () => {
      this.dialog.close()
      this.run()
    })
    element('confirm-close').addEventListener('click', () => this.dialog.close())
  }

  ask({ title, note, action }: Question, run: () => void): void {
    element('confirm-title').textContent = title
    element('confirm-note').textContent = note
    this.go.textContent = action
    this.run = run
    this.dialog.showModal()
  }
}

import { MAC_PAGE } from '../../shared/wording'
import { element } from './dom'

/** 自分のほかに1台も見つからなかったときの案内。macOSの許可の状態は読めないので、直し方だけを伝える。 */
export class AloneDialog {
  private readonly dialog = element<HTMLDialogElement>('alone')

  constructor(onAgain: () => void) {
    element('alone-permission').textContent = MAC_PAGE.permission
    element('alone-close').addEventListener('click', () => this.dialog.close())
    element('alone-again').addEventListener('click', () => {
      this.dialog.close()
      onAgain()
    })
  }

  open(): void {
    if (!document.querySelector('dialog[open]')) this.dialog.showModal()
  }
}

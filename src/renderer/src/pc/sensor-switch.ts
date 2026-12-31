import type { RigoramaApi, SensorStatus } from '../../../shared/ipc'
import { element } from '../dom'

const MESSAGES: Record<Exclude<SensorStatus, 'running'>, string> = {
  'no-driver': 'PawnIOが見つかりません。公式サイトから入れた後で、もう一度「測る」を押してください。',
  denied: '許可されなかったので、読み取りを始めていません。',
  failed: '読み取りを始められませんでした。窓を開き直して、もう一度試してください。'
}

/** 温度とファンの読み取りの、オンとオフ。既定はオフで、オンにしたときだけ許可を求める。 */
export class SensorSwitch {
  private readonly button = element<HTMLButtonElement>('sensors-open')
  private readonly dialog = element<HTMLDialogElement>('sensors')
  private readonly message = element('sensors-message')
  private readonly startButton = element<HTMLButtonElement>('sensors-start')
  private readonly siteButton = element<HTMLButtonElement>('sensors-site')
  private running = false
  private visible = false

  constructor(private readonly api: RigoramaApi) {
    this.button.addEventListener('click', () => {
      if (this.running) void this.stop()
      else this.open('')
    })
    this.startButton.addEventListener('click', () => void this.start())
    this.siteButton.addEventListener('click', () => void api.openDriverSite())
    element('sensors-close').addEventListener('click', () => this.dialog.close())
    // 壁紙のために、前の窓を閉じた後も続けていることがある
    api.isMeasuring().then(
      (running) => this.setRunning(running),
      (error: unknown) => console.error(error)
    )
    api.onSensorsLost(() => {
      this.setRunning(false)
      if (!document.querySelector('dialog[open]')) this.open('読み取りが途中で終わりました。')
    })
  }

  setVisible(visible: boolean): void {
    this.visible = visible
    this.refresh()
  }

  private open(message: string): void {
    this.showMessage(message)
    this.siteButton.hidden = true
    this.dialog.showModal()
  }

  private async start(): Promise<void> {
    this.startButton.disabled = true
    this.showMessage('')
    this.startButton.textContent = '許可を待っています…'
    try {
      const status = await this.api.startSensors()
      this.setRunning(status === 'running')
      if (status === 'running') this.dialog.close()
      else this.showFailure(status)
    } catch (error) {
      console.error(error)
      this.showFailure('failed')
    } finally {
      this.startButton.disabled = false
      this.startButton.textContent = '測る'
    }
  }

  /** 許可を待つ間に画面を閉じていたら、開き直して知らせる。 */
  private showFailure(status: keyof typeof MESSAGES): void {
    if (!document.querySelector('dialog[open]')) this.open('')
    this.showMessage(MESSAGES[status])
    this.siteButton.hidden = status !== 'no-driver'
  }

  private async stop(): Promise<void> {
    await this.api.stopSensors()
    this.setRunning(false)
  }

  private setRunning(running: boolean): void {
    this.running = running
    this.refresh()
  }

  private refresh(): void {
    this.button.hidden = !this.visible && !this.running // 測っている間は、いつでもやめられるようにする
    this.button.textContent = this.running ? '温度の測定をやめる' : '温度を測る'
  }

  private showMessage(text: string): void {
    this.message.textContent = text
    this.message.hidden = !text
  }
}

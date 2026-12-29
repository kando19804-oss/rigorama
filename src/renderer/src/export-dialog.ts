import type { ExportFormat, RigoramaApi } from '../../shared/ipc'
import { element } from './dom'
import { exportPng, exportWebm, type ExportScene } from './export'

/** 画像と動画の書き出し。保存する前に、何が写るかをプレビューで確かめられる。 */
export class ExportDialog {
  private readonly dialog = element<HTMLDialogElement>('export')
  private readonly canvas = element<HTMLCanvasElement>('export-preview')
  private readonly mask = element<HTMLInputElement>('export-mask')
  private readonly maskLabel = element('export-mask-label')
  private readonly warning = element('export-warning')
  private readonly status = element('export-status')
  private readonly progress = element<HTMLProgressElement>('export-progress')
  private readonly buttons: Record<ExportFormat, HTMLButtonElement> = {
    png: element<HTMLButtonElement>('export-png'),
    webm: element<HTMLButtonElement>('export-webm')
  }
  private readonly closeButton = element<HTMLButtonElement>('export-close')
  private scene: ExportScene | null = null
  private running: AbortController | null = null

  constructor(
    private readonly api: RigoramaApi,
    onClose: () => void
  ) {
    this.mask.addEventListener('change', () => this.refresh())
    this.buttons.png.addEventListener('click', () => void this.run('png'))
    this.buttons.webm.addEventListener('click', () => void this.run('webm'))
    this.closeButton.addEventListener('click', () => {
      if (this.running) this.running.abort()
      else this.dialog.close()
    })
    this.dialog.addEventListener('close', () => {
      this.running?.abort() // Escで閉じたときも、作りかけの動画を止める
      this.scene = null
      onClose()
    })
  }

  get isOpen(): boolean {
    return this.dialog.open
  }

  open(scene: ExportScene): void {
    this.scene = scene
    this.mask.checked = true // 前に外していても、毎回隠した状態から始める
    this.maskLabel.hidden = !scene.hasNames
    this.status.textContent = ''
    this.refresh()
    this.dialog.showModal()
  }

  private refresh(): void {
    const running = this.running !== null
    this.warning.hidden = this.mask.checked
    this.mask.disabled = this.buttons.png.disabled = this.buttons.webm.disabled = running
    this.progress.hidden = !running
    this.closeButton.textContent = running ? 'やめる' : '閉じる'
    if (!running) this.scene?.drawStill(this.canvas, this.mask.checked)
  }

  private async run(format: ExportFormat): Promise<void> {
    const { scene, canvas } = this
    if (!scene || this.running) return
    const masked = this.mask.checked
    const running = new AbortController()
    this.running = running
    this.progress.value = 0
    this.status.textContent = format === 'webm' ? '動画を作っています…' : ''
    this.refresh()
    try {
      const onProgress = (ratio: number): void => {
        this.progress.value = ratio
      }
      const data =
        format === 'png'
          ? await exportPng(canvas, scene, masked)
          : await exportWebm(canvas, scene, masked, onProgress, running.signal)
      running.signal.throwIfAborted()
      const saved = await this.api.saveExport(format, data)
      this.status.textContent = saved ? '保存しました' : '保存を取りやめました'
    } catch (error) {
      if (running.signal.aborted) this.status.textContent = '書き出しをやめました'
      else {
        console.error(error)
        this.status.textContent = '書き出せませんでした。空き容量や保存先を確認してください。'
      }
    } finally {
      this.running = null
      this.refresh()
    }
  }
}

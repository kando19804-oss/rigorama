import { DEVICE_KINDS, KIND_LABELS, LAYERS, type Layer } from '../../shared/network'
import type { DeviceEdit } from '../../shared/saved'
import { ConfirmDialog } from './confirm'
import { create, element } from './dom'
import { isExternal, pathToTop, type SceneModel, type SceneNode } from './scene/model'

const LAYER_LABELS: Record<Layer, string> = { gateway: '出入口', wired: '有線', wireless: '無線' }

interface Handlers {
  onEdit(id: string, patch: DeviceEdit): void
  onReset(id: string): void
  onRemove(id: string): void
}

/** 選んだ機器の、名前、種類、階層、接続先を直す欄。 */
export class EditPanel {
  private readonly panel = element('edit')
  private readonly name = element<HTMLInputElement>('edit-name')
  private readonly kind = element<HTMLSelectElement>('edit-kind')
  private readonly layer = element<HTMLSelectElement>('edit-layer')
  private readonly parent = element<HTMLSelectElement>('edit-parent')
  private readonly resetButton = element<HTMLButtonElement>('edit-reset')
  private readonly removeButton = element<HTMLButtonElement>('edit-remove')
  private readonly confirm = new ConfirmDialog()
  private id: string | null = null
  private shown = ''

  constructor(handlers: Handlers) {
    this.kind.append(
      ...DEVICE_KINDS.filter((k) => k !== 'internet').map((k) => new Option(KIND_LABELS[k], k))
    )
    this.layer.append(...LAYERS.map((l) => new Option(LAYER_LABELS[l], l)))

    const edit = (patch: () => DeviceEdit) => (): void => {
      if (this.id !== null) handlers.onEdit(this.id, patch())
    }
    const option = <T extends string>(values: readonly T[], value: string): T | undefined =>
      values.find((v) => v === value)
    this.name.addEventListener('change', edit(() => ({ name: this.name.value.trim() || undefined })))
    this.kind.addEventListener('change', edit(() => ({ kind: option(DEVICE_KINDS, this.kind.value) })))
    // 階を変えるときは、前の階での位置を引き継がず、空いている席に置く
    this.layer.addEventListener(
      'change',
      edit(() => ({ layer: option(LAYERS, this.layer.value), position: undefined }))
    )
    this.parent.addEventListener('change', edit(() => ({ parent: this.parent.value || undefined })))
    this.resetButton.addEventListener('click', () => {
      const { id } = this
      if (id === null) return
      const note = 'この機器で直した名前、種類、つなぎ方、場所が消え、直す前に戻ります。取り消せません。'
      const title = `「${this.label()}」を元に戻しますか？`
      this.confirm.ask({ title, note, action: '元に戻す' }, () => handlers.onReset(id))
    })
    this.removeButton.addEventListener('click', () => {
      const { id } = this
      if (id === null) return
      const note = '付けた名前や、つなぎ方も消えます。取り消せません。'
      const title = `「${this.label()}」を消しますか？`
      this.confirm.ask({ title, note, action: '消す' }, () => handlers.onRemove(id))
    })
  }

  /** 入力の途中で欄を作り直さないように、内容が変わったときだけ値を入れ替える。 */
  update(node: SceneNode | null, model: SceneModel, edited: boolean): void {
    const visible = node !== null && !isExternal(node.device)
    this.panel.hidden = !visible
    if (!visible) {
      this.id = null
      this.shown = ''
      return
    }
    const { device } = node
    const guessed = device.confirmed ? null : node.upstream
    const parents = model.nodes
      .filter((n) => !pathToTop(n).includes(node)) // 下流の機器にはつなげない
      .map((n) => ({
        id: n.device.id,
        label: n.device.ip ? `${n.device.name}(${n.device.ip})` : n.device.name
      }))
    const guessLabel = guessed ? `推測に任せる(今は${guessed.device.name})` : '推測に任せる'
    const { id, name, kind, layer, parent, confirmed, added } = device
    const key = JSON.stringify([id, name, kind, layer, parent, confirmed, parents, guessLabel, edited])
    if (key === this.shown) return
    this.shown = key
    this.id = id

    this.name.value = name
    this.kind.value = kind
    this.layer.value = layer
    this.parent.replaceChildren(
      new Option(guessLabel, ''),
      ...parents.map((p) => new Option(p.label, p.id))
    )
    this.parent.value = confirmed && parent !== null ? parent : ''
    this.resetButton.disabled = !edited
    this.removeButton.hidden = !added
  }

  /** 確かめる窓に出す名前。欄を空にした直後は、種類の名前にする。 */
  private label(): string {
    return this.name.value.trim() || this.kind.selectedOptions[0]?.text || '機器'
  }

  /** 入力の途中の名前を確定する。欄から離れると、changeが届いて保存される。 */
  commit(): void {
    this.name.blur()
  }

  focusName(): void {
    this.name.focus()
    this.name.select()
  }
}

/** 編集中の案内。targetは、今手を離すとつながる相手の名前。 */
export const editHint = (target: string | null): Node[] =>
  target !== null
    ? [create('b', '', `離すと「${target}」につながります`)]
    : [
        create('span', '', 'ドラッグで移動。別の階へ引っぱると、階も変わります'),
        create('span', '', '別の機器に重ねて離すと、そこにつながります')
      ]

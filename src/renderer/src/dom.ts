export function element<T extends HTMLElement = HTMLElement>(id: string): T {
  const found = document.getElementById(id)
  if (!found) throw new Error(`#${id} がない`)
  return found as T
}

/** 要素を作る。機器の名前が混ざるので、文字は必ずtextContentとして入る。 */
export function create<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string,
  ...children: (string | Node)[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag)
  if (className) node.className = className
  node.append(...children)
  return node
}

/**
 * canvasの大きさか表示倍率が変わるたびに、新しい大きさと細かさを知らせる。
 * 倍率の違う画面へ移しても見かけの大きさは変わらないので、返した関数を描く前に呼んで確かめる。
 */
export function watchSize(
  canvas: HTMLCanvasElement,
  onChange: (width: number, height: number, ratio: number) => void
): () => void {
  let ratio = 0
  const fit = (): void => {
    ratio = devicePixelRatio
    const { width, height } = canvas.getBoundingClientRect()
    onChange(width, height, Math.min(ratio || 1, 2))
  }
  new ResizeObserver(fit).observe(canvas)
  fit()
  return () => {
    if (devicePixelRatio !== ratio) fit()
  }
}

/** 画面に出す名前。隠している間は、「フォルダー 1」のような呼び名に変える。 */
export class NameMask {
  masked = false
  private readonly common: ReadonlySet<string>
  /** 種類ごとの、名前と呼び名の番号。 */
  private readonly numbers = new Map<string, Map<string, number>>()

  /** commonは、隠している間も残す、どのPCにもある名前。ここにないものは、すべて隠す。 */
  constructor(common: readonly string[]) {
    this.common = new Set(common.map((name) => name.toLowerCase()))
  }

  /** 別のものを見せるときに、呼び名の番号を1から振り直す。 */
  forget(): void {
    this.numbers.clear()
  }

  hides(name: string): boolean {
    return this.masked && !this.common.has(name.toLowerCase())
  }

  /** labelは呼び名の種類。keyが同じなら、同じ番号になる。 */
  protected show(label: string, key: string, name: string): string {
    if (!this.hides(name)) return name
    let known = this.numbers.get(label)
    if (!known) this.numbers.set(label, (known = new Map()))
    let number = known.get(key)
    if (number === undefined) known.set(key, (number = known.size + 1))
    return `${label} ${number}`
  }
}

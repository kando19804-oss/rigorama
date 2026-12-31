/** macOSの設定の書き方(XMLのプロパティーリスト)から取り出した値。 */
export type Plist = string | number | boolean | Plist[] | { [key: string]: Plist }

const ENTITIES: Record<string, string> = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" }
const decode = (text: string): string =>
  text.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (whole, name: string) => {
    if (!name.startsWith('#')) return ENTITIES[name] ?? whole
    const code = /^#x/i.test(name) ? parseInt(name.slice(2), 16) : Number(name.slice(1))
    return code <= 0x10ffff ? String.fromCodePoint(code) : whole
  })

/** おかしなファイルで、止まらなくなったり、落ちたりしないようにする。 */
const MAX_DEPTH = 64

/** 読み解けなければnull。日付とデータは、使わないので文字のままにする。 */
export function parsePlist(xml: string): Plist | null {
  const tags = xml.matchAll(/<(\/?)(plist|dict|array|key|string|integer|real|true|false|date|data)\b[^>]*?(\/?)>([^<]*)/g)
  const step = (): RegExpExecArray | null => tags.next().value ?? null
  const read = (tag: RegExpExecArray | null, depth: number): Plist => {
    if (!tag || tag[1] || depth > MAX_DEPTH) throw new Error('値がない')
    const [, , name, empty, text] = tag as unknown as [string, string, string, string, string]
    if (name === 'true' || name === 'false') {
      if (!empty) step()
      return name === 'true'
    }
    if (name === 'array') {
      const list: Plist[] = []
      if (!empty) for (let next = step(); next?.[1] !== '/'; next = step()) list.push(read(next, depth + 1))
      return list
    }
    if (name === 'dict') {
      const table: { [key: string]: Plist } = Object.create(null) as { [key: string]: Plist }
      if (empty) return table
      for (let next = step(); next?.[1] !== '/'; next = step()) {
        if (next?.[2] !== 'key') throw new Error('名前がない')
        step()
        table[decode(next[4]!)] = read(step(), depth + 1)
      }
      return table
    }
    if (!empty) step()
    const value = decode(empty ? '' : text)
    return name === 'integer' || name === 'real' ? Number(value) : value
  }
  try {
    let first = step()
    if (first?.[2] === 'plist') first = step()
    return read(first, 0)
  } catch {
    return null
  }
}

/** 表の中の値。表でないか、なければnull。 */
export const field = (value: Plist | null, name: string): Plist | null =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? (value[name] ?? null) : null
export const textField = (value: Plist | null, name: string): string | null => {
  const found = field(value, name)
  return typeof found === 'string' ? found : null
}
export const listField = (value: Plist | null, name: string): Plist[] => {
  const found = field(value, name)
  return Array.isArray(found) ? found : []
}

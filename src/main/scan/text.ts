const MAX_LENGTH = 100
/** 目に見える文字。空白のように見える特殊な文字だけの名前は、名前がないものとして扱う。 */
const VISIBLE = /[^\s\p{Default_Ignorable_Code_Point}\u2800]/u

/**
 * 機器から受け取った文字列を、表示してよい形にする。
 * 制御文字と、文字の並びを逆にする特殊文字は、画面や端末の表示を偽装できるので取り除く。
 */
export function cleanText(value: string | undefined | null): string | null {
  if (!value) return null
  const cleaned = value
    .replace(/[\p{Cc}\p{Cf}\p{Co}\p{Cs}\u2028\u2029\uFFFD]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  const shortened = [...cleaned].slice(0, MAX_LENGTH).join('')
  return VISIBLE.test(shortened) ? shortened : null
}

/** 空と重複を除く。大文字と小文字の違いは同じと見なす。 */
export function uniqueTexts(values: Iterable<string | null>): string[] {
  const seen = new Map<string, string>()
  for (const v of values) if (v && !seen.has(v.toLowerCase())) seen.set(v.toLowerCase(), v)
  return [...seen.values()]
}

/** ファイルなどから読んだ、形の分からないデータの検査。おかしければ場所の分かるエラーを投げる。 */

const MAX_TEXT = 200

export function fail(at: string, reason: string): never {
  throw new Error(`データが不正: ${at}: ${reason}`)
}

export function record(v: unknown, at: string): Record<string, unknown> {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) fail(at, 'オブジェクトが必要')
  return v as Record<string, unknown>
}

export function list(v: unknown, at: string): unknown[] {
  if (!Array.isArray(v)) fail(at, '配列が必要')
  return v
}

export function text(v: unknown, at: string): string {
  if (typeof v !== 'string') fail(at, '文字列が必要')
  if (v.length > MAX_TEXT) fail(at, `${MAX_TEXT}文字を超えている`)
  return v
}

export function bool(v: unknown, at: string): boolean {
  if (typeof v !== 'boolean') fail(at, 'true/falseが必要')
  return v
}

export function finite(v: unknown, at: string): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) fail(at, '数値が必要')
  return v
}

export function positive(v: unknown, at: string): number {
  const n = finite(v, at)
  if (n <= 0) fail(at, '0より大きい数値が必要')
  return n
}

export function oneOf<T extends string>(v: unknown, options: readonly T[], at: string): T {
  const found = options.find((o) => o === v)
  if (found === undefined) fail(at, `${options.join(' / ')} のどれかが必要`)
  return found
}

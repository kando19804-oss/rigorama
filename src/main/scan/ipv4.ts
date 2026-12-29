/** IPv4アドレスの計算。範囲外のアドレスを触らないための土台。 */

export interface Ipv4Range {
  /** ネットワークアドレスを数値にしたもの。 */
  base: number
  prefix: number
}

const NARROWEST_ALLOWED_PREFIX = 24

const PRIVATE_RANGES: readonly Ipv4Range[] = [
  { base: 0x0a000000, prefix: 8 }, // 10.0.0.0/8
  { base: 0xac100000, prefix: 12 }, // 172.16.0.0/12
  { base: 0xc0a80000, prefix: 16 } // 192.168.0.0/16
]

export function parseIpv4(text: string): number | null {
  const parts = text.split('.')
  if (parts.length !== 4) return null
  let value = 0
  for (const part of parts) {
    if (!/^(0|[1-9]\d{0,2})$/.test(part)) return null
    const n = Number(part)
    if (n > 255) return null
    value = value * 256 + n
  }
  return value
}

export function formatIpv4(value: number): string {
  return [24, 16, 8, 0].map((shift) => (value >>> shift) & 255).join('.')
}

export const formatRange = (r: Ipv4Range): string => `${formatIpv4(r.base)}/${r.prefix}`

const blockSize = (prefix: number): number => 2 ** (32 - prefix)

export function rangeOf(address: number, prefix: number): Ipv4Range {
  return { base: address - (address % blockSize(prefix)), prefix }
}

export function inRange(address: number, range: Ipv4Range): boolean {
  return address >= range.base && address < range.base + blockSize(range.prefix)
}

export const isPrivate = (address: number): boolean =>
  PRIVATE_RANGES.some((r) => inRange(address, r))

/** /24より広い範囲は、自分のIPを含む/24に絞る。 */
export function scanRange(address: number, prefix: number): { range: Ipv4Range; narrowed: boolean } {
  const narrowed = prefix < NARROWEST_ALLOWED_PREFIX
  return { range: rangeOf(address, narrowed ? NARROWEST_ALLOWED_PREFIX : prefix), narrowed }
}

/** 範囲の中の機器のアドレス。両端(ネットワークとブロードキャスト)は含まない。 */
export function hostsIn(range: Ipv4Range): number[] {
  const count = Math.max(0, blockSize(range.prefix) - 2)
  return Array.from({ length: count }, (_, i) => range.base + 1 + i)
}

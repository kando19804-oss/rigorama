/** AA:BB:CC:DD:EE:FF の形にそろえる。機器1台を指さないものはnull。 */
export function formatMac(text: string): string | null {
  const hex = text.replace(/[:-]/g, '').toUpperCase()
  if (!/^[0-9A-F]{12}$/.test(hex) || hex === '000000000000') return null
  if (parseInt(hex.slice(0, 2), 16) & 1) return null // ブロードキャストとマルチキャスト
  return hex.match(/../g)!.join(':')
}

/** ローカル管理ビットが1なら、製造時の番号ではなく、機器が自分で決めたMAC。 */
export const isRandomMac = (mac: string): boolean => (parseInt(mac.slice(0, 2), 16) & 2) !== 0

export type VendorLookup = (mac: string) => string | null

/** data/oui.txt の中身から、MACのメーカー名を引く関数を作る。 */
export function createVendorLookup(data: string): VendorLookup {
  const vendors = new Map<string, string>()
  for (const line of data.split(/\r?\n/)) {
    const tab = line.indexOf('\t')
    if (tab > 0) vendors.set(line.slice(0, tab), line.slice(tab + 1))
  }
  return (mac) => {
    if (isRandomMac(mac)) return null
    const hex = mac.replaceAll(':', '')
    // 番号は24、28、36ビットの単位で割り当てられる。細かいほうが実際のメーカー
    for (const length of [9, 7, 6]) {
      const vendor = vendors.get(hex.slice(0, length))
      if (vendor) return vendor
    }
    return null
  }
}

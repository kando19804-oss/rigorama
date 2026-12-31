import { onMac } from './os'

const UNITS = ['バイト', 'KB', 'MB', 'GB', 'TB', 'PB']

/** エクスプローラーと同じ書き方。1000以上なら次の単位に上げ、3桁より下は切り捨てる。stepは、1つ上の単位までの倍率。 */
export function formatBytes(bytes: number, step = 1024): string {
  let value = bytes
  let unit = 0
  while (value >= 1000 && unit < UNITS.length - 1) {
    value /= step
    unit++
  }
  const digits = unit === 0 || value >= 100 ? 0 : value >= 10 ? 1 : 2
  const scale = 10 ** digits
  return `${(Math.floor(value * scale) / scale).toFixed(digits)} ${UNITS[unit]}`
}

/** ディスクとファイルの大きさ。MacのFinderは、1000倍ごとに単位を上げる。メモリは、どのOSでも1024倍ごと。 */
export const formatStorage = (bytes: number): string => formatBytes(bytes, onMac ? 1000 : 1024)

const UNITS = ['バイト', 'KB', 'MB', 'GB', 'TB', 'PB']

/** エクスプローラーと同じ書き方。1000以上なら次の単位に上げ、3桁より下は切り捨てる。 */
export function formatBytes(bytes: number): string {
  let value = bytes
  let unit = 0
  while (value >= 1000 && unit < UNITS.length - 1) {
    value /= 1024
    unit++
  }
  const digits = unit === 0 || value >= 100 ? 0 : value >= 10 ? 1 : 2
  const scale = 10 ** digits
  return `${(Math.floor(value * scale) / scale).toFixed(digits)} ${UNITS[unit]}`
}

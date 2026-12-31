/** hours時間前の時刻。「9:05」の形。 */
export function clockText(now: Date, hours: number): string {
  const at = new Date(now.getTime() - hours * 3600_000)
  return `${at.getHours()}:${String(at.getMinutes()).padStart(2, '0')}`
}

/** 始めた時刻。今日でなければ、「12月28日 9:05」のように、日付も書く。 */
export function startText(now: Date, hours: number): string {
  const at = new Date(now.getTime() - hours * 3600_000)
  const day = at.toDateString() === now.toDateString() ? '' : `${at.getMonth() + 1}月${at.getDate()}日 `
  return day + clockText(now, hours)
}

/** 「3日と4時間」「7時間12分」「8分」の形。 */
export function spanText(hours: number): string {
  const minutes = Math.floor(hours * 60 + 1e-6)
  const [h, m] = [Math.floor(minutes / 60), minutes % 60]
  if (h >= 24) return `${Math.floor(h / 24)}日${h % 24 ? `と${h % 24}時間` : ''}`
  return h ? `${h}時間${m ? `${m}分` : ''}` : `${m}分`
}

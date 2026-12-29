/** mDNSで使う範囲の、DNSメッセージの組み立てと解析。 */

export const DNS_TYPE = { A: 1, PTR: 12, TXT: 16, SRV: 33 } as const

/** ドットを含む名前(例: "Mr. Printer")があるので、区切った形のまま持つ。 */
export type DnsName = readonly string[]

export interface DnsQuestion {
  name: DnsName
  type: number
}

export type DnsRecord =
  | { type: 'A'; name: DnsName; address: string }
  | { type: 'PTR'; name: DnsName; target: DnsName }
  | { type: 'SRV'; name: DnsName; target: DnsName }
  | { type: 'TXT'; name: DnsName; values: Record<string, string> }

const MAX_NAME_LENGTH = 255
const MAX_RECORDS = 500
const CLASS_IN = 1

/** 比べるための形。DNSの名前は大文字と小文字を区別しない。 */
export const nameKey = (name: DnsName): string => name.join('.').toLowerCase()

export function encodeQuery(questions: readonly DnsQuestion[]): Buffer {
  const header = Buffer.alloc(12)
  header.writeUInt16BE(questions.length, 4)
  const body = questions.flatMap(({ name, type }) => {
    const labels = name.map((label) => {
      const bytes = Buffer.from(label, 'utf8')
      if (bytes.length === 0 || bytes.length > 63) throw new RangeError(`不正な名前: ${label}`)
      return Buffer.concat([Buffer.from([bytes.length]), bytes])
    })
    const tail = Buffer.alloc(5) // 名前の終わり、種類、クラス
    tail.writeUInt16BE(type, 1)
    tail.writeUInt16BE(CLASS_IN, 3)
    return [...labels, tail]
  })
  return Buffer.concat([header, ...body])
}

/** 応答を解析する。質問や、壊れたデータはnull。 */
export function decodeResponse(message: Buffer): DnsRecord[] | null {
  try {
    return decode(message)
  } catch {
    return null // 範囲の外を読もうとした = 壊れているか、細工されている
  }
}

function decode(message: Buffer): DnsRecord[] | null {
  const isResponse = (message.readUInt16BE(2) & 0x8000) !== 0
  if (!isResponse) return null
  const questionCount = message.readUInt16BE(4)
  const recordCount =
    message.readUInt16BE(6) + message.readUInt16BE(8) + message.readUInt16BE(10)
  if (questionCount > MAX_RECORDS || recordCount > MAX_RECORDS) return null

  let offset = 12
  for (let i = 0; i < questionCount; i++) offset = readName(message, offset).end + 4

  const records: DnsRecord[] = []
  for (let i = 0; i < recordCount; i++) {
    const { name, end } = readName(message, offset)
    const type = message.readUInt16BE(end)
    const start = end + 10
    const stop = start + message.readUInt16BE(end + 8)
    if (stop > message.length) return null
    const record = decodeRecord(message, name, type, start, stop)
    if (record) records.push(record)
    offset = stop
  }
  return records
}

function decodeRecord(
  message: Buffer,
  name: DnsName,
  type: number,
  start: number,
  stop: number
): DnsRecord | null {
  switch (type) {
    case DNS_TYPE.A:
      return stop - start === 4
        ? { type: 'A', name, address: [...message.subarray(start, stop)].join('.') }
        : null
    case DNS_TYPE.PTR:
      return { type: 'PTR', name, target: readName(message, start).name }
    case DNS_TYPE.SRV:
      return { type: 'SRV', name, target: readName(message, start + 6).name }
    case DNS_TYPE.TXT:
      return { type: 'TXT', name, values: readTxt(message.subarray(start, stop)) }
    default:
      return null
  }
}

function readName(message: Buffer, start: number): { name: DnsName; end: number } {
  const name: string[] = []
  let offset = start
  let end = -1
  let total = 0
  for (;;) {
    const length = message.readUInt8(offset)
    if (length === 0) break
    if ((length & 0xc0) === 0xc0) {
      // 圧縮: 前に出た名前の続きを指す。必ず手前へ進ませて、無限ループを防ぐ
      const target = message.readUInt16BE(offset) & 0x3fff
      if (target >= offset) throw new RangeError('不正な圧縮')
      if (end < 0) end = offset + 2
      offset = target
      continue
    }
    if (length > 63) throw new RangeError('不正な長さ')
    const next = offset + 1 + length
    total += length + 1
    if (next > message.length || total > MAX_NAME_LENGTH) throw new RangeError('長すぎる名前')
    name.push(message.toString('utf8', offset + 1, next))
    offset = next
  }
  return { name, end: end < 0 ? offset + 1 : end }
}

function readTxt(data: Buffer): Record<string, string> {
  const values = new Map<string, string>()
  for (let offset = 0; offset < data.length; ) {
    const next = offset + 1 + data.readUInt8(offset)
    if (next > data.length) throw new RangeError('長すぎるTXT')
    const text = data.toString('utf8', offset + 1, next)
    const equal = text.indexOf('=')
    const key = (equal < 0 ? text : text.slice(0, equal)).toLowerCase()
    if (key && !values.has(key)) values.set(key, equal < 0 ? '' : text.slice(equal + 1))
    offset = next
  }
  return Object.fromEntries(values)
}

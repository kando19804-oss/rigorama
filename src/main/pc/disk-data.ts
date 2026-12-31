import type { DiskHealth, DiskProblem } from '../../shared/disk'
import { cleanText } from '../scan/text'

/** Windowsから受け取った、ディスクの情報の読み解き。短すぎるものや、おかしな値はnullにする。 */

const BUS_USB = 7
const BUS_NVME = 17
/** メーカー名の欄に入っている、つなぎ方の名前。 */
const NOT_VENDOR = /^(ata|nvme|usb|scsi)$/i

export interface Identity {
  model: string | null
  usb: boolean
  nvme: boolean
  /** カードリーダーのように、中身を取り外せるか。 */
  removable: boolean
}

/** STORAGE_DEVICE_DESCRIPTOR。シリアル番号も入っているが、取り出さない。 */
export function parseIdentity(data: Buffer | null): Identity | null {
  if (!data || data.length < 32) return null
  const textAt = (field: number): string | null => {
    const start = data.readUInt32LE(field)
    if (start < 32 || start >= data.length) return null
    const end = data.indexOf(0, start)
    return cleanText(data.toString('latin1', start, end < 0 ? data.length : end))
  }
  const vendor = textAt(12)
  const bus = data.readUInt32LE(28)
  const words = [vendor && !NOT_VENDOR.test(vendor) ? vendor : null, textAt(16)]
  return {
    model: words.filter(Boolean).join(' ') || null,
    usb: bus === BUS_USB,
    nvme: bus === BUS_NVME,
    removable: data[10] !== 0
  }
}

/** DEVICE_SEEK_PENALTY_DESCRIPTOR。読む場所を変えるのに時間がかかるのはHDD。 */
export function parseKind(data: Buffer | null): 'SSD' | 'HDD' | null {
  if (!data || data.length < 9) return null
  return data[8] ? 'HDD' : 'SSD'
}

/** STORAGE_TEMPERATURE_DATA_DESCRIPTOR。先頭の値が、ディスク全体の温度。 */
export function parseTemperature(
  data: Buffer | null
): { temperature: number; hot: boolean } | null {
  if (!data || data.length < 28 || data.readUInt16LE(12) === 0) return null
  const temperature = data.readInt16LE(26)
  // 読めていないときは、0やありえない値になる
  if (temperature <= 0 || temperature >= 150) return null
  const warning = data.readInt16LE(10)
  return { temperature, hot: warning > 0 && temperature >= warning }
}

export interface HealthReading {
  health: DiskHealth
  problem: DiskProblem | null
  life: number | null
}

export const UNKNOWN_HEALTH: HealthReading = { health: 'unknown', problem: null, life: null }

const NVME_HEADER = 48
/** NVMeの、健康の記録の大きさ。 */
export const NVME_LOG = 512
export const NVME_REPLY_SIZE = NVME_HEADER + NVME_LOG
/** 予備領域の不足(1)、信頼性の低下(4)、読み取り専用(8)。温度の警告(2)は故障ではないので含めない。 */
const NVME_CRITICAL = 0b1101
const LOW_LIFE = 10

/** NVMeの健康状態のログ(ページ0x02)。 */
export function parseNvmeHealth(data: Buffer | null): HealthReading | null {
  return data && data.length >= NVME_REPLY_SIZE ? parseNvmeLog(data.subarray(NVME_HEADER)) : null
}

/** 上のログの中身。checksSpareなら、予備領域が、ディスクの決めた下限を切っていないかも比べる。 */
export function parseNvmeLog(log: Buffer, checksSpare = true): HealthReading | null {
  if (log.length < NVME_LOG || log.readUInt16LE(1) === 0) return null // 温度は絶対温度なので、0なら中身がない
  const [spare, spareLimit, used] = [log[3]!, log[4]!, log[5]!]
  const life = Math.max(0, 100 - used)
  if (log[0]! & NVME_CRITICAL || (checksSpare && spare < spareLimit)) {
    return { health: 'bad', problem: 'critical-warning', life }
  }
  const mediaErrors = log.subarray(160, 176).some((byte) => byte !== 0)
  if (mediaErrors) return { health: 'caution', problem: 'media-errors', life }
  if (life <= LOW_LIFE) return { health: 'caution', problem: 'worn-out', life }
  return { health: 'good', problem: null, life }
}

const SMART_TABLE = 4 + 2
const SMART_ENTRY = 12
const SMART_COUNT = 30
/** 代替処理済み、代替処理待ち、回復不能のセクターの数。 */
const BAD_SECTORS: ReadonlySet<number> = new Set([0x05, 0xc5, 0xc6])

/** STORAGE_PREDICT_FAILURE。故障の予告の後ろに、SMARTの値の表が続く。 */
export function parsePrediction(
  data: Buffer | null,
  kind: 'SSD' | 'HDD' | null
): HealthReading | null {
  if (!data || data.length < 4) return null
  const reading = (health: DiskHealth, problem: DiskProblem | null = null): HealthReading => ({
    health,
    problem,
    life: null
  })
  if (data.readUInt32LE(0) !== 0) return reading('bad', 'predicted-failure')
  // SSDは、同じ番号でもメーカーごとに意味が違う
  if (kind !== 'HDD') return reading('no-warning')
  let known = false
  let damaged = false
  for (let i = 0; i < SMART_COUNT; i++) {
    const at = SMART_TABLE + i * SMART_ENTRY
    if (at + SMART_ENTRY > data.length) break
    if (!BAD_SECTORS.has(data[at]!)) continue
    known = true
    // 上の桁に別の値を入れるメーカーがあるので、下の2バイトだけを見る
    if (data.readUInt16LE(at + 5) > 0) damaged = true
  }
  if (damaged) return reading('caution', 'bad-sectors')
  return reading(known ? 'good' : 'no-warning')
}

const DEVICE_TYPE_DISK = 7

/** STORAGE_DEVICE_NUMBER。光学ドライブなどは番号の付け方が別なので、ディスクだけを通す。 */
export function parseDiskNumber(data: Buffer | null): number | null {
  if (!data || data.length < 12 || data.readUInt32LE(0) !== DEVICE_TYPE_DISK) return null
  return data.readUInt32LE(4)
}

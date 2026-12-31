import koffi from 'koffi'
import { coreFoundation, framework, type Ref } from './core-foundation'

/** 温度を測る部品の、種類の番号と、知らせの番号。 */
const TEMPERATURE_SENSORS = { PrimaryUsagePage: 0xff00, PrimaryUsage: 5 }
const TEMPERATURE = 15
const TEMPERATURE_FIELD = TEMPERATURE << 16
/** チップの中の温度に付いている名前。 */
const CHIP = /tdie/i
/** ありえる温度の範囲(℃)。読めていないときは、0や、とても大きな値になる。 */
const COLDEST = 0
const HOTTEST = 120

/** これより古い値は、今の値として出さない(ミリ秒)。 */
const MAX_AGE = 5000

interface Reading {
  name: string
  temperature: number
}

/** チップの中でいちばん熱い所の温度。どれも読めなければnull。 */
export function chipTemperature(sensors: readonly Reading[]): number | null {
  const found = sensors
    .filter(({ name, temperature: t }) => CHIP.test(name) && t > COLDEST && t < HOTTEST)
    .map(({ temperature }) => temperature)
  return found.length ? Math.max(...found) : null
}

/**
 * チップの温度を読む口。許可は要らない。
 * Appleが使い方を公開していない機能なので、macOSの更新で読めなくなることがある。
 * 1回に約20ミリ秒待たされる。図の動きが引っかからないように、裏で読み、いちばん新しい値を返す。
 */
export function openHeat(): () => number | null {
  const kit = koffi.load(framework('IOKit'))
  const cf = coreFoundation()
  const create = kit.func('void *IOHIDEventSystemClientCreate(void *allocator)')
  const match = kit.func('int IOHIDEventSystemClientSetMatching(void *client, void *matching)')
  const copySensors = kit.func('void *IOHIDEventSystemClientCopyServices(void *client)')
  const copyName = kit.func('void *IOHIDServiceClientCopyProperty(void *sensor, void *key)')
  const copyEvent = kit.func('void *IOHIDServiceClientCopyEvent(void *sensor, int64 type, int32 options, int64 time)')
  const valueOf = kit.func('double IOHIDEventGetFloatValue(void *event, int32 field)')

  const client = create(null) as Ref
  if (client === null) throw new Error('温度を測る部品を調べられない')
  const kind = cf.createTable(TEMPERATURE_SENSORS)
  match(client, kind)
  cf.release(kind)
  /** 見つけた部品。スリープの後などに替わることがあるので、しばらく読んでいなければ探し直す。 */
  let list: Ref = null
  let sensors: { name: string; sensor: Ref }[] = []
  const search = (): void => {
    cf.release(list)
    list = copySensors(client) as Ref
    sensors = cf.items(list).flatMap((sensor) => {
      const text = copyName(sensor, cf.key('Product')) as Ref
      const name = cf.text(text)
      cf.release(text)
      return name !== null && CHIP.test(name) ? [{ name, sensor }] : []
    })
  }
  const valueIn = (name: string, event: Ref): Reading[] => {
    if (event === null) return []
    const temperature = valueOf(event, TEMPERATURE_FIELD) as number
    cf.release(event)
    return [{ name, temperature }]
  }
  const readNow = (): number | null =>
    chipTemperature(sensors.flatMap(({ name, sensor }) => valueIn(name, copyEvent(sensor, TEMPERATURE, 0, 0) as Ref)))
  const readLater = async (): Promise<number | null> => {
    const readings: Reading[] = []
    for (const { name, sensor } of sensors) {
      const event = await new Promise<Ref>((resolve, reject) => {
        copyEvent.async(sensor, TEMPERATURE, 0, 0, (error: unknown, result: Ref) => (error ? reject(error) : resolve(result)))
      })
      readings.push(...valueIn(name, event))
    }
    return chipTemperature(readings)
  }
  let latest: { temperature: number | null; at: number } | null = null
  let isReading = false
  const keep = (temperature: number | null): void => void (latest = { temperature, at: performance.now() })
  return () => {
    if (!latest || performance.now() - latest.at > MAX_AGE) {
      if (isReading) return null
      // 読み始めだけは、値のない時間を見せないように、その場で読む
      search()
      keep(readNow())
    } else if (!isReading) {
      isReading = true
      readLater()
        .then(keep, (error: unknown) => console.warn('チップの温度を読めない:', error))
        .finally(() => (isReading = false))
    }
    return latest!.temperature
  }
}

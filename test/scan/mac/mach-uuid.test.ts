import { describe, expect, it } from 'vitest'
import { uuidFor, withUuid } from '../../../scripts/mach-uuid'

/** 命令を2つ持ち、2つ目に番号が書いてある、実行ファイルの形をしたもの。 */
function program(): Buffer {
  const data = Buffer.alloc(120, 7)
  data.writeUInt32LE(0xfeedfacf, 0)
  data.writeUInt32LE(2, 16)
  data.writeUInt32LE(0x19, 32)
  data.writeUInt32LE(40, 36)
  data.writeUInt32LE(0x1b, 72)
  data.writeUInt32LE(24, 76)
  return data
}

describe('実行ファイルの番号', () => {
  it('番号だけを替え、ほかは変えない', () => {
    const before = program()
    const uuid = uuidFor('Sample 1.0.0')
    const after = withUuid(before, uuid)
    expect(after.subarray(80, 96)).toEqual(uuid)
    expect(after.subarray(0, 80)).toEqual(before.subarray(0, 80))
    expect(after.subarray(96)).toEqual(before.subarray(96))
  })

  it('同じ名前と版なら同じ番号、違えば違う番号になる', () => {
    expect(uuidFor('Sample 1.0.0')).toEqual(uuidFor('Sample 1.0.0'))
    expect(uuidFor('Sample 1.0.0')).not.toEqual(uuidFor('Sample 1.0.1'))
    expect(uuidFor('Sample 1.0.0')).not.toEqual(uuidFor('Sample Helper 1.0.0'))
  })

  it('知らない形なら、そのまま通さずに止める', () => {
    expect(() => withUuid(Buffer.alloc(200), uuidFor('a'))).toThrow('知らない形')
    const none = program()
    none.writeUInt32LE(0x2, 72)
    expect(() => withUuid(none, uuidFor('a'))).toThrow('番号がない')
  })
})

import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defaultFileName, saveExport } from '../../src/main/export-file'

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3])

describe('書き出しの保存', () => {
  let dir: string
  beforeEach(async () => void (dir = await mkdtemp(join(tmpdir(), 'rigorama-test-'))))
  afterEach(() => rm(dir, { recursive: true }))

  it('選んだ場所に保存する', async () => {
    const path = join(dir, 'a.png')
    expect(await saveExport('png', PNG, async () => path)).toBe(true)
    expect(new Uint8Array(await readFile(path))).toEqual(PNG)
  })

  it('取りやめたら何も書かない', async () => {
    expect(await saveExport('png', PNG, async () => null)).toBe(false)
    expect(await readdir(dir)).toEqual([])
  })

  it.each([
    ['知らない形式', 'exe', PNG],
    ['形式と違う中身', 'webm', PNG],
    ['空の中身', 'png', new Uint8Array()],
    ['バイト列でない', 'png', 'text']
  ])('%sは、保存先を聞く前に断る', async (_name, format, data) => {
    const choose = vi.fn(async () => join(dir, 'x'))
    await expect(saveExport(format, data, choose)).rejects.toThrow()
    expect(choose).not.toHaveBeenCalled()
  })

  it('ファイル名は日時だけ', () => {
    expect(defaultFileName('webm', new Date(2026, 0, 2, 3, 4, 5))).toBe('Rigorama-20260102-030405.webm')
  })
})

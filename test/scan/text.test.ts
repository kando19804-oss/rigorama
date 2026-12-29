import { describe, expect, it } from 'vitest'
import { cleanText } from '../../src/main/scan/text'

describe('機器から受け取った文字', () => {
  it.each([
    ['  リビング\u0000の\u202eTV  ', 'リビング の TV'],
    ['📺 居間', '📺 居間'],
    ['é', 'é'],
    ['', null],
    ['\u3000 \t', null],
    // 空白のように見える特殊な文字だけの名前は、名前がないものとして扱う
    ['\u3164', null],
    ['\u2800\u2800', null],
    ['\u115f\u1160', null]
  ])('%j → %j', (text, expected) => expect(cleanText(text)).toBe(expected))

  it('長すぎる名前は切る', () => expect(cleanText('あ'.repeat(500))).toHaveLength(100))
})

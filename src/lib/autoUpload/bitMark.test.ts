import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { bitMarkFor } from './bitMark'

// 비트 표시(spec dash-save design.md 2절): 저절로 올리기와 대시보드 저장이 같은 값을 만든다. 번호는 지어낸 것이다
describe('bitMarkFor', () => {
  it('AC-13702.5: 요양기관번호를 SHA-256 16진 64자로 바꾼다(번호 글자가 남지 않는다)', async () => {
    const mark = await bitMarkFor(globalThis.crypto.subtle, '12345678')
    expect(mark).toBe(createHash('sha256').update('12345678').digest('hex'))
    expect(mark).not.toContain('12345678')
  })

  it.each([undefined, null, ''])('AC-13702.1: 번호가 없으면(%j) 표시도 없다(null)', async (code) => {
    await expect(bitMarkFor(undefined, code)).resolves.toBeNull()
  })

  it('AC-13702.4: 번호가 있는데 해시를 셀 수 없는 브라우저면 거절한다(번호 글자를 대신 쓰지 않는다)', async () => {
    const error = await bitMarkFor(undefined, '12345678').catch((e: unknown) => e)
    expect(error).toBeInstanceOf(Error)
    expect(String(error)).not.toContain('12345678')
  })
})

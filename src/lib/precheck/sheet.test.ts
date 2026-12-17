import { describe, expect, it } from 'vitest'
import { euckr } from '../../../fixtures/precheck/make-fake-sam'
import { sheetBytes } from './audit/fakeMonth.test.data'
import { openBook } from './sheet'

const first = (bytes: Uint8Array) => {
  const book = openBook(bytes)
  return book?.Sheets[book.SheetNames[0]].A1?.v
}

describe('올린 표 열기', () => {
  it('AC-15305.2: 새 엑셀 · 옛 엑셀 · UTF-8과 EUC-KR 글자 · 표로 된 웹 문서를 연다', () => {
    expect(first(sheetBytes([['제품코드']]))).toBe('제품코드')
    expect(first(sheetBytes([['제품코드']], 'biff8'))).toBe('제품코드')
    expect(first(new TextEncoder().encode('제품코드,수량'))).toBe('제품코드')
    expect(first(new Uint8Array(euckr('제품코드,수량')))).toBe('제품코드')
    expect(first(new TextEncoder().encode('<html><body><table><tr><td>제품코드</td></tr></table></body></html>'))).toBe('제품코드')
  })

  it('AC-15305.2: 빈 파일이나 깨진 엑셀은 null이다', () => {
    expect(openBook(new Uint8Array())).toBeNull()
    expect(openBook(new Uint8Array([0x50, 0x4b, 3, 4, 1, 2, 3]))).toBeNull()
  })
})

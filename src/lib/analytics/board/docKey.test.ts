import { describe, expect, it } from 'vitest'
import { docKey, docLabel, isDocKey } from './docKey'
import { docKey as retentionDocKey } from './retention'

// 원장님 열쇠 하나(stats-board REQ-10026 AC-10026.1): board 합계 · slice의 원장님으로 나눈 칸 열쇠는 모든 탭이 'd:' + 접수 원장님 코드다.
// 코드는 모두 지어낸 값이다

describe('AC-10026.1 docKey: 모든 탭이 같은 원장님 열쇠', () => {
  it("AC-10026.1: docKey(code) = 'd:' + 코드 — 숫자만 5자리 넘는 코드도 그대로 열쇠가 된다", () => {
    expect(docKey('01')).toBe('d:01')
    expect(docKey('D1')).toBe('d:D1')
    expect(docKey('123456')).toBe('d:123456')
  })

  it('AC-10026.1: 재방문·이탈 탭이 내던 docKey와 같은 함수다(옮긴 뒤에도 같은 이름으로 불러진다)', () => {
    expect(retentionDocKey).toBe(docKey)
  })

  it("AC-10026.1: isDocKey는 'd:' 앞말이 붙은 열쇠만 받는다(옛 꼴 'doc:' · 맨 코드는 아님)", () => {
    expect(isDocKey('d:01')).toBe(true)
    expect(isDocKey('d:123456')).toBe(true)
    expect(isDocKey(docKey('X'.repeat(50)))).toBe(true)
    for (const bad of ['01', '123456', 'doc:01', 'd:', '', 'D:01']) expect(isDocKey(bad), bad).toBe(false)
  })

  it('AC-10026.1: 이름 줄에 코드를 이름 대신 쓸 때 숫자만 5자리 넘으면 차트번호 모양이 아니게 앞말을 붙인다(이름은 그대로)', () => {
    expect(docLabel('원장 A')).toBe('원장 A')
    expect(docLabel('D1')).toBe('D1')
    expect(docLabel('1234')).toBe('1234')
    expect(docLabel('123456')).toBe('원장님 123456')
    expect(docLabel('123456')).not.toMatch(/^\d{5,}$/)
  })
})

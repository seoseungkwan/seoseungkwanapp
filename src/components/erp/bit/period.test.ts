import { describe, expect, it } from 'vitest'
import { leftText, periodProblem, quickPeriod } from './period'

// 기간 줄 계산(specs/erp-tab AC-11410.1 · AC-11410.2 · AC-11410.3). 글자는 시안 bit-empty · bit-loading 그대로다

const PICK = '시작일과 끝일을 골라 주세요.'
const ORDER = '시작일이 끝일보다 뒤예요.'
const FUTURE = '오늘 뒤 날짜는 고를 수 없어요.'

describe('빠른 기간 단추', () => {
  it('AC-11410.1: 어제 · 이번 달(1일~오늘) · 지난달(1일~말일)', () => {
    expect(quickPeriod('yesterday', '2026-12-12')).toEqual({ from: '2026-12-11', to: '2026-12-11' })
    expect(quickPeriod('thisMonth', '2026-12-12')).toEqual({ from: '2026-12-01', to: '2026-12-12' })
    expect(quickPeriod('lastMonth', '2026-12-12')).toEqual({ from: '2026-11-01', to: '2026-11-30' })
  })

  it('AC-11410.1: 달 · 해가 바뀌는 날에도 맞다', () => {
    expect(quickPeriod('yesterday', '2026-03-01')).toEqual({ from: '2026-02-28', to: '2026-02-28' })
    expect(quickPeriod('thisMonth', '2026-03-01')).toEqual({ from: '2026-03-01', to: '2026-03-01' })
    expect(quickPeriod('lastMonth', '2026-01-15')).toEqual({ from: '2025-12-01', to: '2025-12-31' })
  })
})

describe('막는 기간', () => {
  const TODAY = '2026-12-12'

  it('AC-11410.2: 오늘까지의 바른 기간은 막지 않는다', () => {
    expect(periodProblem('2026-12-12', '2026-12-12', TODAY)).toBeNull()
    expect(periodProblem('2025-01-01', '2026-12-12', TODAY)).toBeNull()
  })

  it('AC-11410.2: 빈 날짜 · 없는 날짜는 고르라고 한다', () => {
    for (const [from, to] of [['', '2026-12-12'], ['2026-12-12', ''], ['', ''], ['2026-02-30', '2026-12-12'], ['글자', '2026-12-12']]) {
      expect(periodProblem(from!, to!, TODAY), `${from}~${to}`).toBe(PICK)
    }
  })

  it('AC-11410.2: 연도를 치는 중에 잠깐 나오는 옛 해(0202년)로 몇십만 날을 세지 않는다', () => {
    expect(periodProblem('0202-12-01', '2026-12-12', TODAY)).toBe(PICK)
    expect(periodProblem('1999-12-31', '2026-12-12', TODAY)).toBe(PICK)
    expect(periodProblem('2000-01-01', '2026-12-12', TODAY)).toBeNull()
  })

  it('AC-11410.2: 시작일이 끝일보다 뒤', () => {
    expect(periodProblem('2026-12-12', '2026-12-11', TODAY)).toBe(ORDER)
  })

  it('AC-11410.2: 오늘 뒤 날짜(시작일 · 끝일 어느 쪽이든)', () => {
    expect(periodProblem('2026-12-12', '2026-12-13', TODAY)).toBe(FUTURE)
    expect(periodProblem('2026-12-13', '2026-12-14', TODAY)).toBe(FUTURE)
  })
})

describe('남은 시간', () => {
  it('AC-11410.3: 하루 2초로 어림한다(시안: 30일 가운데 12일 = 36초)', () => {
    expect(leftText(30 - 12)).toBe('36초')
    expect(leftText(1)).toBe('2초')
  })

  it('AC-11410.3: 1분이 넘으면 분 · 초', () => {
    expect(leftText(30)).toBe('1분 0초')
    expect(leftText(32)).toBe('1분 4초')
  })
})

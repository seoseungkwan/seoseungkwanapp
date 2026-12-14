import { describe, expect, it } from 'vitest'
import { dayName, dayTitle, monthName, monthShort, pointText, ratioOf, ratioText, shortWon, won } from './format'

// 보이는 숫자 글 (spec cashbook REQ-13506, design.md 5절). 버림만 하고 반올림하지 않는다

describe('비율', () => {
  it('AC-13506.5: 소수 첫째 자리 아래는 버린다', () => {
    expect(ratioOf(12_399, 100_000)).toBe(123)
    expect(ratioText(123)).toBe('12.3%')
    expect(ratioText(ratioOf(1, 3))).toBe('33.3%')
    expect(ratioText(ratioOf(2, 3))).toBe('66.6%')
    expect(ratioText(5)).toBe('0.5%')
    expect(ratioText(0)).toBe('0.0%')
  })

  it('AC-13506.5: 부동소수 오차로 한 칸 덜 나오지 않고, 큰 금액도 정확하다', () => {
    expect(ratioOf(29, 100)).toBe(290)
    expect(ratioOf(1_001, 1_000)).toBe(1_001)
    expect(ratioOf(57, 1_000)).toBe(57)
    expect(ratioOf(9_999_999_999, 10_000_000_000)).toBe(999)
    expect(ratioOf(999_999_999_999, 1_000_000_000_000)).toBe(999)
  })

  it('AC-13506.4: 분모가 0이거나 음수면 0%가 아니라 모름이다', () => {
    expect(ratioOf(0, 0)).toBeNull()
    expect(ratioOf(100, 0)).toBeNull()
    expect(ratioOf(100, -5)).toBeNull()
    expect(ratioText(null)).toBe('–')
  })

  it('AC-13506.5: 음수는 0 쪽으로 버리고 빼기 기호를 붙인다', () => {
    expect(ratioOf(-12_399, 100_000)).toBe(-123)
    expect(ratioText(-123)).toBe('−12.3%')
    expect(ratioText(ratioOf(-1, 100_000))).toBe('0.0%')
    expect(Object.is(ratioOf(-1, 100_000), -0)).toBe(false)
  })

  it('AC-13506.5: 앞 달과의 차이는 부호 없는 %p 글이다', () => {
    expect(pointText(8)).toBe('0.8%p')
    expect(pointText(-13)).toBe('1.3%p')
  })
})

describe('돈과 날짜 글', () => {
  it('AC-13506.1: 금액은 천 단위 쉼표, 짧은 금액은 억 · 만으로 쓰고 만 아래는 버린다', () => {
    expect(won(9_120_000)).toBe('9,120,000')
    expect(won(0)).toBe('0')
    expect(won(-1_234)).toBe('−1,234')
    expect(shortWon(153_209_999)).toBe('1억 5,320만')
    expect(shortWon(200_000_000)).toBe('2억')
    expect(shortWon(62_400_000)).toBe('6,240만')
    expect(shortWon(10_000)).toBe('1만')
    expect(shortWon(9_999)).toBe('9,999')
    expect(shortWon(0)).toBe('0')
    expect(shortWon(-1_850_000)).toBe('−185만')
    expect(shortWon(-500)).toBe('−500')
  })

  it('AC-13505.1: 달과 날 이름', () => {
    expect(monthName('2026-11')).toBe('2026년 11월')
    expect(monthName('2026-06')).toBe('2026년 6월')
    expect(monthShort('2026-06')).toBe('6월')
    expect(dayTitle('2026-11-30')).toBe('11/30 (월)')
    expect(dayTitle('2026-11-01')).toBe('11/1 (일)')
    expect(dayName('2026-12-13')).toBe('12월 13일')
    expect(dayName('2026-06-03')).toBe('6월 3일')
  })
})

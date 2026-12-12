import { describe, expect, it } from 'vitest'
import { FMT } from './fmt'

// 의원 비교 숫자 글 꼴(spec compare-all design.md §7 끝). 통계 탭과 같은 버림이다. 값은 이미 그 단위(만 원 꼴은 만 원 값)
describe('AC-12509.8 숫자 글', () => {
  it('AC-12509.8: 만 원은 버려서 억 · 만으로 쓴다. 딱 억이면 1억 원이다', () => {
    expect([12345, 12345.9, 9999, 850, 0].map(FMT.man)).toEqual(['1억 2,345만 원', '1억 2,345만 원', '9,999만 원', '850만 원', '0만 원'])
    expect([10000, 20000.7, 100000000].map(FMT.man)).toEqual(['1억 원', '2억 원', '10,000억 원'])
    expect(FMT.man(-1234.5)).toBe('−1,234만 원')
  })

  it('AC-12509.8: 비율 · 명 · 건 · 원 · 분 · 가지 · 일은 버림이고 단위를 붙인다', () => {
    expect(FMT.pct(12.39)).toBe('12.3%')
    expect(FMT.pct(0.29 * 100)).toBe('29.0%')
    expect(FMT.pct(100)).toBe('100.0%')
    expect(FMT.people(1234)).toBe('1,234명')
    expect(FMT.people(12.9)).toBe('12명')
    expect(FMT.count(1234.5)).toBe('1,234건')
    expect(FMT.won(38916.8)).toBe('38,916원')
    expect(FMT.minutes(54.5)).toBe('54분')
    expect(FMT.kinds(0)).toBe('0가지')
    expect(FMT.days(2)).toBe('2일')
  })

  it('AC-12509.8: 소수 첫째 자리까지 쓰는 꼴(n.n만 원 · n.n건 · n.n일)', () => {
    expect(FMT.manOne(7.49)).toBe('7.4만 원')
    expect(FMT.manOne(1234.56)).toBe('1,234.5만 원')
    expect(FMT.countOne(11.99)).toBe('11.9건')
    expect(FMT.countOne(3)).toBe('3.0건')
    expect(FMT.daysOne(5.25)).toBe('5.2일')
  })

  it('AC-12509.8: 늘고 줄어든 값은 앞에 +/−가 붙고, 버려서 0이면 부호가 없다', () => {
    expect([1200.9, -1200.9, 0, 0.4, -0.4, 10000, -12345].map(FMT.manSigned)).toEqual(['+1,200만 원', '−1,200만 원', '0만 원', '0만 원', '0만 원', '+1억 원', '−1억 2,345만 원'])
    expect([12.39, -3.21, 0, 0.04, -0.04].map(FMT.pctSigned)).toEqual(['+12.3%', '−3.2%', '0.0%', '0.0%', '0.0%'])
  })

  it('AC-12509.8: 빼기는 U+2212이고 붙임표를 쓰지 않는다', () => {
    for (const text of [FMT.man(-5), FMT.pct(-5), FMT.manSigned(-5), FMT.pctSigned(-5)]) {
      expect(text).toContain('−')
      expect(text).not.toContain('-')
    }
  })

  it('AC-12509.8: 끝나지 않는 수는 단위 없이 –다', () => {
    for (const fmt of Object.values(FMT)) expect([fmt(Number.NaN), fmt(Number.POSITIVE_INFINITY)]).toEqual(['–', '–'])
  })
})

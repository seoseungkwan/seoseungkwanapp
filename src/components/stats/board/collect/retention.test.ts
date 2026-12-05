import { describe, expect, it } from 'vitest'
import { statsRange, revisitRates } from '@/components/stats/view'
import { CHART, DOCTORS, monthTotals, Q12, Q30, OCT_PERIOD, retentionDays, retentionSources, WIDE_DROPOFF } from '../fixtures/retention'
import { blankSources } from './index'
import { collectRetention } from './retention'

// 재방문·이탈 탭 모으기(stats-board design.md §2): 저장된 날 숫자(28·29 전체) · 저장본 wide(31) · 이 기간 board 합계 · 달마다 board 합계(12달 그림)를
// 합계만의 조각(slice)으로 모은다. 받는 HTML이 이 조각을 그대로 담는다

describe('AC-10013.1 28·29 전체 값은 저장된 날 숫자로 지금 셈(revisitRates)과 같게', () => {
  it('AC-10013.1: 최근 30일은 30일이 지난 신환 무리(지난 30일)로 세고, 7·14·30일 수는 첫 재방문까지 날수 칸과 같다', () => {
    const slice = collectRetention(retentionSources(Q30))
    const rates = revisitRates({ days: retentionDays(), covered: [], range: statsRange(Q30.today, '30d') })
    const first = rates.firstRevisit
    if (first === null || rates.d30.kind !== 'rate') throw new Error('시험 자료가 비었다')
    const count = (key: string) => first.items.find((item) => item.key === key)?.count ?? 0
    expect(slice.revisit?.cur).toEqual({
      n: first.cohort,
      d7: count('within7'),
      d14: count('within7') + count('days8to14'),
      d30: count('within7') + count('days8to14') + count('days15to30'),
      later: count('after30'),
    })
    expect(slice.revisit?.cur?.d30).toBe(rates.d30.within)
    expect(slice.revisit?.cur?.n).toBe(rates.d30.cohort)
    // 비교: 그 앞 30일 무리
    expect(slice.revisit?.prev?.n).toBeGreaterThan(0)
  })

  it('AC-10013.1: 날 숫자가 없으면 revisit은 null이다', () => {
    expect(collectRetention({ ...retentionSources(Q30), days: null }).revisit).toBeNull()
  })
})

describe('AC-10013.1 31 · 이 기간 합계 · 12달 달 합계', () => {
  it('AC-10013.1: 몇 번까지 받나 묶음 줄은 저장본 wide 그대로, 이 기간 합계는 board 칸 그대로다', () => {
    const src = retentionSources(OCT_PERIOD)
    const slice = collectRetention(src)
    expect(slice.dropoff).toEqual(WIDE_DROPOFF)
    expect(slice.totals).toBe(src.totals?.retention)
    expect(collectRetention(blankSources(Q30))).toEqual({ revisit: null, dropoff: null, totals: null, months: {} })
  })

  it('AC-10013.3: 달 열쇠 board 합계마다 그 달 칸(따라가기 · 흐름 · 남은 비율)을 모으고, 저장본에 없는 달은 이 기간 합계에서 채운다', () => {
    const src = retentionSources(Q12)
    const slice = collectRetention(src)
    const months = monthTotals()
    expect(slice.months['2026-10']).toEqual({
      follow: months['2026-10']?.retention?.follow['2026-10'],
      flow: months['2026-10']?.retention?.flow['2026-10'],
      cohort: months['2026-10']?.retention?.cohort['2026-10'],
    })
    // 12월은 저장본 달 열쇠가 없고 이 기간(최근 12달) 합계에만 있다
    expect(slice.months['2026-12']?.flow).toEqual(src.totals?.retention?.flow['2026-12'])
    // 이 기간 합계가 없으면 저장본 달로 같은 칸을 채운다(같은 달은 같은 정의라 값도 같다)
    const savedOnly = collectRetention({ ...src, totals: null })
    expect(savedOnly.months['2026-10']).toEqual(slice.months['2026-10'])
  })
})

describe('AC-10024.1 조각은 합계만', () => {
  it('AC-10024.1: 차트번호 · YYYY-MM-DD 날짜 글이 없다', () => {
    for (const period of [Q30, OCT_PERIOD, Q12]) {
      const text = JSON.stringify(collectRetention(retentionSources(period)))
      for (const chart of Object.values(CHART)) expect(text).not.toContain(chart)
      expect(text).not.toMatch(/\d{4}-\d{2}-\d{2}/)
    }
    expect(DOCTORS.map((d) => d.name)).toEqual(['원장 A', '원장 B'])
  })
})

import { describe, expect, it } from 'vitest'
import { statsRange, revisitRates } from '@/components/stats/view'
import { addMonthsToDay, eachDay } from '@/lib/analytics/dates'
import type { DayPayload } from '@/types/payload'
import type { BoardPeriod } from '@/types/statsBoard'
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

describe('AC-12610.2 31 하루 · 한 주 · 한 달은 보는 쪽 기간으로 센 줄', () => {
  it('AC-12610.2: 단위가 있으면 이 기간 합계의 줄이고, 합계가 없으면 저장본 줄을 대신 쓰지 않고 비운다', () => {
    for (const span of ['day', 'week', 'month'] as const) {
      const src = retentionSources({ ...OCT_PERIOD, span })
      const slice = collectRetention(src)
      expect(slice.dropoff).toEqual(src.totals?.retention?.dropoff.all)
      expect(slice.dropoff).not.toEqual(WIDE_DROPOFF)
      // 두 줄의 모양이 같다(카드 모델이 어느 쪽이든 그대로 읽는다)
      expect(Object.keys(slice.dropoff![0]!).sort()).toEqual(Object.keys(WIDE_DROPOFF[0]!).sort())
      expect(collectRetention({ ...src, totals: null }).dropoff).toBeNull()
    }
  })

  it('AC-12610.2: 여러 날이면 지금 그대로 저장본 줄이다(작년 같은 때와 볼 때도)', () => {
    expect(collectRetention(retentionSources(OCT_PERIOD)).dropoff).toEqual(WIDE_DROPOFF)
    expect(collectRetention(retentionSources({ ...OCT_PERIOD, vs: 'year' })).dropoff).toEqual(WIDE_DROPOFF)
  })
})

describe('AC-12610.3 28 최근 30일 · 작년 같은 때', () => {
  // 지금 무리 = 30일이 지난 신환(10/6 ~ 11/4). 작년 같은 날짜에 하루 3명(지어낸 값)
  const YEAR = { from: addMonthsToDay('2026-10-06', -12), to: addMonthsToDay('2026-11-04', -12) }
  const yearDays = eachDay(YEAR).map((day): DayPayload => ({ ...retentionDays()[0]!, day, revisit: { cohort: 3, within7: 1, within14: 1, within30: 2, after30: 0 } }))
  const days = [...yearDays, ...retentionDays().filter((row) => row.day > YEAR.to)]
  const year: BoardPeriod = { ...Q30, prev: { from: '2025-11-05', to: '2025-12-04' }, prevName: '작년 같은 때', vs: 'year' }

  it('AC-12610.3: 견줄 무리는 30일이 지난 신환 묶음의 작년 같은 날짜이고, 보는 쪽 무리는 지금과 같다', () => {
    const base = { ...retentionSources(Q30), days }
    const got = collectRetention({ ...base, period: year }).revisit
    expect(got?.prev).toMatchObject({ n: yearDays.length * 3, d7: yearDays.length, d30: yearDays.length * 2 })
    expect(got?.cur).toEqual(collectRetention(base).revisit?.cur)
  })

  it('AC-12610.3: 바로 앞과 볼 때와 30일이 아닌 기간은 지금 그대로다', () => {
    const base = { ...retentionSources(Q30), days }
    expect(collectRetention(base).revisit?.prev).toEqual(collectRetention(retentionSources(Q30)).revisit?.prev)
    const month: BoardPeriod = { ...OCT_PERIOD, prev: { from: '2025-11-05', to: '2025-12-04' } }
    expect(collectRetention({ ...base, period: { ...month, vs: 'year' } }).revisit).toEqual(collectRetention({ ...base, period: month }).revisit)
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

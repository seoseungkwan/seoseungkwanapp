// 매출 탭 모으기(spec stats-board TASK-12, AC-10011.1 · AC-10011.4 · AC-10011.6 · AC-10024.1). 자료는 fixtures/revenue.ts의 지어낸 값이다
import { describe, expect, it } from 'vitest'
import { formatCount } from '@/components/charts/format'
import { formatManWon } from '@/components/revenue/money'
import { revenueCells, revenueTabs } from '@/components/stats/revenueView'
import {
  FIXTURE_CHART,
  FIXTURE_STAFF,
  REVENUE_FIXTURE_KEYS,
  revenueInput,
  revenueSources,
  revenueTotals,
} from '../fixtures/revenue'
import { collectRevenue } from './revenue'

const manValue = (n: number) => formatManWon(n).replace(/ ?원$/, '')
const ready = (key: (typeof REVENUE_FIXTURE_KEYS)[number]) => {
  const tabs = revenueTabs(revenueInput(key))
  if (tabs.kind !== 'ready') throw new Error('ready가 아니다')
  return tabs
}

describe('AC-10011.1 매출 날 숫자는 지금 revenueView와 같은 셈', () => {
  it.each(REVENUE_FIXTURE_KEYS)('AC-10011.1: %s 총매출 · 건당 진료비 · 진료한 날이 revenueCells와 같다', (key) => {
    const slice = collectRevenue(revenueSources(key))
    const [total, perVisit] = revenueCells(revenueInput(key))
    expect(slice.days).not.toBeNull()
    const { now } = slice.days!
    expect(manValue(now.total)).toBe(total.value)
    expect(total.notes[0]).toContain(`진료한 날 ${formatCount(now.workDays)}일`)
    expect(formatCount(now.perVisit!)).toBe(perVisit.value)
  })

  it.each(REVENUE_FIXTURE_KEYS)('AC-10011.1: %s 매출 추이 칸 값(만 원)이 revenueTabs 막대와 같다', (key) => {
    const { trend, perVisit } = ready(key)
    const slice = collectRevenue(revenueSources(key))
    const shown = trend.buckets.filter((bucket) => bucket.blank !== 'future')
    expect(slice.days!.trend.values).toEqual(shown.map((bucket) => (bucket.blank === 'no-data' ? null : bucket.values[0])))
    expect(slice.days!.trend.labels).toHaveLength(shown.length)
    expect(slice.days!.perVisitTrend).toEqual(perVisit.buckets.filter((bucket) => bucket.blank !== 'future').map((bucket) => (bucket.blank === 'no-data' ? null : bucket.values[0])))
  })

  it('AC-10011.1: 추이 칸 이름은 하루면 M/D, 달이면 YYYY-MM', () => {
    expect(collectRevenue(revenueSources('q30d')).days!.trend.labels.slice(0, 2)).toEqual(['11/5', '11/6'])
    expect(collectRevenue(revenueSources('q30d')).days!.trend.unit).toBe('day')
    const year = collectRevenue(revenueSources('q12m')).days!.trend
    expect(year.unit).toBe('month')
    expect(year.labels[0]).toBe('2026-01')
    expect(year.labels.at(-1)).toBe('2026-12')
    expect(year.partialLast).toBe(true)
  })

  it.each(REVENUE_FIXTURE_KEYS)('AC-10011.1: %s 급여·비급여·기타 금액이 revenueTabs 나눔 표와 같다', (key) => {
    const { split } = ready(key)
    const sums = collectRevenue(revenueSources(key)).days!.now.split!
    expect(split.rows.map((row) => row.amount)).toEqual(
      [sums.covered, sums.insurer, sums.selfPay, sums.noncovered, sums.other, sums.splitTotal].map(formatManWon),
    )
  })

  it.each(REVENUE_FIXTURE_KEYS)('AC-10011.1: %s 치료별 매출 줄(이름·금액 차례)이 revenueTabs(TreatmentBars 줄)와 같다', (key) => {
    const { treatments } = ready(key)
    const lines = collectRevenue(revenueSources(key)).treatments!
    expect(lines.map((line) => line.name)).toEqual(treatments.rows.map((row) => row.name))
    expect(lines.map((line) => (line.amount === null ? '–' : formatManWon(line.amount)))).toEqual(treatments.rows.map((row) => row.amount))
    expect(lines.at(-1)).toMatchObject({ key: 'rest', rest: true })
    expect(lines[0].key).toMatch(/^t[0-9a-f]{16}$/)
  })

  it('AC-10011.1: 비교 기간(바로 전 · 작년 같은 때)도 같은 셈으로 둔다', () => {
    const days = collectRevenue(revenueSources('last')).days!
    expect(days.main).not.toBeNull()
    expect(days.main!.before.total).toBeGreaterThan(0)
    expect(days.yoy).not.toBeNull()
    expect(collectRevenue(revenueSources('q30d')).days!.yoy).toBeNull()
  })

  it('AC-10011.3: 요일(월~일)마다 진료한 날 · 매출 · 내원 · 건당 분자', () => {
    const { now } = collectRevenue(revenueSources('last')).days!
    expect(now.wdDays).toHaveLength(7)
    expect(now.wdDays[6]).toBe(0)
    expect(now.wdRev.reduce((a, b) => a + b, 0)).toBe(now.total)
    expect(now.wdDays.reduce((a, b) => a + b, 0)).toBe(now.workDays)
  })
})

describe('AC-10011.4 · AC-10011.6 저장된 숫자로 브라우저가 세는 칸', () => {
  it('AC-10011.4: 처방 단가 = 달마다 코드 금액 ÷ 건수(묶음에 든 코드만, 최근 12달)', () => {
    const { prices } = collectRevenue(revenueSources('q30d'))
    expect(prices!.months).toHaveLength(12)
    expect(prices!.months.at(-1)).toBe('2026-12')
    const mt = prices!.series.find((line) => line.code === 'code:MT01')!
    expect(mt.name).toBe('도수치료 60분')
    expect(mt.values.at(-1)).toBe(40_000 + 500 * 12)
    expect(prices!.series.some((line) => line.code === 'code:AA157')).toBe(false)
  })

  it('AC-10011.6: 결제 수단 · 받은 미수금은 매출 날 줄의 카드 · 계좌 · 현금 · 미수입금 합', () => {
    const { now } = collectRevenue(revenueSources('last')).days!
    const days = revenueInput('last').days.filter((day) => day.date >= '2026-11-01' && day.date <= '2026-11-30')
    const sum = (pick: (day: (typeof days)[number]) => number | null) => days.reduce((n, day) => n + (pick(day) ?? 0), 0)
    expect(now.pay).toEqual({ card: sum((d) => d.card), transfer: sum((d) => d.transfer), cash: sum((d) => d.cash) })
    expect(now.receivable).toBe(sum((d) => d.receivableIn))
  })

  it('AC-10011.6: 인건비 = 보는 기간에 든 다 지난 달(15일이 기간 안)의 직원 탭 급여 합과 그 달 매출', () => {
    const { labor } = collectRevenue(revenueSources('q30d'))
    expect(labor!.now!.months).toEqual(['2026-11'])
    expect(labor!.now!.pay).toBe(FIXTURE_STAFF.find((month) => month.month === '2026-11')!.pay)
    const november = revenueInput('q30d').days.filter((day) => day.date.startsWith('2026-11'))
    expect(labor!.now!.rev).toBe(november.reduce((n, day) => n + (day.total ?? day.roughTotal ?? 0), 0))
    expect(labor!.before!.months).toEqual(['2026-10'])
    expect(collectRevenue(revenueSources('q30d', { staff: null })).labor).toBeNull()
  })

  it('AC-10011.6: 재료 원가 = 묶음마다 Σ(단가 × 보는 기간 처방 건수), 단가와 코드를 적은 물품이 있는 묶음만', () => {
    const slice = collectRevenue(revenueSources('last'))
    const codes = revenueInput('last').codes
    const count = (code: string) => codes.find((row) => row.code === code)!.count
    expect(slice.material!.map((line) => line.name)).toEqual(['주사', '물리치료', '체외충격파'])
    expect(slice.material![0].cost).toBe(300 * count('IJ01') + 2_500 * count('641900010'))
    expect(slice.material![1].cost).toBe(150 * count('PT01'))
    expect(slice.material![0].amount).toBe(slice.treatments!.find((line) => line.name === '주사')!.amount)
    expect(collectRevenue(revenueSources('last', { inventory: null })).material).toBeNull()
  })

  it('AC-10011.3: 진료시간 = 요일마다 문 연 분에서 점심을 뺀 분(휴진 0)', () => {
    expect(collectRevenue(revenueSources('last')).hours).toEqual([480, 480, 480, 480, 480, 240, 0])
    expect(collectRevenue(revenueSources('last', { clinic: { name: '', emr: 'bit', hours: null } })).hours).toBeNull()
  })

  it('처방 코드 금액 · 건수(묶음에 든 코드만, code: 앞말)', () => {
    const { codes } = collectRevenue(revenueSources('last'))
    expect(codes.map((line) => line.code).sort()).toEqual(['code:641900010', 'code:IJ01', 'code:MT01', 'code:PT01', 'code:SW01'])
  })
})

describe('이 기기 Worker 합계 · 빈 자리', () => {
  it('Worker board 답의 매출 탭 합계를 그대로 싣는다', () => {
    expect(collectRevenue(revenueSources('q30d')).bit).toEqual(revenueTotals('q30d').revenue)
    expect(collectRevenue(revenueSources('q30d', { totals: null })).bit).toBeNull()
  })

  it('매출 날 줄이 없으면 날 숫자 · 치료별 · 단가 · 인건비 · 재료 원가가 빈 자리다', () => {
    const slice = collectRevenue(revenueSources('q30d', { revenue: null }))
    expect(slice.days).toBeNull()
    expect(slice.treatments).toBeNull()
    expect(slice.codes).toEqual([])
    expect(slice.prices).toBeNull()
    expect(slice.labor).toBeNull()
    expect(slice.material).toBeNull()
  })

  it('묶음을 읽는 중이면 치료별 줄은 null', () => {
    expect(collectRevenue(revenueSources('q30d', { revenue: revenueInput('q30d', { groups: 'reading' }) })).treatments).toBeNull()
  })
})

describe('AC-10024.1 slice는 합계만', () => {
  it.each(REVENUE_FIXTURE_KEYS)('AC-10024.1: %s slice JSON에 차트번호 모양 · 날짜 줄(YYYY-MM-DD) · 숫자만 5자리 넘는 글이 없다', (key) => {
    const slice = collectRevenue(revenueSources(key))
    expect(JSON.stringify(slice)).not.toMatch(/\d{4}-\d{2}-\d{2}/)
    const strings: string[] = []
    const walk = (value: unknown, keyName?: string): void => {
      if (keyName !== undefined) strings.push(keyName)
      if (typeof value === 'string') strings.push(value)
      else if (Array.isArray(value)) value.forEach((item) => walk(item))
      else if (value !== null && typeof value === 'object') Object.entries(value).forEach(([k, v]) => walk(v, k))
    }
    walk(slice)
    // 차트번호는 글로만 온다(금액 숫자가 우연히 같은 자릿수여도 차트번호가 아니다)
    expect(strings.filter((s) => FIXTURE_CHART.test(s))).toEqual([])
    expect(strings.filter((s) => /^\d{5,}$/.test(s))).toEqual([])
  })
})

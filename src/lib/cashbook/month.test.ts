import { describe, expect, it } from 'vitest'
import { eachDay, monthRange } from '@/lib/analytics/dates'
import type { CashData, CashDay, MonthSum } from '@/types/cashbook'
import { bookRows } from './book'
import { SAMPLE_TODAY, sampleData } from './fixture'
import { chartMonths, diff, gapsOf, incomeRows, loadMonths, monthSum } from './month'

// 달 합계 · 비율 · 빠진 것 · 견주기 (spec cashbook REQ-13506, design.md 5절 · 7절)

const TODAY = '2026-12-14'
const NOV = '2026-11'
const DEC = '2026-12'
const data = (more: Partial<CashData> = {}): CashData => ({
  from: '2026-10',
  to: '2026-12',
  days: [],
  pay: [],
  receipts: [],
  spends: [],
  fixed: [],
  lines: [],
  skips: [],
  cares: [],
  recipes: [],
  items: [],
  groups: [],
  goal: 30,
  ...more,
})
const day = (date: string, total: number | null, split: [number, number, number] | null = null, roughTotal: number | null = null): CashDay => ({
  date,
  total,
  roughTotal,
  noncovered: split?.[0] ?? null,
  copay: split?.[1] ?? null,
  insurer: split?.[2] ?? null,
})
/** 그 달을 다 채운다: 적지 않은 날은 매출 0원인 줄(쉬는 날도 줄이 있다) */
const filled = (month: string, given: CashDay[]): CashDay[] => eachDay(monthRange(month)).map((date) => given.find((d) => d.date === date) ?? day(date, 0))
const full = data({
  days: filled(NOV, [day('2026-11-27', 1_000_000, [500_000, 200_000, 250_000]), day('2026-11-28', 400_000), day('2026-11-30', null, null, 100_000)]),
  pay: [{ month: NOV, cost: 600_000, count: 2 }],
  receipts: [{ id: 'r1', day: '2026-11-27', vendor: null, material: { amount: 150_000, lines: 3 }, office: { amount: 20_000, lines: 1 } }],
  spends: [
    { id: 's1', day: '2026-11-27', kind: 'cash', memo: '약값', amount: 35_999 },
    { id: 's2', day: '2026-11-28', kind: 'card', memo: '생수', amount: 10_000 },
  ],
  fixed: [{ id: 'f1', name: '월세', payDay: 31, memo: '', until: null, steps: [{ from: '2026-06', amount: 200_000 }] }],
  lines: [
    { id: 'l1', day: '2026-11-12', kind: 'in', item: '이자 수입', memo: '', amount: 30_000 },
    { id: 'l2', day: '2026-11-13', kind: 'out', item: '월세', memo: '창고', amount: 50_000 },
  ],
})
const sumCosts = (sum: MonthSum) => sum.costs.reduce((total, c) => total + (c.amount ?? 0), 0)

describe('한 달 합계', () => {
  it('AC-13506.1: 다 찬 달의 들어온 돈 · 나간 돈 · 남은 돈 · 비율 · 항목 · 나눔', () => {
    expect(monthSum(full, NOV, TODAY)).toEqual({
      month: NOV,
      current: false,
      sales: 1_500_000,
      salesUntil: '2026-11-30',
      salesHole: null,
      split: { noncovered: 500_000, copay: 200_000, insurer: 250_000, rest: 550_000 },
      other: 30_000,
      income: 1_530_000,
      costs: [
        { item: '직원 급여', amount: 600_000 },
        { item: '월세', amount: 250_000 },
        { item: '재료비', amount: 185_999 },
        { item: '사무 · 생활용품', amount: 20_000 },
        { item: '자잘한 지출', amount: 10_000 },
      ],
      out: 1_065_999,
      staffKnown: true,
      material: 185_999,
      left: 464_001,
      ratio: 123, // 12.39993% → 12.3%
    })
  })

  it('AC-13506.1: 항목 합은 나간 돈과, 나눔 합은 들어온 돈과 같다(보기 자료 여덟 달)', () => {
    const sample = sampleData()
    for (const month of ['2026-05', '2026-06', '2026-07', '2026-08', '2026-09', '2026-10', NOV, DEC]) {
      const sum = monthSum(sample, month, SAMPLE_TODAY)
      expect(sumCosts(sum), month).toBe(sum.out)
      expect(sum.split.noncovered + sum.split.copay + sum.split.insurer + sum.split.rest, month).toBe(sum.sales)
      expect(incomeRows(sum).reduce((total, r) => total + (r.amount ?? 0), 0), month).toBe(sum.income)
      const shown = bookRows(sample, month).filter((r) => !r.skipped)
      expect(shown.filter((r) => r.kind === 'in').reduce((total, r) => total + r.amount, 0), month).toBe(sum.income)
      expect(shown.filter((r) => r.kind === 'out').reduce((total, r) => total + r.amount, 0), month).toBe(sum.out)
    }
  })

  it("AC-13506.1: 들어온 돈 나눔 줄. '그 밖의 진료비'는 0이면 안 보이고 매출을 모르면 모름이다", () => {
    expect(incomeRows(monthSum(full, NOV, TODAY))).toEqual([
      { name: '비급여', amount: 500_000 },
      { name: '환자가 낸 급여 진료비', amount: 200_000 },
      { name: '공단에서 받을 돈', amount: 250_000 },
      { name: '그 밖의 진료비', amount: 550_000 },
      { name: '그 밖의 수입', amount: 30_000 },
    ])
    const clean = monthSum(data({ days: [day('2026-11-02', 60, [10, 20, 30])] }), NOV, TODAY)
    expect(incomeRows(clean).map((r) => r.name)).toEqual(['비급여', '환자가 낸 급여 진료비', '공단에서 받을 돈', '그 밖의 수입'])
    expect(incomeRows(monthSum(data(), NOV, TODAY)).map((r) => r.amount)).toEqual([null, null, null, 0])
  })

  it('AC-13506.1: 나눔 셋의 합이 그날 매출보다 크거나 음수면 그날은 나눔을 모르는 날이다', () => {
    const days = [day('2026-11-02', 100, [60, 30, 20]), day('2026-11-03', 50, [-10, 30, 30]), day('2026-11-04', 10, [1, 2, 3])]
    expect(monthSum(data({ days }), NOV, TODAY).split).toEqual({ noncovered: 1, copay: 2, insurer: 3, rest: 154 })
  })

  it('AC-13505.3: 뺀 줄은 모든 합계와 비율에서 빠진다', () => {
    const skips = ['inv:r1', 'fix:f1', 'own:l2', 'sales:2026-11-27'].map((key) => ({ month: NOV, key }))
    const sum = monthSum({ ...full, skips }, NOV, TODAY)
    expect(sum.material).toBe(35_999)
    expect(sum.ratio).toBe(23)
    expect(sum.costs.find((c) => c.item === '월세')?.amount).toBe(50_000)
    expect(sum.out).toBe(1_065_999 - 150_000 - 200_000)
    expect(sum.sales).toBe(1_500_000)
    expect(sum.left).toBe(1_530_000 - sum.out)
  })

  it("AC-13506.2: '직원 급여' 줄이 없으면 남은 돈은 모름이고 직원 급여는 '아직 없음'(null)으로 맨 뒤다", () => {
    const none = monthSum({ ...full, pay: [] }, NOV, TODAY)
    expect([none.staffKnown, none.left, none.out]).toEqual([false, null, 465_999])
    expect(none.costs.at(-1)).toEqual({ item: '직원 급여', amount: null })
    // 급여 줄을 뺐어도 모름이다
    expect(monthSum({ ...full, skips: [{ month: NOV, key: 'pay:2026-11' }] }, NOV, TODAY).left).toBeNull()
    // 직접 적은 직원 급여가 있으면 안다
    const lines = [{ id: 'l', day: '2026-11-25', kind: 'out' as const, item: '직원 급여', memo: '', amount: 7 }]
    const own = monthSum({ ...full, pay: [], lines }, NOV, TODAY)
    expect([own.staffKnown, own.costs.at(-1)?.amount]).toEqual([true, 7])
  })

  it('AC-13506.3: 이번 달은 급여가 있어도 남은 돈이 모름이다', () => {
    const sum = monthSum(data({ days: [day('2026-12-12', 900)], pay: [{ month: DEC, cost: 100, count: 1 }] }), DEC, TODAY)
    expect([sum.current, sum.staffKnown, sum.income, sum.out, sum.left]).toEqual([true, true, 900, 100, null])
  })

  it('AC-13506.4: 매출이 없거나 재료비 줄이 없으면 비율은 모름이다', () => {
    const noSales = monthSum({ ...full, days: [] }, NOV, TODAY)
    expect([noSales.sales, noSales.salesUntil, noSales.income, noSales.left, noSales.ratio, noSales.material]).toEqual([null, null, null, null, null, 185_999])
    const unknownOnly = monthSum({ ...full, days: [day('2026-11-02', null)] }, NOV, TODAY)
    expect([unknownOnly.sales, unknownOnly.ratio]).toEqual([null, null])
    expect(monthSum({ ...full, days: [day('2026-11-02', 0)] }, NOV, TODAY).ratio).toBeNull()
    const noMaterial = monthSum({ ...full, receipts: [], spends: [] }, NOV, TODAY)
    expect([noMaterial.material, noMaterial.ratio, noMaterial.left]).toEqual([null, null, 1_530_000 - 850_000])
  })

  it('AC-13506.1: 매출이 들어온 마지막 날은 오늘을 넘지 않는다', () => {
    const sum = monthSum(data({ days: [day('2026-12-12', 900), day('2026-12-13', 0), day('2026-12-31', 0)] }), DEC, TODAY)
    expect(sum.salesUntil).toBe('2026-12-13')
  })
})

describe('앞 달과 견주기', () => {
  const sum = (more: Partial<MonthSum>): MonthSum => ({ ...monthSum(full, NOV, TODAY), ...more })

  it('AC-13506.5: 비율 차이는 보이는 숫자끼리 뺀다', () => {
    expect(diff(sum({ ratio: 123 }), sum({ ratio: 115 })).ratio).toBe(8) // 12.3% − 11.5%
    expect(diff(sum({ ratio: 110 }), sum({ ratio: 123 })).ratio).toBe(-13)
  })

  it('AC-13506.6: 모르는 것이 있는 칸만 견주지 않는다', () => {
    const now = sum({ income: 100, out: 60, left: 40, ratio: 120 })
    expect(diff(now, sum({ income: 90, out: 70, left: 20, ratio: 115 }))).toMatchObject({ income: 10, out: -10, left: 20, ratio: 5 })
    expect(diff(now, sum({ income: null, out: 70, left: null, ratio: 115 }))).toMatchObject({ income: null, out: -10, left: null, ratio: 5 })
    expect(diff(now, sum({ income: 90, out: 70, staffKnown: false, left: null, ratio: null }))).toMatchObject({ income: 10, out: null, left: null, ratio: null })
    expect(diff(sum({ staffKnown: false, left: null }), now).out).toBeNull()
  })

  it('AC-13506.3: 이번 달은 앞 달과 견주지 않는다', () => {
    const d = diff(monthSum(sampleData(), DEC, SAMPLE_TODAY), monthSum(sampleData(), NOV, SAMPLE_TODAY))
    expect([d.income, d.out, d.left, d.ratio]).toEqual([null, null, null, null])
    expect(Object.values(d.costs).every((v) => v === null)).toBe(true)
  })

  it('AC-13506.6: 항목마다의 차이. 앞 달에 없던 항목은 늘어난 돈, 급여 · 재료비가 없던 달은 견주지 않는다', () => {
    const prev = sum({
      costs: [
        { item: '월세', amount: 200_000 },
        { item: '직원 급여', amount: null },
      ],
    })
    expect(diff(sum({}), prev).costs).toEqual({ '직원 급여': null, 월세: 50_000, 재료비: null, '사무 · 생활용품': 20_000, '자잘한 지출': 10_000 })
    // 앞 달에 적은 돈이 하나도 없으면(쓰기 전 달) 견주지 않는다
    const before = sum({ costs: [{ item: '직원 급여', amount: null }] })
    expect(Object.values(diff(sum({}), before).costs)).toEqual([null, null, null, null, null])
  })
})

describe('띠에 쓸 빠진 것', () => {
  const gaps = (more: Partial<CashData>, month = NOV) => gapsOf(monthSum({ ...full, ...more }, month, TODAY), TODAY)

  it('AC-13506.2: 매출 → 급여 → 재료비 차례로 빠진 것을 준다', () => {
    expect(gaps({})).toEqual([])
    expect(gaps({ days: [], pay: [] })).toEqual(['sales', 'staff'])
    expect(gaps({ pay: [] })).toEqual(['staff'])
    expect(gaps({ receipts: [], spends: [] })).toEqual(['material'])
    expect(gaps({ receipts: [], spends: [], pay: [] })).toEqual(['staff']) // 재료비는 매출 · 급여가 있을 때만
    expect(gaps({ receipts: [], spends: [], days: [] })).toEqual(['sales'])
  })

  const only = (from: string, to: string) => ({ days: full.days.filter((d) => d.date >= from && d.date <= to) })

  it('AC-13506.7: 매출 줄이 없는 날이 나흘 넘게 이어지면(앞 · 가운데 · 끝) 덜 찬 매출이다', () => {
    expect(gaps(only('2026-11-05', '2026-11-26'))).toEqual([]) // 앞 나흘 · 끝 나흘
    expect(gaps(only('2026-11-06', '2026-11-30'))).toEqual(['salesPart'])
    expect(gaps(only('2026-11-01', '2026-11-25'))).toEqual(['salesPart'])
    expect(gaps({ days: full.days.filter((d) => d.date < '2026-11-10' || d.date > '2026-11-14') })).toEqual(['salesPart'])
    expect(gaps({ ...only('2026-11-01', '2026-11-20'), receipts: [], spends: [] })).toEqual(['salesPart', 'material'])
    // 줄은 있어도 금액을 모르는 날은 매출이 없는 날이다
    expect(gaps({ days: full.days.map((d) => (d.date <= '2026-11-12' ? day(d.date, null) : d)) })).toEqual(['salesPart'])
  })

  it('AC-13506.7: 덜 찬 달은 남은 돈 · 비율이 모름이고, 들어온 돈은 앞 달과 견주지 않는다. 어느 날이 없는지 안다', () => {
    const part = monthSum({ ...full, ...only('2026-11-13', '2026-11-30') }, NOV, TODAY)
    expect([part.salesHole, part.left, part.ratio, part.income, part.out]).toEqual([{ from: '2026-11-01', to: '2026-11-12' }, null, null, 1_530_000, 1_065_999])
    const whole = monthSum(full, NOV, TODAY)
    expect([diff(part, whole).income, diff(whole, part).income]).toEqual([null, null])
    expect(diff(whole, part).out).toBe(0)
  })

  it('AC-13506.7: 이번 달은 매출이 들어온 마지막 날까지만 본다', () => {
    const days = filled(DEC, []).filter((d) => d.date <= '2026-12-13')
    expect(gaps({ days: days.slice(0, 5) }, DEC)).toEqual(['current', 'staff']) // 5일까지만 — 아직 안 온 날은 빠진 것이 아니다
    expect(gaps({ days: days.slice(8) }, DEC)).toEqual(['current', 'salesPart', 'staff'])
    expect(monthSum(data({ days: days.slice(8) }), DEC, TODAY).salesHole).toEqual({ from: '2026-12-01', to: '2026-12-08' })
  })

  it('AC-13506.3: 이번 달은 current가 먼저이고 매출 · 재료비 띠는 없다', () => {
    expect(gaps({}, DEC)).toEqual(['current', 'staff'])
    expect(gaps({ pay: [{ month: DEC, cost: 5, count: 1 }] }, DEC)).toEqual(['current'])
  })
})

describe('읽을 달과 그래프 달', () => {
  it('AC-13506.6: 그래프는 지난달까지 여섯 달, 더 앞을 고르면 그 달까지 여섯 달이다', () => {
    const six = ['2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11']
    expect(chartMonths('2026-11', TODAY)).toEqual(six)
    expect(chartMonths('2026-12', TODAY)).toEqual(six)
    expect(chartMonths('2026-06', TODAY)).toEqual(six)
    expect(chartMonths('2026-05', TODAY)).toEqual(['2025-12', '2026-01', '2026-02', '2026-03', '2026-04', '2026-05'])
  })

  it('AC-13506.6: 견줄 앞 달까지 읽는다', () => {
    expect(loadMonths('2026-11', TODAY)).toEqual({ from: '2026-05', to: '2026-12' })
    expect(loadMonths('2026-12', TODAY)).toEqual({ from: '2026-05', to: '2026-12' })
    expect(loadMonths('2026-05', TODAY)).toEqual({ from: '2025-11', to: '2026-12' })
    expect(loadMonths('2026-12', '2027-01-03')).toEqual({ from: '2026-06', to: '2027-01' })
  })
})

describe('보기 자료', () => {
  it('AC-13506.1: 6~11월은 매출 약 2억 · 재료비 비율 11~13%이고 다 찬 달, 12월은 급여 없는 이번 달이다', () => {
    const sample = sampleData()
    expect(SAMPLE_TODAY).toBe(TODAY)
    expect([sample.from, sample.to]).toEqual(['2026-05', '2026-12'])
    for (const month of chartMonths(NOV, SAMPLE_TODAY)) {
      const sum = monthSum(sample, month, SAMPLE_TODAY)
      expect(sum.sales, month).toBeGreaterThan(190_000_000)
      expect(sum.sales, month).toBeLessThan(220_000_000)
      expect(sum.ratio, month).toBeGreaterThanOrEqual(110)
      expect(sum.ratio, month).toBeLessThan(130)
      expect(sum.left, month).toBeGreaterThan(0)
      expect(gapsOf(sum, SAMPLE_TODAY), month).toEqual([])
    }
    const dec = monthSum(sample, DEC, SAMPLE_TODAY)
    expect([dec.current, dec.staffKnown, dec.left, dec.salesUntil]).toEqual([true, false, null, '2026-12-13'])
    expect(gapsOf(dec, SAMPLE_TODAY)).toEqual(['current', 'staff'])
  })

  it('AC-13505.1: 화면 시험에 쓸 줄이 다 들어 있고 부를 때마다 새 값이다', () => {
    const sample = sampleData()
    const rows = bookRows(sample, NOV)
    expect(new Set(rows.map((r) => r.source))).toEqual(new Set(['sales', 'staff', 'inv', 'sunap', 'fixed', 'own']))
    expect(rows.some((r) => r.skipped)).toBe(true)
    expect(rows.some((r) => r.item === '사무 · 생활용품')).toBe(true)
    expect(new Set(rows.filter((r) => r.source === 'own').map((r) => r.kind))).toEqual(new Set(['in', 'out']))
    expect(new Set(rows.map((r) => r.key)).size).toBe(rows.length)
    expect(sample.fixed.some((f) => f.until !== null)).toBe(true)
    expect(sample.fixed.some((f) => f.steps.length > 1)).toBe(true)
    sample.lines.length = 0
    sample.fixed[0].steps[0].amount = 1
    expect(sampleData().lines.length).toBeGreaterThan(0)
    expect(sampleData().fixed[0].steps[0].amount).not.toBe(1)
  })
})

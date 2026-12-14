import { describe, expect, it } from 'vitest'
import type { CashData } from '@/types/cashbook'
import { bookRows, filterRows, rowsByDay, SOURCE_TEXT } from './book'
import { IN_ITEMS, itemChoices, OFFICE_ITEM, OUT_ITEMS, spendItem } from './items'

// 장부 줄 셈 (spec cashbook REQ-13505, design.md 5절)

const NOV = '2026-11'
const data = (more: Partial<CashData> = {}): CashData => ({
  from: '2026-10', to: '2026-12',
  days: [], pay: [], receipts: [], spends: [], fixed: [], lines: [], skips: [], cares: [], recipes: [], items: [], groups: [], goal: 30,
  ...more,
})
const day = (date: string, total: number | null, roughTotal: number | null = null) => ({ date, total, roughTotal, noncovered: null, copay: null, insurer: null })

const full = data({
  days: [day('2026-10-31', 1), day('2026-11-25', 8_040_000), day('2026-11-29', 0), day('2026-11-30', 9_120_000), day('2026-12-01', 2)],
  pay: [{ month: '2026-10', cost: 61_000_000, count: 13 }, { month: NOV, cost: 62_400_000, count: 14 }],
  receipts: [
    { id: 'r1', day: '2026-11-27', vendor: '예시약품', material: { amount: 5_480_000, lines: 7 }, office: { amount: 90_000, lines: 2 } },
    { id: 'r2', day: '2026-11-27', vendor: null, material: { amount: 300_000, lines: 1 }, office: { amount: 0, lines: 0 } },
    { id: 'r3', day: '2026-12-02', vendor: '예시약품', material: { amount: 5, lines: 1 }, office: { amount: 0, lines: 0 } },
  ],
  spends: [
    { id: 's1', day: '2026-11-30', kind: 'cash', memo: '생수 · 종이컵', amount: 38_000 },
    { id: 's2', day: '2026-11-27', kind: 'cash', memo: '약값 현금으로 냄', amount: 120_000 },
  ],
  fixed: [
    { id: 'f1', name: '월세', payDay: 31, memo: '', until: null, steps: [{ from: '2026-06', amount: 14_000_000 }] },
    { id: 'f2', name: '장비 리스', payDay: 25, memo: '체외충격파 · 초음파', until: null, steps: [{ from: '2026-06', amount: 6_500_000 }] },
    { id: 'f3', name: '정수기', payDay: 25, memo: '', until: '2026-10', steps: [{ from: '2026-06', amount: 88_000 }] },
  ],
  lines: [
    { id: 'l1', day: '2026-11-30', kind: 'out', item: '광고비', memo: '지역 광고 11월분', amount: 4_500_000 },
    { id: 'l2', day: '2026-11-30', kind: 'in', item: '그 밖의 수입', memo: '', amount: 500_000 },
    { id: 'l3', day: '2026-10-30', kind: 'out', item: '광고비', memo: '지난달', amount: 1 },
  ],
})

describe('한 달 장부', () => {
  it('AC-13505.1: 모든 곳의 줄이 최근 날짜부터, 같은 날은 들어온 돈이 먼저다', () => {
    expect(bookRows(full, NOV).map((r) => [r.key, r.day, r.kind, r.item, r.text, r.amount, r.source])).toEqual([
      ['sales:2026-11-30', '2026-11-30', 'in', '매출', '그날 진료 매출', 9_120_000, 'sales'],
      ['own:l2', '2026-11-30', 'in', '그 밖의 수입', '–', 500_000, 'own'],
      ['pay:2026-11', '2026-11-30', 'out', '직원 급여', '11월 급여 14명', 62_400_000, 'staff'],
      ['fix:f1', '2026-11-30', 'out', '월세', '11월 월세', 14_000_000, 'fixed'],
      ['sunap:s1', '2026-11-30', 'out', '자잘한 지출', '생수 · 종이컵', 38_000, 'sunap'],
      ['own:l1', '2026-11-30', 'out', '광고비', '지역 광고 11월분', 4_500_000, 'own'],
      ['inv:r1', '2026-11-27', 'out', '재료비', '예시약품 7줄 · 거래명세서', 5_480_000, 'inv'],
      ['inv:r1:office', '2026-11-27', 'out', '사무 · 생활용품', '예시약품 2줄 · 거래명세서', 90_000, 'inv'],
      ['inv:r2', '2026-11-27', 'out', '재료비', '1줄 · 거래명세서', 300_000, 'inv'],
      ['sunap:s2', '2026-11-27', 'out', '재료비', '약값 현금으로 냄', 120_000, 'sunap'],
      ['sales:2026-11-25', '2026-11-25', 'in', '매출', '그날 진료 매출', 8_040_000, 'sales'],
      ['fix:f2', '2026-11-25', 'out', '장비 리스', '체외충격파 · 초음파', 6_500_000, 'fixed'],
    ])
    const rows = bookRows(full, NOV)
    expect(rows.filter((r) => r.lineId !== null).map((r) => r.lineId)).toEqual(['l2', 'l1'])
    expect(rows.every((r) => !r.skipped)).toBe(true)
  })

  it('AC-13505.1: 급여가 없는 달 · 금액이 0인 급여와 입고 몫은 줄이 없다', () => {
    const rows = bookRows(data({
      pay: [{ month: NOV, cost: 0, count: 3 }],
      receipts: [{ id: 'r', day: '2026-11-03', vendor: '예시약품', material: { amount: 0, lines: 2 }, office: { amount: 10, lines: 1 } }],
    }), NOV)
    expect(rows.map((r) => r.key)).toEqual(['inv:r:office'])
    expect(bookRows(data(), NOV)).toEqual([])
  })

  it('AC-13505.4: 매출이 0원이거나 모르는 날은 줄이 없고, 총액을 모르면 참고 금액을 쓴다', () => {
    const rows = bookRows(data({ days: [day('2026-11-01', 0), day('2026-11-02', null, 7_000), day('2026-11-03', null), day('2026-11-04', 5_000, 9_000)] }), NOV)
    expect(rows.map((r) => [r.day, r.amount])).toEqual([['2026-11-04', 5_000], ['2026-11-02', 7_000]])
  })

  it('AC-13505.3: 뺀 줄은 표시만 되고, 매출 줄과 직접 적은 줄은 뺄 수 없다', () => {
    const skips = ['inv:r1', 'fix:f1', 'sales:2026-11-30', 'own:l1'].map((key) => ({ month: NOV, key }))
    const rows = bookRows({ ...full, skips: [...skips, { month: '2026-10', key: 'sunap:s1' }] }, NOV)
    expect(rows).toHaveLength(12)
    expect(rows.filter((r) => r.skipped).map((r) => r.key)).toEqual(['fix:f1', 'inv:r1'])
    // 달마다 나가는 돈은 달마다 따로 뺀다
    expect(bookRows({ ...full, skips }, '2026-12').find((r) => r.key === 'fix:f1')?.skipped).toBe(false)
  })

  it('AC-13504.5: 항목 이름을 고치면 지난달 줄의 이름도 함께 바뀐다', () => {
    const renamed = { ...full, fixed: full.fixed.map((f) => (f.id === 'f1' ? { ...f, name: '건물 월세' } : f)) }
    const row = bookRows(renamed, '2026-10').find((r) => r.key === 'fix:f1')
    expect([row?.item, row?.text]).toEqual(['건물 월세', '10월 건물 월세'])
  })

  it('AC-13505.1: 날마다 묶고, 거르기 넷으로 고른다', () => {
    const rows = bookRows(full, NOV)
    expect(rowsByDay(rows).map((g) => [g.day, g.rows.length])).toEqual([['2026-11-30', 6], ['2026-11-27', 4], ['2026-11-25', 2]])
    expect(rowsByDay(rows).flatMap((g) => g.rows)).toEqual(rows)
    expect(filterRows(rows, 'all')).toEqual(rows)
    expect(filterRows(rows, 'in')).toHaveLength(3)
    expect(filterRows(rows, 'out')).toHaveLength(9)
    expect(filterRows(rows, 'mine').map((r) => r.lineId)).toEqual(['l2', 'l1'])
    expect(SOURCE_TEXT).toEqual({ sales: '매출에서', staff: '직원 탭에서', inv: '재고 탭에서', sunap: '수납일지에서', fixed: '달마다 나가는 돈', own: '직접 적음' })
  })
})

describe('항목', () => {
  it('AC-13505.2: 약값 · 약품 · 주사약 · 재료 · 소모품이면 재료비, 아니면 자잘한 지출이다', () => {
    for (const memo of ['약값 현금으로 냄', '급한 약품 구입', '주사약 2통', '깁스 재료', '치료 소모품']) expect(spendItem(memo), memo).toBe('재료비')
    for (const memo of ['생수 · 종이컵', '주차 지원', '직원 간식', '']) expect(spendItem(memo), memo).toBe('자잘한 지출')
  })

  it('AC-13505.1: 고를 항목은 기본 이름 + 달마다 항목 이름이고 겹치지 않는다', () => {
    expect(OUT_ITEMS).toEqual(['직원 급여', '원장님 급여', '재료비', '월세', '세금 · 4대보험', '장비 리스', '광고비', '관리비', '청소 · 세무 외주비', '이자', '자잘한 지출', '수리 · 집기', '그 밖의 지출'])
    expect(IN_ITEMS).toEqual(['그 밖의 수입', '이자 수입', '임대 수입'])
    expect(OFFICE_ITEM).toBe('사무 · 생활용품')
    expect(itemChoices('out', full.fixed)).toEqual([...OUT_ITEMS, '정수기'])
    expect(itemChoices('out', [...full.fixed, { ...full.fixed[2], id: 'f9' }])).toEqual([...OUT_ITEMS, '정수기'])
    expect(itemChoices('in', full.fixed)).toEqual([...IN_ITEMS])
  })
})

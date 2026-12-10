import { describe, expect, it } from 'vitest'
import { isRevenueDays } from '@/lib/bridge/revenueResult'
import { readGrid } from '@/lib/parsers/common'
import type { RevenueDayRow } from '@/types/revenue'
import type { PaidRow } from '@/types/uisMerge'
import { makeFakeUisarang, UIS_FAKE_TODAY } from '../../../../fixtures/make-fake-uisarang'
import { squash } from './cells'
import { readLabels, spanOf } from './labels'
import { paidMoney, paidRevenueRow, uisRevenueRow, type UisMoney } from './money'
import { readPaid } from './paid'
import { readUisFile } from './readFile'

// 매출 맞춤 규칙(specs/uis-merge design.md §8 · AC-11112.2, TASK-4): 일일수입통계 위쪽 표 합계 줄과 환자별 수납 합이 같은 규칙으로 매출 한 날 줄이 된다

const DAY = '2026-11-02'
// testBooks INCOME_TOTAL과 같은 금액: 총진료비 = 급여총액 + 비급여, 급여총액 = 청구액 + 본인부담금, 진료수납액 = 현금 + 카드
const MONEY: UisMoney = {
  total: 1_364_000,
  covered: 1_114_000,
  insurer: 812_340,
  copay: 301_660,
  noncovered: 250_000,
  paid: 551_660,
  cash: 151_660,
  card: 400_000,
}
const ROW: RevenueDayRow = {
  date: DAY,
  visits: 46,
  newPatients: null,
  returnVisits: null,
  total: 1_364_000,
  insurer: 812_340,
  noncovered: 250_000,
  copay: 301_660,
  otherTotal: 0,
  cash: 151_660,
  card: 400_000,
  transfer: 0,
  receivableIn: 0,
  unconfirmed: false,
  splitUnconfirmed: false,
}
const NINE_NULL = {
  total: null,
  insurer: null,
  noncovered: null,
  copay: null,
  otherTotal: null,
  cash: null,
  card: null,
  transfer: null,
  receivableIn: null,
}
const SPLIT_NULL = { insurer: null, noncovered: null, copay: null, otherTotal: null }

const row = (money: Partial<UisMoney> = {}, visits: number | null = 46) => uisRevenueRow(DAY, { ...MONEY, ...money }, visits)

describe('AC-11112.2 uisRevenueRow — 일일수입통계와 같은 맞춤 규칙', () => {
  it('AC-11112.2: 확인된 날 → 금액 그대로 · 기타 = 총 − 청구 − 본인 − 비급여 · 이체 0 · 미수 입금 0 · 신환 · 재진 null', () => {
    expect(row()).toStrictEqual(ROW)
    expect(isRevenueDays({ days: [row()], codes: [] })).toBe(true)
  })

  it('AC-11112.2: 내원 수는 받은 그대로(null이면 null)', () => {
    expect(row({}, null)).toStrictEqual({ ...ROW, visits: null })
    expect(row({}, 3).visits).toBe(3)
  })

  it.each([
    ['총진료비 없음', { total: null }],
    ['현금 없음', { cash: null }],
    ['카드 없음', { card: null }],
    ['총진료비 음수', { total: -5 }],
    ['현금 음수(환불)', { cash: -10_000, paid: 390_000 }],
    ['카드 음수', { card: -1, paid: 151_659 }],
    ['진료수납액 ≠ 현금 + 카드', { paid: 551_661 }],
  ])('AC-11112.2: %s → 금액을 셀 수 없음(아홉 칸 null)', (_, money) => {
    const result = row(money)
    expect(result).toStrictEqual({ ...ROW, ...NINE_NULL, unconfirmed: true, splitUnconfirmed: false })
    expect(isRevenueDays({ days: [result], codes: [] })).toBe(true)
  })

  it('AC-11112.2: 진료수납액이 없으면 그 맞춤은 보지 않는다', () => {
    expect(row({ paid: null })).toStrictEqual(ROW)
  })

  it.each([
    ['청구액 없음', { insurer: null }],
    ['본인부담금 없음', { copay: null }],
    ['비급여 없음', { noncovered: null }],
    ['급여총액 없음', { covered: null }],
    ['청구액 음수', { insurer: -1, covered: 301_659 }],
    ['청구액 + 본인부담금 ≠ 급여총액', { covered: 1_114_001 }],
    ['기타 음수(비급여가 너무 큼)', { noncovered: 250_001 }],
  ])('AC-11112.2: %s → 나눔만 셀 수 없음(나눔 네 칸 null)', (_, money) => {
    const result = row(money)
    expect(result).toStrictEqual({ ...ROW, ...SPLIT_NULL, splitUnconfirmed: true })
    expect(isRevenueDays({ days: [result], codes: [] })).toBe(true)
  })

  it('AC-11112.2: 기타는 나머지(총진료비가 더 크면 그만큼)', () => {
    expect(row({ total: 1_370_000 })).toStrictEqual({ ...ROW, total: 1_370_000, otherTotal: 6_000 })
  })
})

// 환자별 수납 한 날 줄들(testBooks PAID_LINES를 (차트, 날)로 합친 것)
const PAID: PaidRow[] = [
  { chart: '880077', day: DAY, insurance: '건강보험', total: 30_000, covered: 30_000, insurer: 21_000, copay: 9_000, noncovered: 0, paid: 9_000, cash: 9_000, card: 0, cashReceipt: 9_000 },
  { chart: '000881', day: DAY, insurance: '건강보험', total: 82_900, covered: 12_900, insurer: 9_030, copay: 3_870, noncovered: 70_000, paid: 73_870, cash: 0, card: 73_870, cashReceipt: 0 },
]

describe('AC-11112.2 환자별 수납 합 → 매출 한 날 줄', () => {
  it('AC-11112.2: 칸마다 더한다(현금영수증은 현금 안이라 쓰지 않음)', () => {
    expect(paidMoney(PAID)).toStrictEqual({
      total: 112_900,
      covered: 42_900,
      insurer: 30_030,
      copay: 12_870,
      noncovered: 70_000,
      paid: 82_870,
      cash: 9_000,
      card: 73_870,
    })
  })

  it('AC-11112.2: 모든 줄이 빈 칸이면 null, 일부만 비면 있는 값의 합', () => {
    const rows = [{ ...PAID[0], copay: null, card: null }, { ...PAID[1], copay: null }]
    expect(paidMoney(rows)).toMatchObject({ copay: null, card: 73_870 })
    expect(paidMoney([])).toStrictEqual({ total: 0, covered: null, insurer: null, copay: null, noncovered: null, paid: null, cash: null, card: null })
  })

  it('AC-11112.2: 그 날 줄 = uisRevenueRow(날, 합, 수납 환자 수)', () => {
    const result = paidRevenueRow(DAY, PAID)
    expect(result).toStrictEqual(uisRevenueRow(DAY, paidMoney(PAID), 2))
    expect(result).toStrictEqual({ ...ROW, visits: 2, total: 112_900, insurer: 30_030, noncovered: 70_000, copay: 12_870, cash: 9_000, card: 73_870 })
  })

  it('AC-11112.2: 내원 수는 서로 다른 차트번호 수', () => {
    expect(paidRevenueRow(DAY, [PAID[0], { ...PAID[0], total: 1 }, PAID[1]]).visits).toBe(2)
  })

  it('AC-11112.2: 칸이 없으면(급여총액 null) 나눔만 셀 수 없음, 현금 칸이 없으면 셀 수 없음', () => {
    expect(paidRevenueRow(DAY, PAID.map((r) => ({ ...r, covered: null })))).toMatchObject({ unconfirmed: false, splitUnconfirmed: true, insurer: null })
    expect(paidRevenueRow(DAY, PAID.map((r) => ({ ...r, cash: null })))).toMatchObject({ unconfirmed: true, total: null })
  })
})

describe('AC-11112.2 가짜 의사랑 한 달: 날마다 환자별 수납 합 줄 = 일일수입통계 위쪽 표 줄', () => {
  const month = makeFakeUisarang()

  function readPaidBytes(bytes: Uint8Array): PaidRow[] {
    const grid = readGrid(bytes)
    if (!grid.ok) throw new Error(grid.code)
    const at = grid.value.findIndex((r) => r.map(squash).includes('차트번호'))
    const result = readPaid(grid.value, at, spanOf(readLabels(grid.value, at)), UIS_FAKE_TODAY)
    if (!result.ok) throw new Error(result.code)
    return result.value.rows
  }

  it('AC-11112.2: 진료한 날마다 같다(같은 맞춤 규칙 · 내원 = 인원계)', () => {
    const paysum = month.files.filter((f) => f.kind === 'paysum')
    expect(paysum).toHaveLength(month.answer.days.length)
    for (const file of paysum) {
      const day = file.span!.from
      const income = readUisFile(file.bytes, UIS_FAKE_TODAY)
      if (income.status !== 'read' || income.read.kind !== 'income') throw new Error(`${day} 받지 못함`)
      const daily = month.files.find((f) => f.kind === 'paid' && f.dated === false && f.span?.from === day)!
      expect(paidRevenueRow(day, readPaidBytes(daily.bytes))).toStrictEqual(income.read.row)
    }
  })
})

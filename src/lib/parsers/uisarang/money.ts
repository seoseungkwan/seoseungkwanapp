import type { RevenueDayRow } from '@/types/revenue'
import type { PaidRow } from '@/types/uisMerge'

// 의사랑 매출 맞춤 규칙(specs/uisarang-upload design.md §4-1 → specs/uis-merge design.md §8) [환자 자료 구역].
// 일일수입통계 위쪽 표 합계 줄(income.ts)과 환자별 수납 한 날 합(저장 계획 · 합본)이 같은 규칙으로 매출 한 날 줄이 된다.
// 현금은 현금수납액만 쓴다 — 현금영수증은 이미 현금 안에 들어 있다(AC-8803.7)

/** 한 날 금액(원, 원 미만은 읽은 자리에서 이미 버림). 칸이 없거나 빈칸이면 null */
export type UisMoney = {
  total: number | null // 총진료비
  covered: number | null // 급여총액
  insurer: number | null // 청구액
  copay: number | null // 본인부담금
  noncovered: number | null // 비급여
  paid: number | null // 진료수납액
  cash: number | null // 현금수납액
  card: number | null // 카드수납액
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
} as const

const below0 = (n: number | null): boolean => n === null || n < 0

/**
 * 한 날 금액 → 매출 한 날 줄. 신환 · 재진은 null(초진수는 신환이 아니다), 계좌이체는 현금에 들어 있어 0, 미수 입금은 엑셀에 없어 0.
 * 총진료비 · 현금 · 카드가 없거나 음수이거나 진료수납액 ≠ 현금 + 카드면 금액을 셀 수 없음(아홉 칸 null).
 * 청구 · 본인부담 · 비급여 · 급여총액 가운데 없거나 음수, 기타 음수, 청구 + 본인부담 ≠ 급여총액이면 나눔만 셀 수 없음
 */
export function uisRevenueRow(date: string, money: UisMoney, visits: number | null): RevenueDayRow {
  const head = { date, visits, newPatients: null, returnVisits: null }
  const { total, cash, card, paid } = money
  if (total === null || cash === null || card === null || total < 0 || cash < 0 || card < 0 || (paid !== null && paid !== cash + card)) {
    return { ...head, ...NINE_NULL, unconfirmed: true, splitUnconfirmed: false }
  }

  const { insurer, copay, noncovered, covered } = money
  const otherTotal = insurer === null || copay === null || noncovered === null ? null : total - insurer - copay - noncovered
  const split =
    insurer === null || copay === null || noncovered === null || otherTotal === null || covered === null ||
    [insurer, copay, noncovered, covered, otherTotal].some(below0) || insurer + copay !== covered
  const parts = split ? { insurer: null, noncovered: null, copay: null, otherTotal: null } : { insurer, noncovered, copay, otherTotal }
  return {
    ...head,
    total,
    insurer: parts.insurer,
    noncovered: parts.noncovered,
    copay: parts.copay,
    otherTotal: parts.otherTotal,
    cash, // 계좌이체는 현금에 들어 있다
    card,
    transfer: 0,
    receivableIn: 0, // 엑셀에 미수 입금이 없다
    unconfirmed: false,
    splitUnconfirmed: split,
  }
}

const MONEY_KEYS = ['covered', 'insurer', 'copay', 'noncovered', 'paid', 'cash', 'card'] as const

/** 환자별 수납 줄들의 칸마다 합. 모든 줄이 빈 칸(null)이면 null, 일부만 비면 있는 값의 합. 총진료비는 늘 있다 */
export function paidMoney(rows: readonly PaidRow[]): UisMoney {
  const money: UisMoney = { total: 0, covered: null, insurer: null, copay: null, noncovered: null, paid: null, cash: null, card: null }
  for (const row of rows) {
    money.total = (money.total ?? 0) + row.total
    for (const key of MONEY_KEYS) {
      const value = row[key]
      if (value !== null) money[key] = (money[key] ?? 0) + value
    }
  }
  return money
}

/** 한 날 환자별 수납 줄들 → 그 날 매출 줄(AC-11112.2). 내원 수 = 그 날 수납한 서로 다른 차트번호 수 */
export function paidRevenueRow(date: string, rows: readonly PaidRow[]): RevenueDayRow {
  return uisRevenueRow(date, paidMoney(rows), new Set(rows.map((row) => row.chart)).size)
}

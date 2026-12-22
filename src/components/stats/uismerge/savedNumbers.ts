import type { StatsRevenue } from '@/components/stats/useStatsRevenue'
import { addDays, addMonths, compareYmd, eachDay, monthOf, monthRange } from '@/lib/analytics/dates'
import { uisRevenueCodes, uisRxSums } from '@/lib/analytics/uisCaps'
import type { DateRange } from '@/types/dates'
import type { DayPayload } from '@/types/payload'
import type { RevenueMonthCode } from '@/types/revenue'
import type { UisPeriodRow, UisRxPayload } from '@/types/uisarang'
import type { UisCoverage, UisMergeReply } from '@/types/uisMerge'

// 의사랑 처방량으로 매출 쪽 처방 금액 입력 바꿔 넣기(순수 함수). 통계 탭(useUisMerge.ts가 다시 내보냄)과 의원 비교(admin/compare/stats/source.ts)가 함께 쓴다.
// React · 저장소는 타입으로만 쓴다

/** 창 메모리 합친 자료의 숫자(답 그대로): 덮은 날 · 처방 코드 · 합친 범위 · 처방량 기간 · (날, 코드) 건수 */
export type UisMergedNumbers = Pick<UisMergeReply, 'coverage' | 'codes' | 'range' | 'rxPeriods' | 'codeDays'>

/** 합친 자료가 없을 때의 덮은 날(표 · 기간 줄은 'none') */
export const NO_COVERAGE: UisCoverage = { kinds: { rxlog: [], paid: [], dayppl: [], daysum: [], paysum: [] }, rxPeriods: [], codes: 0, worked: [], range: null }

const within = (day: string, range: DateRange) => compareYmd(range.from, day) <= 0 && compareYmd(day, range.to) <= 0

/**
 * 저장본으로 보는 곳(다른 PC · 관리자)의 처방 금액 입력(spec uis-helper AC-18113.1): 저장된 처방량(uis_periods)과 날 숫자의 처방 건수로
 * 이 창에서 합친 것과 같은 모양을 만든다. 저장된 처방량이 없으면 null
 */
export function uisSavedNumbers(rx: readonly UisPeriodRow<UisRxPayload>[], days: readonly DayPayload[]): UisMergedNumbers | null {
  const inside = days.map((row) => row.day).sort(compareYmd)
  if (rx.length === 0 || inside.length === 0) return null
  const range = { from: inside[0]!, to: inside[inside.length - 1]! }
  return {
    coverage: { ...NO_COVERAGE, worked: days.filter((row) => row.totals.patients > 0).map((row) => row.day), range },
    codes: [],
    range,
    rxPeriods: rx.map(({ from, to, payload }) => ({ from, to, payload })),
    codeDays: days.flatMap((row) => row.rx.map(({ code, patients }): [string, string, number] => [row.day, code, patients])),
  }
}

type RevenueShown = Pick<StatsRevenue, 'state' | 'days' | 'codes' | 'monthCodes' | 'noDayCodes'>
// 처방 단가(c9)가 보는 달 수(collect/revenue collectPrices와 같음)
const PRICE_MONTHS = 12

// collect/revenue oldMonths · revenueView oldMonthsOf와 같은 규칙: 보는 범위에 통째로 든 달 가운데 날 단위 처방 금액이 하루도 없고 달 합계가 있는 달
function oldMonthsOf(days: RevenueShown['days'], monthCodes: readonly RevenueMonthCode[], view: DateRange): Set<string> {
  const withTotals = new Set(monthCodes.map((row) => row.month))
  const dayCodes = new Set(days.filter((row) => row.dayCodes).map((row) => row.date))
  const months = new Set<string>()
  for (let month = monthOf(view.from); compareYmd(`${month}-01`, view.to) <= 0; month = addMonths(month, 1)) {
    const whole = monthRange(month)
    const inside = compareYmd(whole.from, view.from) >= 0 && compareYmd(whole.to, view.to) <= 0
    if (inside && withTotals.has(month) && !eachDay(whole).some((day) => dayCodes.has(day))) months.add(month)
  }
  return months
}

/**
 * 합친 때 매출 쪽 처방 금액 입력(design.md §5-2, AC-11110.6): codes · monthCodes를 uisRevenueCodes(보는 범위 · 마지막 끝난 날이 든 달까지 12달)로 바꾼다.
 * 의사랑 매출 날 줄은 날 단위 처방 줄 없이 저장돼(dayCodes 거짓) 그대로 두면 보는 범위에 통째로 든 달의 달 합계가 codes에 한 번 더 더해진다(c4 · c16 두 배).
 * codes에는 총투여량(qty)도 붙인다 — 의사랑 재료비는 총투여량 × 물품 값이다(docs/research/uis-cards.md, specs/uis-helper AC-18119.1).
 * 그래서 codes가 보는 범위를 덮을 때 합친 범위 안 날 줄을 '날 단위 처방 있음'으로 보고, 그래도 옛 달로 남는 달(그 달 매출 날 줄이 하나도 없음)은 monthCodes에서 뺀다
 */
export function uisRevenueShown(revenue: RevenueShown, numbers: UisMergedNumbers, { view, lastDay }: { view: DateRange; lastDay: string }): RevenueShown {
  const last = monthOf(lastDay)
  const months = Array.from({ length: PRICE_MONTHS }, (_, i) => addMonths(last, i - PRICE_MONTHS + 1))
  const today = addDays(lastDay, 1)
  const { codes: counted, monthCodes } = uisRevenueCodes({ rxPeriods: numbers.rxPeriods, codeDays: numbers.codeDays, range: view, months, coverage: numbers.coverage, today })
  if (counted.length === 0) return { ...revenue, codes: counted, monthCodes, noDayCodes: false }
  const doses = new Map(uisRxSums(numbers.rxPeriods, view, numbers.coverage, today)?.map(({ code, qty }) => [code, qty]))
  const codes = counted.map((row) => ({ ...row, qty: doses.get(row.code) }))
  const merged = numbers.range
  const days = revenue.days.map((row) => (merged !== null && !row.dayCodes && within(row.date, merged) ? { ...row, dayCodes: true } : row))
  const shownTo = compareYmd(view.to, lastDay) <= 0 ? view.to : lastDay
  const old = oldMonthsOf(days, monthCodes, { from: view.from, to: shownTo })
  return { ...revenue, days, codes, monthCodes: monthCodes.filter((row) => !old.has(row.month)), noDayCodes: false }
}

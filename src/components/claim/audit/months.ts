import { addMonths, compareYmd, isMonth, monthOf, monthRange } from '@/lib/analytics/dates'
import type { AuditPeriod, AuditView } from '@/types/audit'
import type { DateRange } from '@/types/dates'

// 살펴볼 달들(specs/audit-ready AC-15302.1 · AC-15302.2 · AC-15305.4). 'YYYY-MM'은 글자 차례가 곧 날짜 차례라 글자로 견준다

/** 조사 기간은 36달까지 */
const MAX_MONTHS = 36
/** claim.dates는 한 번에 400일까지라 12달씩 묻는다 */
const ASK_MONTHS = 12

/** 기간 → 달들: 오늘이 든 달(조사 기간은 끝 달)부터 옛 달 차례 */
export function monthsOf(period: AuditPeriod, today: string): string[] {
  const thisMonth = monthOf(today)
  if ('back' in period) return Array.from({ length: period.back }, (_, back) => addMonths(thisMonth, -back))
  if (!isMonth(period.from) || !isMonth(period.to)) return []
  const months: string[] = []
  for (let month = period.to < thisMonth ? period.to : thisMonth; month >= period.from && months.length < MAX_MONTHS; month = addMonths(month, -1)) months.push(month)
  return months
}

/** 그 달에서 셀 날: 1일 ~ 말일, 이달은 오늘까지 */
export function visibleOf(month: string, today: string): DateRange {
  const { from, to } = monthRange(month)
  return { from, to: compareYmd(to, today) > 0 ? today : to }
}

/** 진료한 날을 물을 기간들(달은 오늘에 가까운 달부터) */
export function dateAsks(months: readonly string[], today: string): DateRange[] {
  const asks: DateRange[] = []
  let first = ''
  for (const month of months) {
    const last = asks.at(-1)
    if (last && month > addMonths(first, -ASK_MONTHS)) last.from = visibleOf(month, today).from
    else {
      asks.push(visibleOf(month, today))
      first = month
    }
  }
  return asks
}

/** 'YYYY-MM' → '2026년 7월' */
export const monthText = (month: string) => `${month.slice(0, 4)}년 ${Number(month.slice(5, 7))}월`

/** 달들의 첫 달 ~ 끝 달(차례는 상관없다) */
export function periodText(months: readonly string[]): string {
  const sorted = [...months].sort()
  const [first, last] = [sorted[0], sorted[sorted.length - 1]]
  if (!first) return ''
  return first === last ? monthText(first) : `${monthText(first)} ~ ${monthText(last)}`
}

/**
 * 산 것과 청구한 것을 견줄 달(옛 달부터): 엑셀이 맡은 달 가운데 살펴본 달. 이달은 끝나지 않아 뺀다.
 * noFile = 살펴봤지만 엑셀에 없는 달, notSeen = 엑셀에는 있지만 안 살펴봤거나 못 읽은 달
 */
export function compareOf(view: Pick<AuditView, 'months' | 'purchase'>, today: string): { months: string[]; noFile: string[]; notSeen: string[] } {
  const thisMonth = monthOf(today)
  const ended = (month: string) => month < thisMonth
  const seen = new Set(view.months.filter(({ state }) => state !== 'failed').map(({ month }) => month))
  const bought = new Set(view.purchase.months)
  const files = [...bought].filter(ended).sort()
  return {
    months: files.filter((month) => seen.has(month)),
    noFile: [...seen].filter((month) => ended(month) && !bought.has(month)).sort(),
    notSeen: files.filter((month) => !seen.has(month)),
  }
}

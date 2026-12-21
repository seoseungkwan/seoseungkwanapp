import { compareYmd, monthOf, monthRange } from '@/lib/analytics/dates'
import type { DateRange } from '@/types/dates'

/**
 * 목표를 읽을 날(goal-done-month AC-17801.1): 보는 기간이 다 끝난 한 달 그대로면 그 달 말일, 아니면 오늘.
 * 모으기(collect/summary.ts finishedMonth) · 의원 비교(goalMonth · goalsOf)와 같은 규칙이라, 끝난 달이면 그 달 목표 · 그 날 앞 56일 매출을 읽어 그 달 결과가 나온다
 */
export function goalDayOf(range: DateRange, today: string): string {
  const whole = monthRange(monthOf(range.from))
  return range.from === whole.from && range.to === whole.to && compareYmd(whole.to, today) < 0 ? whole.to : today
}

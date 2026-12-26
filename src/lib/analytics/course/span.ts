import { addDays, addMonths, monthOf, monthRange } from '@/lib/analytics/dates'
import type { DateRange } from '@/types/dates'

// 우리 의원 경험이 세는 기간(spec dx-course AC-21802.1). 앞 90일은 '새로 오신 분'인지, 뒤 83일은 12주를 다 지켜보는 데 쓴다

/** 이만큼 앞까지 그 병이 없어야 새로 오신 분 */
export const QUIET_DAYS = 90
export const WEEKS = 12
/** 시작한 날을 넣어 84일(12주) */
export const WATCH_DAYS = WEEKS * 7
const MONTHS = 12

export type CourseSpan = { span: DateRange; read: DateRange }

/** lastDone(진료가 끝난 마지막 날)까지 12주가 다 지난 가장 늦은 열두 달과 비트에서 읽을 기간 */
export function courseSpan(lastDone: string): CourseSpan {
  let last = monthOf(addDays(lastDone, 1 - WATCH_DAYS))
  // 그달 말일의 12주가 아직 안 지났으면 앞 달까지
  if (addDays(monthRange(last).to, WATCH_DAYS - 1) > lastDone) last = addMonths(last, -1)
  const span = { from: monthRange(addMonths(last, 1 - MONTHS)).from, to: monthRange(last).to }
  return { span, read: { from: addDays(span.from, -QUIET_DAYS), to: addDays(span.to, WATCH_DAYS - 1) } }
}

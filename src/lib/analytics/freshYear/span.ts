import { addDays, addMonths, monthOf, monthRange } from '@/lib/analytics/dates'
import type { DateRange } from '@/types/dates'

// 신환 1년이 세는 기간(spec fresh-year AC-21902.1 · AC-21902.3 · AC-21902.8). 앞 열두 달의 신환은 모두 1년이 지났고,
// 뒤 열두 달은 '매출은 어느 분에게서'의 앞 열한 달까지 다 보인다

/** 처음 온 날을 하루째로 세어 며칠째까지 더하나 */
export const STEPS = [1, 30, 90, 180, 365] as const
export const STEP_NAMES = ['처음 온 날', '30일 안', '90일 안', '180일 안', '1년 안'] as const
export const YEAR = 365
export const MONTHS = 24
/** 앞 열두 달 = 1년이 다 지난 달, 뒤 열두 달 = 최근 열두 달 */
export const HALF = MONTHS / 2
/** 1년 매출 크기 나눔(원). from 이상 다음 from 미만 */
export const BANDS = [
  { name: '5만 원 미만', from: -Infinity },
  { name: '5만 ~ 10만 원', from: 50_000 },
  { name: '10만 ~ 30만 원', from: 100_000 },
  { name: '30만 ~ 50만 원', from: 300_000 },
  { name: '50만 ~ 100만 원', from: 500_000 },
  { name: '100만 원 이상', from: 1_000_000 },
] as const
const PARTS = 4

export type YearSpan = { from: string; to: string }

/** lastDone(진료가 끝난 마지막 날)까지 다 끝난 가장 늦은 달까지의 스물네 달 */
export function yearSpan(lastDone: string): YearSpan {
  const month = monthOf(lastDone)
  const to = monthRange(month).to === lastDone ? month : addMonths(month, -1)
  return { from: addMonths(to, 1 - MONTHS), to }
}

export const monthsOf = ({ from }: Pick<YearSpan, 'from'>): string[] => Array.from({ length: MONTHS }, (_, i) => addMonths(from, i))

/** 비트에서 나눠 읽을 여섯 달씩(옛것부터) */
export function yearParts({ from }: YearSpan): DateRange[] {
  const size = MONTHS / PARTS
  return Array.from({ length: PARTS }, (_, i) => ({ from: monthRange(addMonths(from, i * size)).from, to: monthRange(addMonths(from, (i + 1) * size - 1)).to }))
}

/** 그달 말일에 처음 온 분까지 step일이 다 지났나 */
export const passed = (month: string, step: number, to: string): boolean => addDays(monthRange(month).to, step - 1) <= monthRange(to).to

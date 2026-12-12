import { addDays, addMonths, compareYmd, isYmd, monthOf, monthRange } from '@/lib/analytics/dates'
import type { DateRange } from '@/types/dates'

// 비트 목록 기간 줄의 계산(specs/erp-tab AC-11410.1 ~ .3). 날짜는 모두 한국 날짜 글자다. 글은 시안 그대로

export type QuickPeriod = 'yesterday' | 'thisMonth' | 'lastMonth'
export const QUICK_PERIODS: readonly { key: QuickPeriod; label: string }[] = [
  { key: 'yesterday', label: '어제' },
  { key: 'thisMonth', label: '이번 달' },
  { key: 'lastMonth', label: '지난달' },
]

/** 이번 달 = 1일 ~ 오늘(오늘 뒤는 셀 수 없다), 지난달 = 1일 ~ 말일 */
export function quickPeriod(key: QuickPeriod, today: string): DateRange {
  if (key === 'yesterday') return { from: addDays(today, -1), to: addDays(today, -1) }
  if (key === 'thisMonth') return { from: monthRange(monthOf(today)).from, to: today }
  return monthRange(addMonths(monthOf(today), -1))
}

/** 연도를 치는 중에는 날짜 칸이 잠깐 '0202-12-01' 같은 옛 해를 준다 — 아직 고르지 않은 것으로 본다 */
const FIRST_DAY = '2000-01-01'
const picked = (date: string) => isYmd(date) && compareYmd(date, FIRST_DAY) >= 0

/** [목록 만들기]를 막는 까닭. 셀 수 있는 기간이면 null(길이 제한은 없다) */
export function periodProblem(from: string, to: string, today: string): string | null {
  if (!picked(from) || !picked(to)) return '시작일과 끝일을 골라 주세요.'
  if (compareYmd(from, to) > 0) return '시작일이 끝일보다 뒤예요.'
  return compareYmd(to, today) > 0 ? '오늘 뒤 날짜는 고를 수 없어요.' : null
}

const SECONDS_PER_DAY = 2

/** 남은 날 수 → 어림 시간(하루 2초쯤) */
export function leftText(days: number): string {
  const left = days * SECONDS_PER_DAY
  return left >= 60 ? `${Math.floor(left / 60)}분 ${left % 60}초` : `${left}초`
}

import { addDays, addMonths, addMonthsToDay, monthOf, monthRange } from '@/lib/analytics/dates'
import type { DateRange } from '@/types/dates'
import type { SnapshotKey, SnapshotMonthKey, SnapshotPart, SnapshotQuickKey } from '@/types/snapshot'

// 통계 통째 저장본의 기간 열쇠·읽을 범위·오래됨(spec stats-snapshot AC-4202.1). 순수 모듈이다 — 날짜 셈은 lib/analytics/dates.ts만 부른다.
// 매일 일은 6달치(오늘 − 180일이 든 달 1일 ~ 어제), 달마다 일은 2년치(이번 달 − 23달 1일 ~ 지난달 말일)를 읽는다

const MONTH_KEYS: readonly SnapshotMonthKey[] = ['m01', 'm02', 'm03', 'm04', 'm05', 'm06', 'm07', 'm08', 'm09', 'm10', 'm11', 'm12']
// 올해 누적 ytd = 1월 1일 ~ 지난달 말일(달마다 일이 저장, spec stats-board AC-10007.3 · AC-10007.4). 1월에는 없다(ytdRange null)
export const SNAPSHOT_KEYS: readonly SnapshotKey[] = ['q7d', 'q30d', 'q90d', 'q12m', ...MONTH_KEYS, 'ytd', 'all']
export const DAY_QUICK_KEYS: readonly SnapshotQuickKey[] = ['q7d', 'q30d', 'q90d']

const RING = 12 // 고리 달 수(이번 달 − 11 ~ 이번 달)
const DAY_READ_DAYS = 180
const MONTH_READ_MONTHS = 23

export function isSnapshotKey(value: unknown): value is SnapshotKey {
  return typeof value === 'string' && (SNAPSHOT_KEYS as readonly string[]).includes(value)
}

/** 'YYYY-MM' → 'mMM' */
export function monthKeyOf(month: string): SnapshotMonthKey {
  return MONTH_KEYS[Number(month.slice(5, 7)) - 1]!
}

/** 이번 달 − 11 ~ 이번 달, 옛 달부터 12개 */
export function ringMonths(today: string): string[] {
  const now = monthOf(today)
  return Array.from({ length: RING }, (_, i) => addMonths(now, i - (RING - 1)))
}

/** 지난달 말일 */
export function lastMonthEnd(today: string): string {
  return addDays(`${monthOf(today)}-01`, -1)
}

/**
 * 작년 같은 날(spec year-compare AC-12901.1). 달 말일이면 작년 그 달 말일(2월 28일 → 윤년이면 2월 29일).
 * 최근 12달의 견줄 기간 끝 — 화면 기간 · 저장 · 다시 저장할지 · 옛 저장본 가르기가 모두 이 날로 본다
 */
export function yearAgoEnd(to: string): string {
  const month = monthOf(to)
  return to === monthRange(month).to ? monthRange(addMonths(month, -12)).to : addMonthsToDay(to, -12)
}

/** 올해 누적(ytd)이 센 범위: 올해 1월 1일 ~ 지난달 말일. 1월이면 지난달 말일이 작년이라 null */
export function ytdRange(today: string): DateRange | null {
  const to = lastMonthEnd(today)
  if (to.slice(0, 4) !== today.slice(0, 4)) return null
  return { from: `${to.slice(0, 4)}-01-01`, to }
}

/** 매일 일이 읽는 범위: 오늘 − 180일이 든 달 1일 ~ 어제 */
export function dayRead(today: string): DateRange {
  return { from: monthRange(monthOf(addDays(today, -DAY_READ_DAYS))).from, to: addDays(today, -1) }
}

/** 달마다 일이 읽는 범위: 이번 달 − 23달 1일 ~ 지난달 말일(800일 이하) */
export function monthRead(today: string): DateRange {
  return { from: monthRange(addMonths(monthOf(today), -MONTH_READ_MONTHS)).from, to: lastMonthEnd(today) }
}

/** 매일 줄: q7d·q30d·q90d의 칸, 이번 달 m 열쇠의 칸, all의 report. 나머지는 달마다 줄 */
export function isDayRow(key: SnapshotKey, part: SnapshotPart, today: string): boolean {
  if (key === 'all') return part === 'report'
  return (DAY_QUICK_KEYS as readonly string[]).includes(key) || key === monthKeyOf(monthOf(today))
}

/** 오래됨: 매일 줄은 자료 끝 날 < 어제, 달마다 줄은 자료 끝 날 < 지난달 말일 */
export function isStale(key: SnapshotKey, part: SnapshotPart, asOf: string, today: string): boolean {
  const due = isDayRow(key, part, today) ? addDays(today, -1) : lastMonthEnd(today)
  return asOf < due
}

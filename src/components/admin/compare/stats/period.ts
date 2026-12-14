import { boardPeriod, monthPeriodKey, wantOf, type PeriodPick } from '@/components/stats/board/periods'
import { rangeOf, statsRange, type StatsPeriod, type StatsRange } from '@/components/stats/view'
import { addMonths, monthOf, monthRange } from '@/lib/analytics/dates'
import { lastMonthEnd, ringMonths, ytdRange } from '@/lib/snapshot/keys'
import type { DateRange } from '@/types/dates'
import type { SnapshotWant } from '@/types/snapshot'
import type { BoardPeriod, BoardPeriodKey } from '@/types/statsBoard'
import type { NoteWords } from './types'

// 의원 비교 '통계 나란히 보기'의 기간(spec compare-all design.md §3 · §6-3). 순수 모듈이다.
// 새 날짜 셈을 만들지 않고 통계 탭 함수(boardPeriod · wantOf · statsRange · rangeOf)만 부른다 — 늘 '저장본으로 그릴 때'의 범위라
// 최근 12달 · 올해 누적은 지난달 말일에서 끊긴다. 매출을 세는 끝 날도 같은 날이다(저장본이 없는 의원 · 의사랑 의원도 같음)

/** 의원 비교 화면이 고르는 기간 */
export type Span = { kind: 'month'; month: string } | { kind: 'q7d' | 'q30d' | 'q90d' | 'q12m' | 'ytd' }
/** 날짜를 직접 적은 기간까지(통계 탭 '직접 고르기'와 같은 기간). MediAi 통계 묻기(spec mediai-stats)만 만들고 의원 비교 화면은 만들지 않는다 */
export type AnySpan = Span | { kind: 'range'; from: string; to: string }

function pickOf(span: AnySpan): PeriodPick {
  if (span.kind === 'range') return { key: 'custom', from: span.from, to: span.to }
  // 달은 '지난달'도 달 열쇠로 부른다(이름이 '2026년 11월'이 되게)
  return { key: span.kind === 'month' ? (monthPeriodKey(span.month) as Exclude<BoardPeriodKey, 'custom'>) : span.kind }
}

/** 고른 기간 → 통계 탭이 저장본으로 그릴 때의 기간(범위 · 앞 기간 · 이름) */
export function comparePeriod(span: AnySpan, today: string): BoardPeriod {
  return boardPeriod(pickOf(span), { today, savedAt: today })
}

/** 고른 기간 → 읽을 저장본 열쇠(옛 달이면 old, 직접 적은 날짜면 custom = 저장본 없음) */
export function compareWant(span: AnySpan, today: string): SnapshotWant {
  return wantOf(pickOf(span), today)
}

const QUICK: Readonly<Record<'q7d' | 'q30d' | 'q90d' | 'q12m', StatsPeriod>> = { q7d: '7d', q30d: '30d', q90d: '90d', q12m: '12m' }

/**
 * 매출 · 코드 매출을 세는 범위와 끝 날. 끝 날은 날 숫자를 세는 범위의 끝 그대로다:
 * 한 달 = 그 달 말일 · 7 · 30 · 90일 = 어제 · 최근 12달 · 올해 누적 = 지난달 말일(통계 탭 매출 카드는 어제까지라 비교에서만 당긴다) · 직접 적은 날짜 = 그 끝 날
 */
export function compareRange(span: AnySpan, today: string): { range: StatsRange; lastDay: string } {
  const { from, to } = comparePeriod(span, today).range
  const range =
    span.kind === 'month'
      ? rangeOf(today, { kind: 'month', unit: 'day', month: span.month }, false)
      : span.kind === 'ytd'
        ? rangeOf(today, { kind: 'custom', unit: 'month', from, to }, false)
        : span.kind === 'range'
          ? rangeOf(today, { kind: 'custom', unit: 'day', from, to }, false)
          : statsRange(today, QUICK[span.kind])
  return { range, lastDay: to }
}

/** 늦은 저장본: 고른 기간 저장본의 끝 날이 고른 기간의 끝보다 이르다. 저장본이 없으면(null) 늦음이 아니라 빈칸이다 */
export function isLate(savedEnd: string | null, span: AnySpan, today: string): boolean {
  return savedEnd !== null && savedEnd < comparePeriod(span, today).range.to
}

/** 늦은 달 조각: 말일까지 다 찬 가장 새 달이 지난달이 아니다 */
export function isMonthsLate(monthsEnd: string | null, today: string): boolean {
  return monthsEnd !== null && monthsEnd < lastMonthEnd(today)
}

/** 옛 달: 이번 달 −11보다 앞 달(저장본 열쇠 고리에 없음) */
export function isOldMonth(span: AnySpan, today: string): boolean {
  return span.kind === 'month' && span.month < ringMonths(today)[0]!
}

/** 오늘이 1월이면 올해 누적 단추를 막는다(통계 탭과 같음 — 1월에는 그 저장본이 없다) */
export function ytdClosed(today: string): boolean {
  return ytdRange(today) === null
}

const monthNumber = (ymd: string) => Number(ymd.slice(5, 7))
const yearText = (ymd: string) => `${Number(ymd.slice(0, 4))}년 `
const dayText = (ymd: string) => `${monthNumber(ymd)}월 ${Number(ymd.slice(8, 10))}일`

/** 'YYYY-MM' → '2026년 11월' */
export const monthText = (month: string) => `${yearText(month)}${monthNumber(month)}월`

/** 날짜 범위 글: '11월 1일 – 11월 30일', 해가 걸치면 양쪽에 해를 쓴다. withYear면 같은 해라도 첫 날짜에 해를 붙인다 */
export function spanText(range: DateRange, withYear = false): string {
  const crosses = range.from.slice(0, 4) !== range.to.slice(0, 4)
  return `${crosses || withYear ? yearText(range.from) : ''}${dayText(range.from)} – ${crosses ? yearText(range.to) : ''}${dayText(range.to)}`
}

/** 고른 기간의 날짜 글(고르기 아래 줄). 최근 12달 · 올해 누적은 첫 날짜에 해를 붙인다 */
export function spanDates(span: AnySpan, today: string): string {
  return spanText(comparePeriod(span, today).range, span.kind === 'q12m' || span.kind === 'ytd')
}

/** 옛 세 표(의원 순위 · 월급 · 매출)의 달: 한 달이면 그 달, 달이 아닌 기간이면 지난달(fixed = 달 안내 글을 붙임) */
export function oldTablesMonth(span: Span, today: string): { month: string; fixed: boolean } {
  return span.kind === 'month' ? { month: span.month, fixed: false } : { month: addMonths(monthOf(today), -1), fixed: true }
}

/**
 * 목표(c85)를 보는 달: 고른 기간이 딱 끝난 한 달이면 그 달(최근 30일 · 올해 누적이 한 달과 겹치는 날도), 다른 기간이면 오늘이 든 달.
 * 통계 탭 모으기(collect/summary.ts finishedMonth)가 그 달 결과를 내는 규칙과 같다(design.md §6-6)
 */
export function goalMonth(span: AnySpan, today: string): string {
  const { from, to } = comparePeriod(span, today).range
  const month = monthOf(from)
  const whole = monthRange(month)
  return from === whole.from && to === whole.to && to < today ? month : monthOf(today)
}

/** 카드 작은 글에 넣는 말: 지난달 · 지지난달(오늘 기준), 목표를 보는 달, 앞 기간 이름 */
export function noteWords(span: AnySpan, today: string): NoteWords {
  const now = monthOf(today)
  const name = (month: string) => `${monthNumber(month)}월`
  return {
    last: name(addMonths(now, -1)),
    before: name(addMonths(now, -2)),
    goal: span.kind === 'month' || goalMonth(span, today) !== now ? name(goalMonth(span, today)) : '이번 달',
    prevName: span.kind === 'month' ? '앞 달' : comparePeriod(span, today).prevName,
  }
}

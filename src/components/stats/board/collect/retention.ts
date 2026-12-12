import { revisitRates, statsRange, type StatsPeriod, type StatsRange } from '@/components/stats/view'
import type { CohortMonth, FlowMonth, FollowCell, RetentionTotals, Split } from '@/lib/analytics/board/retention'
import { addDays, addMonthsToDay } from '@/lib/analytics/dates'
import type { DateRange } from '@/types/dates'
import type { DayPayload } from '@/types/payload'
import type { DropoffLine } from '@/types/stats'
import type { BoardPeriod } from '@/types/statsBoard'
import type { BoardSources } from './index'

// 재방문·이탈 탭 모으기(spec stats-board design.md §2). 합계만 모은다(받는 HTML이 그대로 담는다):
// - revisit: 28·29 전체 값. 저장된 날 숫자로 지금 셈(revisitRates)과 같게 — 최근 30일은 30일이 지난 신환 무리(지난 30일)로 센다
// - dropoff: 31 전체 값. 저장본 wide의 몇 번까지 받나 줄(지금 dropoff) 그대로. 하루 · 한 주 · 한 달로 볼 때만 이 기간 합계의 줄
//   (wide는 불러온 범위 전체라 두 쪽이 늘 같다, specs/stats-compare AC-12610.2)
// - totals: 이 기간 board 합계(이 기기 Worker 답 또는 저장본 board 줄)
// - months: 'YYYY-MM' → 그 달 칸(32·33 따라가기 · 35·36 흐름 · 37 남은 비율). 이 기간 합계가 덮는 달은 그것을(더 새 자료),
//   나머지 달은 저장본 달 열쇠 board로 채운다(12달 그림)

/** 28·29 칸: 30일이 지난 신환 무리 n명 중 7 · 14 · 30일 안에 다시 온 수(쌓인 수)와 30일 넘어 다시 온 수(옛 조각이 섞이면 null) */
export type RevisitCounts = { n: number; d7: number; d14: number; d30: number; later: number | null }
export type RetentionMonth = { follow: Split<FollowCell> | null; flow: FlowMonth | null; cohort: CohortMonth | null }
export type RetentionSlice = {
  revisit: { cur: RevisitCounts | null; prev: RevisitCounts | null; yoy: RevisitCounts | null } | null
  dropoff: DropoffLine[] | null
  totals: RetentionTotals | null
  months: Record<string, RetentionMonth>
}

const QUICK: Partial<Record<BoardPeriod['key'], StatsPeriod>> = { q7d: '7d', q30d: '30d', q90d: '90d', q12m: '12m' }

/** 고른 범위 하나만 세는 StatsRange(revisitRates는 current · finishedCohort · grain만 읽는다) */
function plainRange(range: DateRange, grain: StatsRange['grain']): StatsRange {
  const current = { ...range, label: '' }
  return {
    period: null,
    name: '',
    current,
    previous: { ...current, name: '', why: '' },
    lastYear: null,
    finishedCohort: null,
    load: range,
    grain,
    bucket: grain,
    label: '',
  }
}

function countsOf(days: readonly DayPayload[], range: StatsRange): RevisitCounts | null {
  const first = revisitRates({ days, covered: [], range }).firstRevisit
  if (first === null) return null
  const count = (key: string) => first.items.find((item) => item.key === key)?.count ?? 0
  const d7 = count('within7')
  const d14 = d7 + count('days8to14')
  const d30 = d14 + count('days15to30')
  const later = first.items.some((item) => item.key === 'after30') ? count('after30') : null
  return { n: first.cohort, d7, d14, d30, later }
}

function revisitOf(days: readonly DayPayload[], period: BoardPeriod): RetentionSlice['revisit'] {
  const quick = QUICK[period.key]
  const cur = quick === undefined ? plainRange(period.range, 'day') : statsRange(period.today, quick)
  const grain = cur.grain
  // 최근 30일: 지금 무리 = 지난 30일(finishedCohort), 견줄 무리 = 그 앞 30일(작년 같은 때와 볼 때는 그 무리의 작년 같은 날짜, specs/stats-compare AC-12610.3)
  const cohort = cur.finishedCohort
  const before = period.vs === 'year' ? (day: string) => addMonthsToDay(day, -12) : (day: string) => addDays(day, -30)
  const prev = cohort === null ? period.prev : { from: before(cohort.from), to: before(cohort.to) }
  return {
    cur: countsOf(days, cur),
    prev: prev === null ? null : countsOf(days, plainRange(prev, grain)),
    yoy: period.yoy === null ? null : countsOf(days, plainRange(period.yoy, grain)),
  }
}

function monthsOf(src: BoardSources): Record<string, RetentionMonth> {
  const months: Record<string, RetentionMonth> = {}
  const put = (month: string, totals: RetentionTotals) => {
    months[month] = { follow: totals.follow[month] ?? null, flow: totals.flow[month] ?? null, cohort: totals.cohort[month] ?? null }
  }
  for (const [month, board] of Object.entries(src.months)) {
    const totals = board?.retention ?? null
    if (totals !== null) put(month, totals)
  }
  const current = src.totals?.retention ?? null
  if (current !== null) {
    for (const month of new Set([...Object.keys(current.follow), ...Object.keys(current.flow), ...Object.keys(current.cohort)])) put(month, current)
  }
  return months
}

export function collectRetention(src: BoardSources): RetentionSlice {
  return {
    revisit: src.days === null ? null : revisitOf(src.days, src.period),
    dropoff: (src.period.span === undefined ? src.wide?.dropoff : src.totals?.retention?.dropoff.all) ?? null,
    totals: src.totals?.retention ?? null,
    months: monthsOf(src),
  }
}

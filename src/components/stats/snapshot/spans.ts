import { compareYmd, monthOf } from '@/lib/analytics/dates'
import { dayRead, monthKeyOf, monthRead, ringMonths, yearAgoEnd, ytdRange } from '@/lib/snapshot/keys'
import type { SnapshotKey, SnapshotQuickKey, SnapshotSpan, SnapshotWant } from '@/types/snapshot'
import type { StatsChoice } from '../periodPick'
import { rangeOf, statsRange, type StatsPeriod, type StatsRange } from '../view'

// 통째 저장 열쇠마다 센 기간(spec stats-snapshot AC-4202.2). 기간은 통계 화면과 같은 함수로 정한다 —
// 빠른 단추는 statsRange, 달은 달 고르기(rangeOf, 일별, 오늘 진료 끝 아님). 그래서 보는 의원 화면이 같은 칸을 그 병원 화면과 같은 값으로 그린다.
// span.to = min(지금 기간 끝, 읽은 끝): q12m은 이번 달 날이 비고, 지난 달은 다 찬다

export type SnapshotJob = { key: Exclude<SnapshotKey, 'all'>; range: StatsRange; span: SnapshotSpan }

const QUICK: Record<StatsPeriod, SnapshotQuickKey> = { '7d': 'q7d', '30d': 'q30d', '90d': 'q90d', '12m': 'q12m' }
// 매일 일은 이번 달 → q90d → q30d → q7d 차례(저절로 올리기가 도는 차례, q7d = 표시 줄이 맨 끝)
const DAY_PERIODS: readonly StatsPeriod[] = ['90d', '30d', '7d']

const earlier = (a: string, b: string) => (compareYmd(a, b) <= 0 ? a : b)

function jobOf(key: SnapshotJob['key'], range: StatsRange, readTo: string): SnapshotJob {
  return {
    key,
    range,
    span: { from: range.current.from, to: earlier(range.current.to, readTo), prevFrom: range.previous.from, prevTo: range.previous.to },
  }
}

const monthJob = (today: string, month: string, readTo: string) => jobOf(monthKeyOf(month), rangeOf(today, { kind: 'month', unit: 'day', month }, false), readTo)

// 올해(spec stats-board AC-10007.3): 1월 1일 ~ 지난달 말일, 기간은 직접 날짜(월별)와 같은 함수, 견줄 기간 = 작년 같은 범위(그 기간의 lastYear).
// 1월이면 지난달 말일이 작년이라 없다
function ytdJob(today: string, readTo: string): SnapshotJob[] {
  const ytd = ytdRange(today)
  if (ytd === null) return []
  const { from, to } = ytd
  const range = rangeOf(today, { kind: 'custom', unit: 'month', from, to }, false)
  const lastYear = range.lastYear
  if (lastYear === null) return []
  return [{ key: 'ytd', range, span: { from, to: earlier(to, readTo), prevFrom: lastYear.from, prevTo: lastYear.to } }]
}

// 최근 12달: 작년 쪽도 읽은 끝의 작년 같은 날까지만 센다(spec year-compare AC-12901.2 — 화면 기간 board/periods.ts와 같은 날)
function yearJob(today: string, readTo: string): SnapshotJob {
  const job = jobOf('q12m', statsRange(today, '12m'), readTo)
  return { ...job, span: { ...job.span, prevTo: yearAgoEnd(job.span.to) } }
}

/**
 * day = 이번 달 m(오늘이 1일이면 없음) → q90d → q30d → q7d, 읽은 끝 = 어제.
 * month = 고리 달 가운데 지난 11달(옛 달부터) → ytd(1월이면 없음) → q12m, 읽은 끝 = 지난달 말일
 */
export function snapshotJobs(today: string, kind: 'day' | 'month'): SnapshotJob[] {
  if (kind === 'day') {
    const readTo = dayRead(today).to
    const thisMonth = today.endsWith('-01') ? [] : [monthJob(today, monthOf(today), readTo)]
    return [...thisMonth, ...DAY_PERIODS.map((period) => jobOf(QUICK[period], statsRange(today, period), readTo))]
  }
  const readTo = monthRead(today).to
  const past = ringMonths(today).slice(0, -1)
  return [...past.map((month) => monthJob(today, month, readTo)), ...ytdJob(today, readTo), yearJob(today, readTo)]
}

/**
 * 고른 기간 → 읽을 열쇠. 빠른 단추·고리 안 달 = 열쇠, 고리보다 옛 달 = old, 해 고르기·직접 날짜(그 밖) = custom.
 * 'ytd'(통계 탭 기간 '올해 누적', spec stats-board AC-10007.4) = ytd 열쇠, 1월이면 그 줄이 없어 custom(작년에 저장한 옛 줄을 올해처럼 그리지 않는다)
 */
export function keyOfChoice(choice: StatsChoice | 'ytd', today: string): SnapshotWant {
  if (choice === 'ytd') return ytdRange(today) === null ? { kind: 'custom' } : { kind: 'key', key: 'ytd', month: null }
  if (typeof choice === 'string') return { kind: 'key', key: QUICK[choice], month: null }
  if (choice.kind !== 'month') return { kind: 'custom' }
  const ring = ringMonths(today)
  if (ring.includes(choice.month)) return { kind: 'key', key: monthKeyOf(choice.month), month: choice.month }
  return compareYmd(choice.month, ring[0]!) < 0 ? { kind: 'old' } : { kind: 'custom' }
}

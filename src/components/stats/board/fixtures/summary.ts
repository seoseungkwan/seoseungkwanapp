import type { RevenueInput } from '@/components/stats/revenueView'
import { groupKey } from '@/components/stats/treatmentView'
import type { BoardTotals } from '@/lib/analytics/board'
import type { SummaryTotals } from '@/lib/analytics/board/summary'
import { addDays, addMonths, eachDay, weekdayOf } from '@/lib/analytics/dates'
import type { DayPayload } from '@/types/payload'
import type { SavedRevenueDay } from '@/types/revenue'
import type { StatsRxGroup } from '@/types/rxGroups'
import type { BoardPeriod } from '@/types/statsBoard'
import { blankSources, type BoardSources } from '../collect'

// 요약 탭 시험 자료(spec stats-board design.md '구조' fixtures/<탭>.ts). 병원 이름 · 원장님 · 묶음 · 숫자는 모두 지어낸 값이다.
// 오늘은 2026-12-05(토) — 어제 12/4(금), 이번 주 월요일 11/30. 차트번호 · 환자 줄은 없다(합계만)

export const TODAY = '2026-12-05'

export function summaryPeriod(over: Partial<BoardPeriod> = {}): BoardPeriod {
  return {
    key: 'q30d',
    name: '최근 30일',
    range: { from: '2026-11-05', to: '2026-12-04' },
    prev: { from: '2026-10-06', to: '2026-11-04' },
    prevName: '지난 30일',
    yoy: null,
    partial: false,
    savedAt: null,
    today: TODAY,
    ...over,
  }
}
export const Q30 = summaryPeriod()
export const M11 = summaryPeriod({ key: 'm11', name: '11월', range: { from: '2026-11-01', to: '2026-11-30' }, prev: { from: '2026-10-01', to: '2026-10-31' }, prevName: '10월' })
export const THIS = summaryPeriod({ key: 'this', name: '이번 달', range: { from: '2026-12-01', to: '2026-12-04' }, prev: { from: '2026-11-01', to: '2026-11-04' }, prevName: '지난달', partial: true })

/** 묶음 셋(셋째는 처방이 없어 카드에 나오지 않는다) */
export const GROUPS: StatsRxGroup[] = [
  { id: 'g1', name: '도수치료', codes: ['DS060'], sortOrder: 1 },
  { id: 'g2', name: '주사', codes: ['INJ1', 'INJ2'], sortOrder: 2 },
  { id: 'g3', name: '빈 묶음', codes: [], sortOrder: 3 },
]
export const K1 = groupKey(['DS060'], GROUPS[0])
export const K2 = groupKey(['INJ1', 'INJ2'], GROUPS[1])

/** 일요일을 뺀 날(진료한 날) */
export const workDays = (from: string, to: string) => eachDay({ from, to }).filter((day) => weekdayOf(day) !== 7)

/** 날마다 내원 20 + 날짜 % 5(11월은 30) · 신환 2 · 도수 5 + 날짜 % 3 · 주사 3. 이번 주(11/30~)는 내원 40 · 도수 12(평소보다 많음) */
export function payload(day: string): DayPayload {
  const dom = Number(day.slice(8, 10))
  const thisWeek = day >= '2026-11-30'
  const ds = thisWeek ? 12 : 5 + (dom % 3)
  const patients = thisWeek ? 40 : day.startsWith('2026-11') ? 30 : 20 + (dom % 5)
  return {
    schemaVersion: 2,
    quality: 'valid',
    day,
    partial: false,
    totals: { patients, newPatients: 2, returning: patients - 2, unknown: 0 },
    rx: [
      { code: 'DS060', name: '도수치료', type: '처치', patients: ds, newPatients: 1, returning: ds - 1 },
      { code: 'INJ1', name: '주사', type: '주사', patients: 3, newPatients: 0, returning: 3 },
    ],
    groups: [
      { id: K1, patients: ds, newPatients: 1, returning: ds - 1 },
      { id: K2, patients: 3, newPatients: 0, returning: 3 },
    ],
    revisit: { cohort: 0, within7: null, within14: null },
  }
}
/** 그날 매출(원) = 내원 × 5만 원 */
export const won = (day: string) => payload(day).totals.patients * 50_000

export function revenueDay(day: string, total: number | null = won(day)): SavedRevenueDay {
  return {
    date: day,
    visits: 20,
    newPatients: 2,
    returnVisits: 18,
    total,
    insurer: null,
    noncovered: null,
    copay: null,
    otherTotal: null,
    cash: null,
    card: null,
    transfer: null,
    receivableIn: null,
    unconfirmed: false,
    splitUnconfirmed: false,
    roughTotal: null,
    dayCodes: true,
  } as SavedRevenueDay
}

/** 매출 탭 읽기: from~to를 덮어 읽은 저장된 날 줄(readSpan = 비교 첫날 ~ 기간 끝, 마지막 끝난 날 = to) */
export function revenueInput(days: SavedRevenueDay[], from: string, to: string): RevenueInput {
  const range = { current: { from, to }, previous: { from, to }, lastYear: null } as unknown as RevenueInput['range']
  return { range, lastDay: to, days, codes: [], monthCodes: [], groups: GROUPS, noDayCodes: false }
}

export function summaryTotals(over: Partial<SummaryTotals> = {}): SummaryTotals {
  return {
    peer: { visits: 700, newPatients: 60, revenuePerVisit: 50_000, revisit30: 62.4, onceRate: 31.8, perDay: 27.5 },
    week: { from: '11/30', to: '12/4', groups: { [K1]: 60, [K2]: 15 } },
    docs: [{ key: 'd:D01', now: { visits: 400, newPatients: 30, revenue: 20_000_000 }, prev: { visits: 380, newPatients: 28, revenue: 19_000_000 } }],
    ...over,
  }
}
export const boardTotals = (summary: SummaryTotals | null): BoardTotals => ({ v: 1, summary, revenue: null, patients: null, retention: null, rx: null, people: null, ops: null })

const SALES_SPAN = { from: '2025-01-01', to: '2026-12-04' }
const LONG_DAYS = workDays('2023-01-01', '2026-12-04').map(payload)

/** 요약 탭 카드 아홉이 모두 그려지는 화면 자료(48달 하루 숫자 · 2년 매출 · 목표 · 묶음 주 목표 · 비슷한 병원 · 원장님 달 board 12개) */
export function summarySources(at: BoardPeriod = Q30, over: Partial<BoardSources> = {}): BoardSources {
  const months: Record<string, BoardTotals> = {}
  for (let i = 0; i < 12; i += 1) {
    months[addMonths('2026-12', -i)] = boardTotals(
      summaryTotals({ docs: [{ key: 'd:D01', now: { visits: 300 + i, newPatients: 5, revenue: 15_000_000 + i }, prev: null }] }),
    )
  }
  return {
    ...blankSources(at),
    clinic: { name: '샘플정형외과의원', emr: 'bit', hours: [...Array(6).fill({ open: 540, close: 1080, lunchFrom: 780, lunchTo: 840 }), null] },
    doctors: [
      { code: 'D01', name: '원장 A' },
      { code: 'D02', name: '원장 B' },
    ],
    rxGroups: GROUPS,
    days: LONG_DAYS,
    revenue: revenueInput(workDays(SALES_SPAN.from, SALES_SPAN.to).map((day) => revenueDay(day)), SALES_SPAN.from, SALES_SPAN.to),
    goals: {
      today: TODAY,
      goal: { visits: 600, newPatients: 40, revenue: 40_000_000 },
      revenue: workDays(addDays(TODAY, -56), addDays(TODAY, -1)).map((day) => ({ day, value: won(day) })),
      onReread: () => {},
      onSave: async () => {},
    },
    calendar: { rows: [], today: TODAY, onReread: () => {} },
    totals: boardTotals(summaryTotals({ docs: [{ key: 'd:D01', now: { visits: 400, newPatients: 5, revenue: 20_000_000 }, prev: { visits: 390, newPatients: 4, revenue: 19_999_000 } }] })),
    months,
    server: {
      adCosts: [],
      doctorGoals: [],
      groupGoals: [
        { grp: K1, weekly: 70 },
        { grp: K2, weekly: 10 },
      ],
      peers: [
        { metric: 'visits', median: 650, n: 7 },
        { metric: 'revenuePerVisit', median: 45_200, n: 9 },
        { metric: 'revisit30', median: 57, n: 9 },
        { metric: 'onceRate', median: 35.2, n: 6 },
      ],
    },
    ...over,
  }
}

// 합계만인지 훑기: 숫자만 5자리 넘는 글(차트번호 모양) · 'YYYY-MM-DD' 글
export const CHART_LIKE = /^\d{5,}$/
export const DAY_LIKE = /^\d{4}-\d{2}-\d{2}$/
export function strings(value: unknown): string[] {
  if (typeof value === 'string') return [value]
  if (Array.isArray(value)) return value.flatMap(strings)
  if (typeof value === 'object' && value !== null) return Object.entries(value).flatMap(([key, item]) => [key, ...strings(item)])
  return []
}

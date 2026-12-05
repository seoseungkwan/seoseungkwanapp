import { liteMix, patientBuckets, type MixLite, type PatientsTotals, type SplitLite } from '@/lib/analytics/board/patients'
import { addMonths, compareYmd, monthOf } from '@/lib/analytics/dates'
import type { DateRange } from '@/types/dates'
import type { DayPayload } from '@/types/payload'
import type { PatientMix } from '@/types/stats'
import type { BoardSources } from './index'

// 환자 탭 모으기(spec stats-board REQ-10012 · design.md §2): 화면 자료(BoardSources) → 이 탭 카드 모델이 읽는 합계 조각(slice).
// slice는 합계만이다(받는 HTML이 그대로 담는다) — 날짜 줄 목록 · 차트번호 없음. 이미 있는 카드 숫자는 지금 셈의 입력 그대로:
// 18 · 20 · 19 = 날마다 저장된 숫자(PeriodSummary · 내원 구성과 같은 합), 6 = 비트 칸 period(patientValue), 23 = 마감한 날 수납일지 합(sumClosed),
// 22 = 저장된 처방별 신환·재진(rxVisitSplit), 21 = 비트 칸 mix(patientMix). 거르기 · 새 카드(25 · 79 · 80~84)는 Worker 합계(totals)를 쓴다

/** 날 숫자 합. first90 = null이면 그 기간에 90일초진을 모르는 날이 있다(재진에 90일초진이 들어 있다) */
export type DaySums = { visits: number; newPatients: number; first90: number | null; returning: number }
export type PatientsDays = {
  now: DaySums
  prev: DaySums | null
  yoy: DaySums | null
  bucket: PatientsTotals['bucket']
  labels: string[]
  series: [newPatients: number, first90: number | null, returning: number][]
}
export type ClosedSums = { days: number; late: number; first: number; rsvFirst: number }
/** 27의 한 달: 광고비(원, 안 적었으면 null) · 그 달 신환(날 숫자가 없으면 null) · 오늘이 든 달이면 partial */
export type AdMonth = { month: string; amount: number | null; newPatients: number | null; partial: boolean }
export type PatientsSlice = {
  days: PatientsDays | null
  mix: { all: MixLite; new: MixLite } | null
  value: { n: number; average: number; times: number } | null
  valueMonths: { month: string; n: number; average: number }[]
  rsv: ClosedSums | 'reading' | 'failed' | null
  rsvPrev: ClosedSums | null
  split: SplitLite[] | null
  ad: AdMonth[]
  totals: PatientsTotals | null
}

const AD_MONTHS = 6

// 기간 안 날 줄(같은 날은 마지막 하나, view.ts rowsIn과 같은 규칙)
function rowsIn(days: readonly DayPayload[], range: DateRange): DayPayload[] {
  const byDay = new Map<string, DayPayload>()
  for (const row of days) if (compareYmd(row.day, range.from) >= 0 && compareYmd(row.day, range.to) <= 0) byDay.set(row.day, row)
  return [...byDay.values()].sort((a, b) => compareYmd(a.day, b.day))
}

// 내원 = 신환 + 90일초진 + 재진(view.ts visitMix의 합). 90일초진을 모르는 날이 있으면 90일초진은 null이고 재진에 되돌린다(summaryCells와 같은 합)
function sumsOf(rows: readonly DayPayload[]): DaySums | null {
  if (rows.length === 0) return null
  const known = rows.every((row) => typeof row.totals.first90 === 'number')
  let newPatients = 0
  let first90 = 0
  let returning = 0
  for (const { totals } of rows) {
    newPatients += totals.newPatients
    first90 += totals.first90 ?? 0
    returning += totals.returning
  }
  return { visits: newPatients + first90 + returning, newPatients, first90: known ? first90 : null, returning: known ? returning : returning + first90 }
}

function daysOf(src: BoardSources): PatientsDays | null {
  const { days, period } = src
  if (days === null) return null
  const rows = rowsIn(days, period.range)
  const now = sumsOf(rows)
  if (now === null) return null
  const buckets = patientBuckets(period.range)
  const known = now.first90 !== null
  const series = buckets.labels.map((): [number, number | null, number] => [0, known ? 0 : null, 0])
  for (const { day, totals } of rows) {
    const cell = series[buckets.indexOf(day)]
    if (cell === undefined) continue
    cell[0] += totals.newPatients
    if (known) cell[1] = (cell[1] ?? 0) + (totals.first90 ?? 0)
    cell[2] += totals.returning + (known ? 0 : (totals.first90 ?? 0))
  }
  return {
    now,
    prev: period.prev === null ? null : sumsOf(rowsIn(days, period.prev)),
    yoy: period.yoy === null ? null : sumsOf(rowsIn(days, period.yoy)),
    bucket: buckets.bucket,
    labels: buckets.labels,
    series,
  }
}

// 마감한 날 수납일지 합(SunapSection sumClosed와 같은 셈). 그 기간에 마감한 날이 없으면 days = 0
function closedIn(src: BoardSources, range: DateRange | null): ClosedSums | null {
  const closed = src.sunap?.closed
  if (range === null || closed === undefined || typeof closed === 'string') return null
  const sums: ClosedSums = { days: 0, late: 0, first: 0, rsvFirst: 0 }
  for (const { day, late, totals } of closed) {
    if (compareYmd(day, range.from) < 0 || compareYmd(day, range.to) > 0) continue
    sums.days++
    if (late) sums.late++
    sums.first += totals.first_n
    sums.rsvFirst += totals.rsv_first
  }
  return sums
}

// 오늘이 든 달까지 6달. 그 달 신환 = 날마다 저장된 신환 합(그 달 날 줄이 없으면 null)
function adMonths(src: BoardSources): AdMonth[] {
  const thisMonth = monthOf(src.period.today)
  return Array.from({ length: AD_MONTHS }, (_, i) => {
    const month = addMonths(thisMonth, i - AD_MONTHS + 1)
    const rows = (src.days ?? []).filter((row) => row.day.startsWith(`${month}-`))
    const days = new Map(rows.map((row) => [row.day, row]))
    return {
      month,
      amount: src.server.adCosts.find((one) => one.month === month)?.amount ?? null,
      newPatients: days.size === 0 ? null : [...days.values()].reduce((sum, row) => sum + row.totals.newPatients, 0),
      partial: month === thisMonth,
    }
  })
}

/** 비트 칸 환자층(21) 한쪽이 쓸 수 있는 모양인지 — 옛 저장본 · 빠진 칸이면 던지지 않고 mix만 비운다(AC-10026.3) */
function isMix(value: unknown): value is PatientMix {
  if (typeof value !== 'object' || value === null) return false
  const mix = value as Partial<Record<keyof PatientMix, unknown>>
  const total = mix.total as { people?: unknown } | null | undefined
  return typeof total === 'object' && total !== null && typeof total.people === 'number' && Array.isArray(mix.age) && Array.isArray(mix.insurance) && Array.isArray(mix.town)
}

function mixOf(bit: BoardSources['bit']): PatientsSlice['mix'] {
  const mix = bit?.mix as { all?: unknown; new?: unknown } | null | undefined
  if (mix === null || mix === undefined || !isMix(mix.all) || !isMix(mix.new)) return null
  return { all: liteMix(mix.all), new: liteMix(mix.new) }
}

export function collectPatients(src: BoardSources): PatientsSlice {
  const { bit, split, wide, sunap } = src
  const period = bit?.period ?? null
  return {
    days: daysOf(src),
    mix: mixOf(bit),
    value: period === null ? null : { n: period.n, average: period.average, times: period.times },
    valueMonths: (wide?.values ?? []).map((one) => ({ month: one.month, n: one.n, average: one.average })),
    rsv: sunap === null ? null : typeof sunap.closed === 'string' ? sunap.closed : closedIn(src, src.period.range),
    rsvPrev: closedIn(src, src.period.prev),
    split:
      split === null
        ? null
        : split.lines.filter((line) => line.code !== '').map((line): SplitLite => [`code:${line.code}`, line.label, line.newPatients, line.total]),
    ad: adMonths(src),
    totals: src.totals?.patients ?? null,
  }
}

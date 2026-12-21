import { liteMix, patientBuckets, type MixLite, type PatientsTotals, type SplitLite } from '@/lib/analytics/board/patients'
import { addDays, addMonths, compareYmd, diffDays, monthOf, monthRange } from '@/lib/analytics/dates'
import type { DateRange } from '@/types/dates'
import type { DayPayload } from '@/types/payload'
import type { MixRow, PatientMix, PatientValueLine } from '@/types/stats'
import type { BoardPeriod } from '@/types/statsBoard'
import { boardPeriod } from '../periods'
import type { BoardSources } from './index'

// 환자 탭 모으기(spec stats-board REQ-10012 · design.md §2): 화면 자료(BoardSources) → 이 탭 카드 모델이 읽는 합계 조각(slice).
// slice는 합계만이다(받는 HTML이 그대로 담는다) — 날짜 줄 목록 · 차트번호 없음. 이미 있는 카드 숫자는 지금 셈의 입력 그대로:
// 18 · 20 · 19 = 날마다 저장된 숫자(PeriodSummary · 내원 구성과 같은 합), 6 = 비트 칸 period(patientValue), 23 = 마감한 날 수납일지 합(sumClosed),
// 22 = 저장된 처방별 신환·재진(rxVisitSplit), 21 = 비트 칸 mix(patientMix). 거르기 · 새 카드(25 · 79 · 80~84)는 Worker 합계(totals)를 쓴다.
// stats-restore(design.md §6 · §9 · §10): 23에 마감한 날 90일초진 · 마감 안 한 날, 6에 받은 치료별 줄 · 한 번 올 때 평균,
// 21에 동네 구·시 · 동 줄(5명 미만 접음)과 증감을 보일지(바로 앞 기간과 견줬을 때만)를 더 싣는다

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
/** 마감한 날 합(sumClosed와 같은 셈). notClosed = 보는 기간 진료한 날(일 줄 환자 > 0) 가운데 마감 안 한 날 수(날 숫자가 없으면 0) */
export type ClosedSums = { days: number; late: number; first: number; rsvFirst: number; d90: number; rsvD90: number; notClosed: number }
/** 21 동네 목록 한 무리: [구·시] · [동] 줄(사람 있는 줄만, 5명 미만 보통 줄은 '그 밖 N곳' 하나로 접음) */
export type TownLists = { city: MixRow[]; town: MixRow[] }
/** 21 환자층. towns = 비트 칸 구·시 · 동 줄(옛 저장본에 구·시 목록이 없으면 null), compared = 증감을 보일지(견줄 기간도 세었고 그 기간이 바로 앞 기간) */
export type PatientsMix = { all: MixLite; new: MixLite; towns: { all: TownLists; new: TownLists } | null; compared: boolean }
/** 6 신환 1명당 매출. perVisit = 한 번 올 때 평균 · lines = 받은 치료별 줄(옛 도우미 · 저장본에 없으면 null) */
export type PatientsValue = { n: number; average: number; times: number; perVisit: number | null; lines: PatientValueLine[] | null }
/** 27의 한 달: 광고비(원, 안 적었으면 null) · 그 달 신환(날 숫자가 없으면 null) · 오늘이 든 달이면 partial */
export type AdMonth = { month: string; amount: number | null; newPatients: number | null; partial: boolean }
export type PatientsSlice = {
  days: PatientsDays | null
  mix: PatientsMix | null
  value: PatientsValue | null
  valueMonths: { month: string; n: number; average: number }[]
  rsv: ClosedSums | 'reading' | 'failed' | null
  rsvPrev: ClosedSums | null
  split: SplitLite[] | null
  ad: AdMonth[]
  totals: PatientsTotals | null
}

const AD_MONTHS = 6
const MIN_TOWN = 5 // 동네 줄은 5명 이상만(liteMix · 저장본 foldRegions와 같은 수)
const CHART_LIKE = /^\d{5,}$/
const REST_LABEL = /^그 밖 ([\d,]+)곳$/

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

// 마감한 날 수납일지 합(SunapSection sumClosed와 같은 셈). 그 기간에 마감한 날이 없으면 days = 0.
// 마감 안 한 날 = 그 기간 날 줄 가운데 환자가 있는 날(옛 SunapSection worked)인데 마감한 날이 아닌 날
function closedIn(src: BoardSources, range: DateRange | null): ClosedSums | null {
  const closed = src.sunap?.closed
  if (range === null || closed === undefined || typeof closed === 'string') return null
  const sums: ClosedSums = { days: 0, late: 0, first: 0, rsvFirst: 0, d90: 0, rsvD90: 0, notClosed: 0 }
  const dates = new Set<string>()
  for (const { day, late, totals } of closed) {
    if (compareYmd(day, range.from) < 0 || compareYmd(day, range.to) > 0) continue
    sums.days++
    if (late) sums.late++
    sums.first += totals.first_n
    sums.rsvFirst += totals.rsv_first
    sums.d90 += totals.d90_n
    sums.rsvD90 += totals.rsv_d90
    dates.add(day)
  }
  sums.notClosed = rowsIn(src.days ?? [], range).filter((row) => row.totals.patients > 0 && !dates.has(row.day)).length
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

// 동네 목록 하나(저장본 foldPlaces와 같은 규칙, 이미 접힌 목록은 그대로): 사람 없는 줄은 빼고, 5명 미만 보통 줄을 '그 밖 N곳' 한 줄에 더한다(명 · 건).
// 접은 줄은 보통 줄 뒤(동 없는 주소 · 주소 없음 앞)이고 증감이 없다. 차트번호 모양 이름은 '알 수 없음'(liteMix와 같음)
function townRows(rows: readonly MixRow[], total: number): MixRow[] {
  const shown = rows.filter((row) => row.people > 0).map((row) => ({ ...row, label: CHART_LIKE.test(row.label) ? '알 수 없음' : row.label }))
  const small = shown.filter((row) => row.kind === 'row' && row.people < MIN_TOWN)
  if (small.length === 0) return shown
  const kept = shown.filter((row) => !small.includes(row))
  const rest = kept.find((row) => row.kind === 'rest')
  const places = (rest === undefined ? 0 : Number(REST_LABEL.exec(rest.label)?.[1]?.replace(/,/g, '') ?? 0)) + small.length
  const people = (rest?.people ?? 0) + small.reduce((sum, row) => sum + row.people, 0)
  const visits = (rest?.visits ?? 0) + small.reduce((sum, row) => sum + row.visits, 0)
  const folded: MixRow = { label: `그 밖 ${places.toLocaleString('en-US')}곳`, people, visits, share: total > 0 ? people / total : 0, kind: 'rest', previous: null }
  const others = kept.filter((row) => row !== rest)
  const at = others.filter((row) => row.kind === 'row').length
  return [...others.slice(0, at), folded, ...others.slice(at)]
}

function townsOf(all: PatientMix, fresh: PatientMix): PatientsMix['towns'] {
  if (!Array.isArray(all.city) || !Array.isArray(fresh.city)) return null
  const lists = (mix: PatientMix): TownLists => ({ city: townRows(mix.city, mix.total.people), town: townRows(mix.town, mix.total.people) })
  return { all: lists(all), new: lists(fresh) }
}

/**
 * 보는 기간의 바로 앞 기간(21 증감을 보일지, design.md §10): 빠른 기간 · 달은 그 고르기의 비교 기간(boardPeriod),
 * 한 달 보기(직접 열쇠)는 바로 앞 달 1일부터 같은 날 수까지(그 달 말일을 넘지 않음), 그 밖(하루 · 한 주 · 직접 고르기)은 없음
 */
function naturalPrev(period: BoardPeriod): DateRange | null {
  if (period.key !== 'custom') return boardPeriod({ key: period.key }, { today: period.today, savedAt: period.savedAt }).prev
  if (period.span !== 'month') return null
  const whole = monthRange(addMonths(monthOf(period.range.from), -1))
  const to = addDays(whole.from, diffDays(period.range.from, period.range.to))
  return { from: whole.from, to: compareYmd(to, whole.to) <= 0 ? to : whole.to }
}

const sameDays = (a: DateRange | null, b: DateRange | null) => a !== null && b !== null && a.from === b.from && a.to === b.to

function mixOf(src: BoardSources): PatientsSlice['mix'] {
  const mix = src.bit?.mix as { all?: unknown; new?: unknown } | null | undefined
  if (mix === null || mix === undefined || !isMix(mix.all) || !isMix(mix.new)) return null
  return {
    all: liteMix(mix.all),
    new: liteMix(mix.new),
    towns: townsOf(mix.all, mix.new),
    compared: mix.all.compared === true && sameDays(src.period.prev, naturalPrev(src.period)),
  }
}

// 6: 옛 저장본 · 옛 도우미 답에는 받은 치료별 줄 · 한 번 올 때 평균이 없을 수 있다(던지지 않고 null)
function valueOf(period: NonNullable<BoardSources['bit']>['period'] | undefined): PatientsValue | null {
  if (period === null || period === undefined) return null
  const { n, average, times } = period
  const { perVisit, lines } = period as Partial<Pick<NonNullable<typeof period>, 'perVisit' | 'lines'>>
  return { n, average, times, perVisit: typeof perVisit === 'number' ? perVisit : null, lines: Array.isArray(lines) ? lines : null }
}

export function collectPatients(src: BoardSources): PatientsSlice {
  const { bit, split, wide, sunap } = src
  return {
    days: daysOf(src),
    mix: mixOf(src),
    value: valueOf(bit?.period),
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

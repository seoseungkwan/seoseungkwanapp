import { weekdayBuckets } from '@/components/dashboard/summary/view'
import { rxCatalog } from '@/components/stats/rxPickView'
import type { RxLine } from '@/components/stats/view'
import type { OpsAppts, OpsPrevVisits, OpsVisits } from '@/lib/analytics/board/ops'
import type { StayTotals } from '@/lib/analytics/board/stays'
import { addDays, addMonths, addMonthsToDay, compareYmd, eachDay, monthOf, monthRange, weekdayOf } from '@/lib/analytics/dates'
import { holidayEffect, type HolidayRow } from '@/lib/analytics/holidayEffect'
import { foldHours, foldWindow, VISIT_HOURS } from '@/lib/analytics/visitHours'
import { monthTrend, rateSummary } from '@/lib/calendar/counts'
import type { MonthRate } from '@/lib/calendar/shapes'
import { calendarRange } from '@/lib/clinic/format'
import { validateRxPick } from '@/lib/payload/validate'
import { shiftOn } from '@/lib/staff/schedule'
import type { DayHours } from '@/types/clinicProfile'
import type { DateRange } from '@/types/dates'
import type { VisitHours } from '@/types/stats'
import type { BoardSources, SavedDays, WorkSchedule } from './index'

// 운영·예약 탭 모으기(spec stats-board design.md §2 · REQ-10016): 화면 자료 → 합계 조각. 받는 HTML이 그대로 담으므로 합계만이다.
// 이미 있는 카드는 지금 셈을 그대로 부른다 — 70 visitHours(저장본 bit 칸) · 69 weekdayBuckets · 71 holidayEffect · 93 monthTrend · 94 rateSummary.
// 새 칸: 76 직원 1명당(근무표) · 77 계절(날마다 저장된 내원 · 저장본 달 열쇠 board) · 98 놓친 매출 12달 · Worker 합계(접수 나눔 · 예약)
// · 102 환자가 머문 시간(new-stay: board 합계 stays · prevStays 그대로 + 코드 찾기 목록 catalog = 원장님 줄 만들기와 같은 rxCatalog)

const WEEKDAY_NAMES = ['월', '화', '수', '목', '금', '토', '일'] as const

export type OpsWeekRow = { name: string; average: number | null; partial: boolean }
/** 69 요일별 내원: 요일마다 하루 평균(WeekdaySection 값) + 하루 평균 내원(끝난 날, 버림) — 보는 기간 · 비교 기간 · 작년 같은 때 */
export type OpsWeek = { rows: OpsWeekRow[]; average: number | null; prev: number | null; yoy: number | null }
/** 76: hours = 보일 시(진료시간으로 접음), values = 그 시 접수 합 ÷ 그 시 근무 인원 합(소수 첫째 버림, 사람 0이면 null) */
export type OpsPerStaff = { hours: number[]; values: (number | null)[] }
/** 77: 최근 3해(재작년 · 작년 · 올해) 해마다 1~12월 저장된 내원 합(이번 달 · 앞으로 올 달 · 저장 없는 달은 null) */
export type OpsSeason = { years: number[]; values: (number | null)[][] }
/** 77 거르기: 저장본 달 열쇠 board 합계의 그 달 접수 건 */
export type OpsSeasonMonth = { all: number; byDoc: Record<string, number>; byRx: Record<string, number>; byDocRx: Record<string, Record<string, number>> }
export type OpsKindRow = { label: string; total: number; cancel: number; moved: number; noshow: number }
/**
 * 93 · 94: months = 이번 달을 넣은 12달(monthTrend), kinds = 보는 기간 종류별(rateSummary.byKind), current = 이번 달 'YYYY-MM'.
 * uis = 의사랑 예약으로 셌을 때만: 예약을 다 아는 달. 나머지 달은 0이 아니라 모르는 달이고, 취소 · 날짜 바꿈은 의사랑에 없다
 */
export type OpsCalendar = { months: MonthRate[]; kinds: OpsKindRow[]; current: string; uis?: string[] }
/** 102: 이 기간 · 견줄 기간 머문 시간 합계. known = board 합계에 stays 열쇠가 있고 null이 아님(아니면 옛 저장 줄 · 옛 도우미) */
export type OpsStay = { now: StayTotals | null; prev: StayTotals | null; known: boolean }

export type OpsSlice = {
  board: boolean // 이 기간 board 합계의 운영 칸이 있다
  heat: VisitHours | null
  week: OpsWeek | null
  clinicHours: DayHours[] | null
  visits: OpsVisits | null
  prevVisits: OpsPrevVisits | null
  perStaff: OpsPerStaff | 'no-schedule' | null
  season: OpsSeason | null
  seasonBy: Record<string, OpsSeasonMonth>
  holiday: HolidayRow[] | null
  /** 71이 센 최근 12달 안에 병원 정보 휴진일이 있어 공휴일과 함께 쳤다(꼬리표 '병원 휴진일 포함', stats-restore AC-17711.1). 옛 조각에는 칸이 없다 */
  holidayClosed?: boolean
  calendar: OpsCalendar | 'reading' | 'failed' | null
  appts: OpsAppts | null
  prevAppts: OpsAppts | null
  lostMonths: { labels: string[]; values: (number | null)[] } | null
  /** 23: 의사랑 예약으로 센 다음 예약 잡고 간 신환(셀 수 없으면 null) */
  nextRsv?: { fresh: number; booked: number } | null
  stay: OpsStay | null // board 합계의 운영 칸이 없으면 null
  catalog: RxLine[] // 102 코드 찾기 목록(코드 · 이름)
}

const MANWON = 10_000
const floor1 = (value: number) => Math.floor(value * 10 + 1e-9) / 10
const monthName = (month: string) => `${Number(month.slice(5, 7))}월`
const twelveMonths = (current: string) => Array.from({ length: 12 }, (_, i) => addMonths(current, i - 11))
const mapOf = <A, B>(record: Record<string, A>, pick: (a: A) => B): Record<string, B> =>
  Object.fromEntries(Object.entries(record).map(([key, value]) => [key, pick(value)]))

/** 같은 날 두 줄은 뒤의 것 하나 */
function uniqueDays(days: SavedDays): SavedDays {
  return [...new Map(days.map((row) => [row.day, row])).values()]
}

/** 기간 안 끝난 날 내원의 하루 평균(버림). 끝난 날이 없으면 null */
function dailyMean(days: SavedDays, range: DateRange | null): number | null {
  if (range === null) return null
  const rows = days.filter((row) => !row.partial && compareYmd(row.day, range.from) >= 0 && compareYmd(row.day, range.to) <= 0)
  if (rows.length === 0) return null
  return Math.floor(rows.reduce((total, row) => total + row.totals.patients, 0) / rows.length)
}

function weekOf(src: BoardSources, days: SavedDays): OpsWeek | null {
  const { period } = src
  const buckets = weekdayBuckets(days, { ...period.range, label: '' })
  if (buckets === null) return null
  const byKey = new Map(buckets.map((bucket) => [Number(bucket.key), bucket]))
  return {
    rows: WEEKDAY_NAMES.map((name, i) => {
      const bucket = byKey.get(i + 1)
      return { name, average: bucket?.values[0] ?? null, partial: bucket !== undefined && bucket.state !== 'complete' }
    }),
    average: dailyMean(days, period.range),
    prev: dailyMean(days, period.prev),
    yoy: dailyMean(days, period.yoy),
  }
}

/** 보일 시: 진료시간이 있으면 접은 첫 칸~끝 칸, 없으면 8~20시 */
function hourWindow(hours: readonly DayHours[] | null): { from: number; to: number } {
  if (hours === null || hours.every((day) => day === null)) return { from: VISIT_HOURS[0]!, to: VISIT_HOURS[VISIT_HOURS.length - 1]! }
  return foldWindow(calendarRange(hours))
}

/** 한 사람이 그 시(h:00~h+1:00)에 근무한 몫(점심 뺌, 0~1) */
function shareOfHour(shift: NonNullable<ReturnType<typeof shiftOn>>, hour: number): number {
  const from = hour * 60
  const to = from + 60
  const overlap = (a: number, b: number) => Math.max(0, Math.min(b, to) - Math.max(a, from))
  const lunch = shift.lunchFrom !== null && shift.lunchTo !== null ? overlap(shift.lunchFrom, shift.lunchTo) : 0
  return Math.max(0, overlap(shift.start, shift.end) - lunch) / 60
}

/** 76 직원 1명당 접수. 진료한 날 = 기간 안 저장된 날 가운데 내원 1 이상(날 숫자가 없으면 시간대별 접수에 문 연 날이 있는 요일의 날) */
function perStaffOf(src: BoardSources, heat: VisitHours | null, schedule: WorkSchedule | null): OpsPerStaff | 'no-schedule' | null {
  if (heat === null) return null
  if (schedule === null || schedule.members.length === 0 || schedule.plans.length === 0) return 'no-schedule'
  const window = hourWindow(src.clinic.hours)
  const folded = foldHours(heat, window)
  const { range } = src.period
  const openDays =
    src.days === null
      ? eachDay(range).filter((day) => (heat.rows[weekdayOf(day) - 1]?.openDays ?? 0) > 0)
      : uniqueDays(src.days)
          .filter((row) => row.totals.patients > 0 && compareYmd(row.day, range.from) >= 0 && compareYmd(row.day, range.to) <= 0)
          .map((row) => row.day)
  const away = new Set(schedule.leaves.filter((leave) => leave.kind !== 'half').map((leave) => `${leave.staffId}|${leave.day}`))
  const people = folded.hours.map(() => 0)
  for (const day of openDays) {
    for (const member of schedule.members) {
      if (away.has(`${member.id}|${day}`)) continue
      const shift = shiftOn({ member, plans: schedule.plans, changes: schedule.changes, day })
      if (shift === null) continue
      folded.hours.forEach((hour, i) => {
        people[i] += shareOfHour(shift, hour)
      })
    }
  }
  const values = folded.hours.map((_, i) => {
    const visits = folded.rows.reduce((total, row) => total + (row.cells[i] ?? 0), 0)
    return people[i] > 1e-9 ? floor1(visits / people[i]) : null
  })
  return { hours: folded.hours, values }
}

/**
 * 기간이 정해진 카드(71 · 77)가 쓸 날. 비교할 쪽을 고르면(specs/stats-compare) 12달보다 앞의 며칠도 읽어, 그대로 두면 며칠 합이 한 달로 보인다
 * → 고른 기간이면 최근 12달과, months를 주면 두 쪽이 통째로 읽은 옛 달만 남긴다. 고르지 않았으면 그대로다
 */
function steadyDays({ period }: BoardSources, days: SavedDays, months = false): SavedDays {
  if (period.span === undefined && period.vs === undefined) return days
  const first = addMonthsToDay(period.today, -12)
  const read = [period.range, period.prev]
  const whole = (day: string) => {
    const { from, to } = monthRange(monthOf(day))
    return read.some((span) => span !== null && compareYmd(span.from, from) <= 0 && compareYmd(span.to, to) >= 0)
  }
  return days.filter((row) => compareYmd(row.day, first) >= 0 || (months && whole(row.day)))
}

/** 71이 세는 범위(holidayEffect와 같은 최근 12달: 오늘 12달 전 같은 날 ~ 어제) 안의 병원 휴진일 */
function closedIn(today: string, closedDates: readonly string[]): string[] {
  const from = addMonthsToDay(today, -12)
  const to = addDays(today, -1)
  return closedDates.filter((day) => compareYmd(day, from) >= 0 && compareYmd(day, to) <= 0)
}

/** 77 최근 3해 달별 내원 합 */
function seasonOf(src: BoardSources, days: SavedDays): OpsSeason {
  const year = Number(src.period.today.slice(0, 4))
  const current = monthOf(src.period.today)
  const sums = new Map<string, number>()
  for (const row of uniqueDays(days)) sums.set(row.day.slice(0, 7), (sums.get(row.day.slice(0, 7)) ?? 0) + row.totals.patients)
  const years = [year - 2, year - 1, year]
  const values = years.map((y) =>
    Array.from({ length: 12 }, (_, m) => {
      const month = `${y}-${String(m + 1).padStart(2, '0')}`
      return month >= current ? null : (sums.get(month) ?? null)
    }),
  )
  return { years, values }
}

function seasonByOf(src: BoardSources): Record<string, OpsSeasonMonth> {
  const out: Record<string, OpsSeasonMonth> = {}
  for (const [month, totals] of Object.entries(src.months)) {
    const visits = totals?.ops?.arrivals
    if (visits === undefined || visits === null) continue
    out[month] = {
      all: visits.all.n,
      byDoc: mapOf(visits.byDoc, (x) => x.n),
      byRx: mapOf(visits.byRx, (x) => x.n),
      byDocRx: mapOf(visits.byDocRx, (inner) => mapOf(inner, (x) => x.n)),
    }
  }
  return out
}

/** 의사랑 예약의 12달(다 아는 달만 uis에) */
function uisCalendar(src: BoardSources, known: Record<string, [total: number, missed: number]>): OpsCalendar {
  const current = monthOf(src.period.today)
  const months = twelveMonths(current).map((month): MonthRate => ({ month, total: known[month]?.[0] ?? 0, cancel: 0, moved: 0, noshow: known[month]?.[1] ?? 0 }))
  return { current, months, kinds: [], uis: Object.keys(known) }
}

function calendarOf(src: BoardSources): OpsSlice['calendar'] {
  const books = src.totals?.ops?.uisRsv
  if (books !== undefined) return uisCalendar(src, books.months)
  const shown = src.calendar
  if (shown === null) return null
  if (shown.rows === 'reading' || shown.rows === 'failed') return shown.rows
  if (shown.rows.length === 0) return null
  const current = monthOf(shown.today)
  const { range } = src.period
  const inView = shown.rows.filter((row) => row.day >= range.from && row.day <= range.to)
  return {
    current,
    months: monthTrend(shown.rows, twelveMonths(current)),
    kinds: rateSummary(inView).byKind.map(({ label, total, cancel, moved, noshow }) => ({ label, total, cancel, moved, noshow })),
  }
}

/** 98 작은 선: 이번 달을 넣은 12달 저장본 놓친 매출(만 원 버림) */
function lostMonthsOf(src: BoardSources): OpsSlice['lostMonths'] {
  const months = twelveMonths(monthOf(src.period.today))
  const values = months.map((month) => {
    const lost = src.months[month]?.ops?.appts?.lost
    return lost === undefined || lost === null ? null : Math.floor(lost / MANWON)
  })
  return values.every((value) => value === null) ? null : { labels: months.map(monthName), values }
}

export function collectOps(src: BoardSources): OpsSlice {
  const ops = src.totals?.ops ?? null
  const heat = src.bit?.hours ?? null
  const days = src.days
  const closed = closedIn(src.period.today, src.clinic.closedDates ?? [])
  return {
    board: ops !== null,
    heat,
    week: days === null ? null : weekOf(src, days),
    clinicHours: src.clinic.hours === null ? null : [...src.clinic.hours],
    visits: ops?.arrivals ?? null,
    prevVisits: ops?.prevArrivals ?? null,
    perStaff: perStaffOf(src, heat, src.schedule),
    season: days === null ? null : seasonOf(src, steadyDays(src, days, true)),
    seasonBy: seasonByOf(src),
    holiday: days === null ? null : holidayEffect({ today: src.period.today, days: steadyDays(src, days), closedDates: closed }),
    holidayClosed: days !== null && closed.length > 0,
    calendar: calendarOf(src),
    appts: ops?.appts ?? null,
    prevAppts: ops?.prevAppts ?? null,
    lostMonths: lostMonthsOf(src),
    ...(ops?.uisRsv === undefined ? {} : { nextRsv: ops.uisRsv.next }),
    stay: ops === null ? null : stayOf(ops.stays, ops.prevStays),
    catalog: rxCatalog(src.days ?? [], [], (line) => validateRxPick(line) !== null),
  }
}

/** 102: stays 열쇠가 없으면(옛 저장 줄) undefined, 옛 도우미면 null — 둘 다 모름 */
function stayOf(now: StayTotals | null | undefined, prev: StayTotals | null | undefined): OpsStay {
  if (now === undefined || now === null) return { now: null, prev: null, known: false }
  return { now, prev: prev ?? null, known: true }
}

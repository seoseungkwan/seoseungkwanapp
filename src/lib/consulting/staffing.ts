import type { OpsVisits } from '@/lib/analytics/board/ops'
import type { StayTotals } from '@/lib/analytics/board/stays'
import { eachDay, weekdayOf } from '@/lib/analytics/dates'
import { foldHours, foldWindow, hourName, VISIT_HOURS } from '@/lib/analytics/visitHours'
import { calendarRange } from '@/lib/clinic/format'
import { shiftOn, type DayShift } from '@/lib/staff/schedule'
import type { CalSlotRow } from '@/types/calendar'
import { WEEKDAY_NAMES } from '@/types/clinicProfile'
import type { ClinicFacts, ClinicInput } from '@/types/consulting'
import type { DateRange } from '@/types/dates'
import type { StaffJob } from '@/types/staff'
import type { VisitHours } from '@/types/stats'
import type { Why } from './forecast'
import { oneText } from './metrics'
import { expectedOpen, isOpenRow } from './period'

// 시간대별 인력과 막히는 곳(spec consulting REQ-13221 · REQ-13211, design.md §15).
// 요일 × 시간마다 접수(하루 평균)를 근무표의 인원(점심 뺌)으로 나눠 바쁜 시간과 한가한 시간을 찾고, 같은 인원으로 옮겨 볼 시간을 고른다.
// 근무표는 기본 근무만 안다 — 하루만 바뀐 근무와 직원 휴가는 관리자에게 오지 않는다. 사람 수를 바꾸자는 말은 하지 않는다

/** 저장본 조각. BoardData라면 range = period.range, hours = slices.ops.heat, arrivals = slices.ops.visits */
export type StaffingParts = {
  range: DateRange
  hours: VisitHours | null // 시간대별 접수(비트 저장본 bit.hours)
  arrivals?: OpsVisits | null // hours가 없을 때 쓰는 통계 카드 접수 합계(ops.arrivals)
  jobs?: readonly StaffJob[] // 셀 직군. 비면 모든 직원
}
/** short 모자람 · spare 남음 · empty 근무표로는 아무도 없는데 접수가 있음 · even 나머지 */
export type HourLevel = 'short' | 'spare' | 'empty' | 'even'
/** arrivals = 하루 평균 접수(명), staff = 평균 근무 인원, perStaff = 직원 한 사람마다 환자(인원이 없으면 null) */
export type HourCell = { weekday: number; hour: number; arrivals: number; staff: number; perStaff: number | null; level: HourLevel }
/** 이어진 시간 묶음(한 시간 평균). to = 끝 시각(그 시는 들지 않음) */
export type HourBlock = { weekday: number; from: number; to: number; arrivals: number; staff: number; perStaff: number | null; text: string }
/** after = 한 사람을 옮긴 뒤 직원 한 사람마다 환자 */
export type MoveEnd = { weekday: number; hour: number; perStaff: number; after: number }
export type StaffMove = { from: MoveEnd; to: MoveEnd; sameDay: boolean; text: string }
export type Staffing = {
  hours: number[]
  weekdays: number[] // 문 연 요일(1 = 월 … 7 = 일)
  cells: HourCell[]
  average: number // 직원 한 사람마다 환자, 모든 시간 평균
  short: HourBlock[]
  spare: HourBlock[]
  empty: HourBlock[]
  moves: StaffMove[]
  text: string
  rule: string
  caveats: string[]
}

const SHORT = 1.4
const SPARE = 0.6
const MIN_ARRIVALS = 2 // 한 시간에 두 명이 안 오면 모자란다고 보지 않는다
const MIN_SPARE_STAFF = 2 // 한 사람을 옮겨도 한 사람은 남아야 한다
const NOBODY = 0.25
const MIN_DAYS = 3
const MAX_MOVES = 5
const HOUR = 60

const when = (weekday: number, hour: number) => `${WEEKDAY_NAMES[weekday - 1]}요일 ${hourName(hour)}`
const people = (n: number) => `${oneText(n)}명`
const total = (values: readonly number[]) => values.reduce((s, v) => s + v, 0)

/** 통계 카드 접수 합계(10분 칸)를 시간대별 접수 모양(8~20시)으로 */
export function hoursOfArrivals({ open, all }: OpsVisits): VisitHours {
  const [first, last] = [VISIT_HOURS[0], VISIT_HOURS[VISIT_HOURS.length - 1]]
  const rows = open.map((openDays, i) => ({ weekday: i + 1, openDays, cells: VISIT_HOURS.map(() => 0) }))
  for (const [weekday, slot, n] of all.mn) rows[weekday - 1].cells[Math.min(last, Math.max(first, Math.floor(slot / 6))) - first] += n
  return { hours: [...VISIT_HOURS], rows, unknown: Math.max(0, all.n - total(all.mn.map(([, , n]) => n))), peak: null }
}

/** 시간대별 접수를 진료시간 칸으로 접은 것. 접수가 하나도 없으면 null */
function arrivalsOf(facts: ClinicFacts | null, { hours, arrivals }: Pick<StaffingParts, 'hours' | 'arrivals'>): VisitHours | null {
  const view = hours ?? (arrivals ? hoursOfArrivals(arrivals) : null)
  if (view === null || view.rows.every((r) => total(r.cells) === 0)) return null
  return facts === null ? view : foldHours(view, foldWindow(calendarRange(facts.hours)))
}

/** 기간 안 문 연 날. 날 숫자가 없으면 병원 정보로 본 문 여는 날 */
function openDaysOf(input: ClinicInput, { from, to }: DateRange): string[] {
  const days = input.series.days.filter((r) => r.day >= from && r.day <= to && isOpenRow(r)).map((r) => r.day)
  return days.length > 0 ? days : eachDay({ from, to }).filter((d) => d < input.today && expectedOpen(d, input.facts))
}

/** 한 사람이 그 시에 일한 몫(점심 뺌, 0~1) */
function shareOf(shift: NonNullable<DayShift>, hour: number): number {
  const overlap = (a: number, b: number) => Math.max(0, Math.min(b, (hour + 1) * HOUR) - Math.max(a, hour * HOUR))
  const lunch = shift.lunchFrom !== null && shift.lunchTo !== null ? overlap(shift.lunchFrom, shift.lunchTo) : 0
  return Math.max(0, overlap(shift.start, shift.end) - lunch) / HOUR
}

const ORDER: Record<Exclude<HourLevel, 'even'>, (a: HourBlock, b: HourBlock) => number> = {
  short: (a, b) => (b.perStaff ?? 0) - (a.perStaff ?? 0),
  spare: (a, b) => (a.perStaff ?? 0) - (b.perStaff ?? 0),
  empty: (a, b) => b.arrivals - a.arrivals,
}

function blocksOf(cells: readonly HourCell[], level: keyof typeof ORDER): HourBlock[] {
  const groups: HourCell[][] = []
  for (const cell of cells) {
    if (cell.level !== level) continue
    const last = groups[groups.length - 1]
    const tail = last?.[last.length - 1]
    if (tail && tail.weekday === cell.weekday && tail.hour + 1 === cell.hour) last.push(cell)
    else groups.push([cell])
  }
  const blocks = groups.map((group): HourBlock => {
    const arrivals = total(group.map((c) => c.arrivals)) / group.length
    const staff = total(group.map((c) => c.staff)) / group.length
    const { weekday, hour: from } = group[0]
    const to = group[group.length - 1].hour + 1
    const perStaff = level === 'empty' ? null : arrivals / staff
    const name = `${when(weekday, from)}${group.length > 1 ? `부터 ${hourName(to)}까지` : ''}`
    const text =
      perStaff === null
        ? `${name} — 근무표로는 아무도 없는데 한 시간에 ${people(arrivals)}이 접수해요`
        : `${name} — 직원 한 사람마다 환자 ${people(perStaff)}(한 시간 접수 ${people(arrivals)}, 근무 ${people(staff)})`
    return { weekday, from, to, arrivals, staff, perStaff, text }
  })
  return blocks.sort(ORDER[level])
}

/** 한가한 시간의 한 사람을 바쁜 시간으로. 같은 요일이 먼저고, 옮긴 자리가 새로 모자라지 않을 때만. 한 시간은 한 번씩만 쓴다 */
function movesOf(cells: readonly HourCell[], average: number): StaffMove[] {
  const spare = cells.filter((c) => c.level === 'spare')
  const used = new Set<HourCell>()
  const moves: StaffMove[] = []
  for (const to of cells.filter((c) => c.level === 'short').sort((a, b) => (b.perStaff ?? 0) - (a.perStaff ?? 0))) {
    const left = (c: HourCell) => c.arrivals / (c.staff - 1)
    const from = spare
      .filter((c) => !used.has(c) && left(c) < average * SHORT)
      .sort((a, b) => Number(b.weekday === to.weekday) - Number(a.weekday === to.weekday) || (a.perStaff ?? 0) - (b.perStaff ?? 0))[0]
    if (!from || moves.length === MAX_MOVES) break
    used.add(from)
    const after = to.arrivals / (to.staff + 1)
    moves.push({
      from: { weekday: from.weekday, hour: from.hour, perStaff: from.perStaff ?? 0, after: left(from) },
      to: { weekday: to.weekday, hour: to.hour, perStaff: to.perStaff ?? 0, after },
      sameDay: from.weekday === to.weekday,
      text: `${when(from.weekday, from.hour)} 근무 한 사람을 ${when(to.weekday, to.hour)}로 옮겨 보면, 바쁜 시간에 직원 한 사람마다 ${people(to.perStaff ?? 0)}이던 환자가 ${people(after)}이 돼요`,
    })
  }
  return moves
}

export function staffingOf(input: ClinicInput, parts: StaffingParts): Staffing | Why {
  const { facts } = input
  const view = arrivalsOf(facts, parts)
  if (view === null) return { why: '이 기간 시간대별 접수가 저장본에 없어요' }
  const wanted = (facts?.members ?? []).filter((m) => !parts.jobs?.length || parts.jobs.includes(m.job))
  const planned = new Set(facts?.plans.map((p) => p.staffId))
  const team = wanted.filter((m) => planned.has(m.id))
  if (!facts || team.length === 0) return { why: '근무표가 없어서 시간마다 몇 사람이 일하는지 알 수 없어요. 그 의원 직원 탭에 기본 근무를 넣으면 보여요' }

  const days = openDaysOf(input, parts.range)
  const rows = view.rows.filter((r) => r.openDays > 0)
  const raw = rows.flatMap((row) => {
    const mine = days.filter((d) => weekdayOf(d) === row.weekday)
    const shifts = mine.flatMap((day) => team.flatMap((member) => shiftOn({ member, plans: facts.plans, changes: [], day }) ?? []))
    return view.hours.map((hour, i) => ({
      weekday: row.weekday, hour, openDays: row.openDays, arrivals: row.cells[i] / row.openDays,
      staff: mine.length === 0 ? 0 : total(shifts.map((s) => shareOf(s, hour))) / mine.length,
    }))
  })
  const manned = raw.filter((c) => c.staff >= NOBODY)
  const worked = total(manned.map((c) => c.staff * c.openDays))
  if (worked === 0) return { why: '이 기간 진료시간에 일한 직원이 근무표에 없어요' }
  const average = total(manned.map((c) => c.arrivals * c.openDays)) / worked

  const cells = raw.map(({ openDays, ...c }): HourCell => {
    const perStaff = c.staff >= NOBODY ? c.arrivals / c.staff : null
    const level = (): HourLevel => {
      if (openDays < MIN_DAYS) return 'even'
      if (perStaff === null) return c.arrivals >= 1 ? 'empty' : 'even'
      if (perStaff >= average * SHORT && c.arrivals >= MIN_ARRIVALS) return 'short'
      return perStaff <= average * SPARE && c.staff >= MIN_SPARE_STAFF ? 'spare' : 'even'
    }
    return { ...c, perStaff, level: level() }
  })
  const busiest = topOf(cells, (c) => c.perStaff ?? -1)
  const moves = movesOf(cells, average)

  const caveats = ['접수한 시각으로 세었어요. 치료는 접수 뒤에 이어져서 실제로 손이 바쁜 때는 조금 늦을 수 있어요', '근무표의 기본 근무로 세었어요. 하루만 바뀐 근무와 직원 휴가는 들어 있지 않아요']
  const noPlan = wanted.filter((m) => !planned.has(m.id) && m.hiredOn <= parts.range.to && (m.leftOn === null || m.leftOn >= parts.range.from)).length
  if (noPlan > 0) caveats.push(`근무표가 없는 직원 ${noPlan}명은 빠져 있어요`)
  if (view.unknown > 0) caveats.push(`접수 시각을 모르는 ${oneText(view.unknown)}건은 뺐어요`)
  if (rows.some((r) => r.openDays < MIN_DAYS)) caveats.push(`문 연 날이 ${MIN_DAYS}일보다 적은 요일은 견주지 않았어요. 기간을 길게 잡으면 보여요`)
  if (moves.some((m) => !m.sameDay)) caveats.push('다른 요일로 옮기는 것은 그 직원의 한 주 근무 시간과 사정을 함께 봐야 해요')
  return {
    hours: view.hours,
    weekdays: rows.map((r) => r.weekday),
    cells,
    average,
    short: blocksOf(cells, 'short'),
    spare: blocksOf(cells, 'spare'),
    empty: blocksOf(cells, 'empty'),
    moves,
    text: busiest ? `${when(busiest.weekday, busiest.hour)}가 가장 바빠요. 직원 한 사람마다 환자 ${people(busiest.perStaff ?? 0)}을 맞아요(모든 시간 평균 ${people(average)})` : '',
    rule: `직원 한 사람마다 환자가 평균의 ${SHORT}배 이상이면 모자란 시간, ${SPARE}배 이하이면 남는 시간으로 봐요`,
    caveats,
  }
}

// ── 막히는 곳 ─────────────────────────────────────────────

/** stays = slices.ops.stay.now(옛 저장본 · 옛 도우미면 없음), slots = 예약 한 건마다(못 읽었으면 null) */
export type BottleneckParts = Pick<StaffingParts, 'range' | 'hours' | 'arrivals'> & { stays: StayTotals | null | undefined; slots: readonly CalSlotRow[] | null }
export type SpotId = 'desk' | 'stay' | 'booking'
/** ratio = 그 자리 평균의 몇 배인가 */
export type Spot = { id: SpotId; name: string; when: string; value: string; ratio: number; text: string }
export type Bottleneck = {
  spots: Spot[]
  missing: { id: SpotId; name: string; why: string }[]
  worst: { hour: number; place: '접수' | '예약' | '진료 · 치료'; text: string } | null
  caveats: string[]
}
/** 자리 하나에서 찾은 것. byHour = 시마다 그 자리 평균의 몇 배인가 */
type Found = { spot: Spot; byHour: Map<number, number> }
const SPOT_NAMES: Record<SpotId, string> = { desk: '접수', stay: '머문 시간', booking: '예약' }
const STAY_FIRST = 9 // stays 시간 칸의 첫 시
const MIN_STAYS = 10
const LONG = 1.1
const CROWDED = 1.2

function topOf<T>(rows: readonly T[], value: (row: T) => number): T | null {
  return rows.reduce<T | null>((best, row) => (best === null || value(row) > value(best) ? row : best), null)
}
/** 값이 있는 칸의 평균으로 나눈 비율 */
function ratiosOf(values: readonly (readonly [hour: number, value: number])[]): Map<number, number> {
  const known = values.filter(([, v]) => v > 0)
  const mean = total(known.map(([, v]) => v)) / Math.max(1, known.length)
  return new Map(known.map(([hour, v]) => [hour, v / mean]))
}
type WeekCell = { weekday: number; hour: number; n: number }
/** 요일 × 시 가운데 가장 큰 칸과 그 칸이 평균의 몇 배인지 */
function peakOf(cells: readonly WeekCell[]): (WeekCell & { ratio: number }) | null {
  const top = topOf(cells, (c) => c.n)
  return top && { ...top, ratio: top.n / (total(cells.map((c) => c.n)) / cells.length) }
}

function deskOf(input: ClinicInput, parts: BottleneckParts): Found | Why {
  const why = { why: '이 기간 시간대별 접수가 저장본에 없어요' }
  const view = arrivalsOf(input.facts, parts)
  if (view === null) return why
  const peak = peakOf(view.rows.flatMap((r) => view.hours.map((hour, i) => ({ weekday: r.weekday, hour, n: r.openDays === 0 ? 0 : r.cells[i] / r.openDays }))).filter((c) => c.n > 0))
  if (peak === null) return why
  const at = when(peak.weekday, peak.hour)
  return {
    spot: { id: 'desk', name: SPOT_NAMES.desk, when: at, value: `하루 ${people(peak.n)}`, ratio: peak.ratio, text: `접수는 ${at}에 가장 몰려요(하루 평균 ${people(peak.n)})` },
    byHour: ratiosOf(view.hours.map((hour, i) => [hour, total(view.rows.map((r) => r.cells[i]))])),
  }
}

function stayOf({ stays }: BottleneckParts): Found | Why {
  if (!stays) return { why: '이 저장본에는 환자가 머문 시간이 없어요. 비트 컴퓨터의 도우미가 새 판이면 다음에 저장할 때 들어와요' }
  const usual = stays.types[0]?.med ?? null
  const known = (bars: StayTotals['days'][number] | undefined, first: number) => (bars ?? []).flatMap((bar, i) => (bar.med !== null && bar.n >= MIN_STAYS ? [{ at: first + i, med: bar.med }] : []))
  const hours = known(stays.hours[0], STAY_FIRST)
  const longest = topOf(hours, (h) => h.med)
  if (!longest || !usual) return { why: '머문 시간을 아는 내원이 적어서 시간대로 나눠 보지 않았어요' }
  const day = topOf(known(stays.days[0], 1), (d) => d.med)
  const at = hourName(longest.at)
  const weekday = day ? `. 요일로는 ${WEEKDAY_NAMES[day.at - 1]}요일이 가장 길어요(${oneText(day.med)}분)` : ''
  return {
    spot: { id: 'stay', name: SPOT_NAMES.stay, when: at, value: `${oneText(longest.med)}분`, ratio: longest.med / usual, text: `${at}에 온 환자가 가장 오래 머물러요(보통 ${oneText(longest.med)}분, 전체 ${oneText(usual)}분)${weekday}` },
    byHour: new Map(hours.map((h) => [h.at, h.med / usual])),
  }
}

function bookingOf(input: ClinicInput, { range, slots }: BottleneckParts): Found | Why {
  if (slots === null) return { why: '예약 한 건마다의 자료를 읽지 못했어요' }
  const booked = slots.filter((s) => s.status !== 'cancel' && s.day >= range.from && s.day <= range.to && s.day < input.today)
  const dates = [...new Set([...openDaysOf(input, range), ...booked.map((s) => s.day)])].map(weekdayOf)
  const cells = new Map<string, { weekday: number; hour: number; minutes: number }>()
  for (const s of booked) {
    const weekday = weekdayOf(s.day)
    for (let hour = Math.floor(s.start / HOUR); hour * HOUR < s.start + s.len; hour++) {
      const cell = cells.get(`${weekday}|${hour}`) ?? { weekday, hour, minutes: 0 }
      cell.minutes += Math.min(s.start + s.len, (hour + 1) * HOUR) - Math.max(s.start, hour * HOUR)
      cells.set(`${weekday}|${hour}`, cell)
    }
  }
  const rows = [...cells.values()].map(({ weekday, hour, minutes }) => ({ weekday, hour, n: minutes / HOUR / dates.filter((d) => d === weekday).length }))
  const peak = peakOf(rows)
  if (peak === null) return { why: '예약 탭에 이 기간 예약이 없어요' }
  const at = when(peak.weekday, peak.hour)
  const byHour = new Map<number, number>()
  for (const { hour, minutes } of cells.values()) byHour.set(hour, (byHour.get(hour) ?? 0) + minutes)
  return {
    spot: { id: 'booking', name: SPOT_NAMES.booking, when: at, value: `한 번에 ${oneText(peak.n)}건`, ratio: peak.ratio, text: `예약은 ${at}에 가장 많이 겹쳐요(한 번에 평균 ${oneText(peak.n)}건)` },
    byHour: ratiosOf([...byHour]),
  }
}

const BECAUSE = {
  예약: '같은 시간에 예약이 많이 겹쳐 있어요',
  접수: '같은 시간에 접수가 몰려요',
  '진료 · 치료': '접수나 예약이 몰리는 때는 아니라서, 진료나 치료를 기다리는 시간인지 함께 봐요',
} as const

/** 환자가 가장 오래 머무는 시간이 먼저. 머문 시간을 모르거나 시간마다 비슷하면 접수(없으면 예약)가 가장 몰리는 시간 */
function worstOf(stay: Found | null, desk: Found | null, booking: Found | null): Bottleneck['worst'] {
  const longest = stay && topOf([...stay.byHour], ([, ratio]) => ratio)
  if (stay && longest && longest[1] >= LONG) {
    const [hour] = longest
    const [d, b] = [desk?.byHour.get(hour) ?? 0, booking?.byHour.get(hour) ?? 0]
    const place = Math.max(d, b) < CROWDED ? '진료 · 치료' : b >= d ? '예약' : '접수'
    return { hour, place, text: `${hourName(hour)}에 온 환자가 보통 ${stay.spot.value}으로 가장 오래 머물러요. ${BECAUSE[place]}` }
  }
  const [source, place] = desk ? ([desk, '접수'] as const) : ([booking, '예약'] as const)
  const top = source && topOf([...source.byHour], ([, ratio]) => ratio)
  if (!top) return null
  const note = stay ? '머문 시간은 시간대마다 비슷해요' : '머문 시간을 몰라서 얼마나 기다리셨는지는 알 수 없어요'
  return { hour: top[0], place, text: `${note}. ${place === '접수' ? '접수는' : '예약은'} ${hourName(top[0])}에 가장 몰려요` }
}

/** 접수 · 머문 시간 · 예약을 겹쳐 가장 막히는 시간과 자리를 찾는다 */
export function bottleneckOf(input: ClinicInput, parts: BottleneckParts): Bottleneck | Why {
  const all = { desk: deskOf(input, parts), stay: stayOf(parts), booking: bookingOf(input, parts) }
  const found = (id: SpotId) => {
    const one = all[id]
    return 'why' in one ? null : one
  }
  const ids = ['desk', 'stay', 'booking'] as const
  const spots = ids.flatMap((id) => found(id)?.spot ?? [])
  if (spots.length === 0) return { why: '접수 · 머문 시간 · 예약 숫자가 모두 없어서 막히는 곳을 찾을 수 없어요' }
  return {
    spots,
    missing: ids.flatMap((id) => {
      const one = all[id]
      return 'why' in one ? [{ id, name: SPOT_NAMES[id], why: one.why }] : []
    }),
    worst: worstOf(found('stay'), found('desk'), found('booking')),
    caveats: ['머문 시간은 접수부터 수납까지예요. 먼저 수납하고 치료받는 분은 실제보다 짧게 나와요', '예약은 예약 탭에 적은 것만 세어요'],
  }
}

import type { PatientDay, RxGroupDef } from '@/types/analysis'
import type { ConsumptionRow } from '@/types/consumption'
import type { DateRange } from '@/types/dates'
import type { InjCell, InjWeekMonth, InjWeekSpan } from '@/types/injWeek'
import { addDays, addMonths, compareYmd, monthOf, monthRange, weekdayOf } from './dates'
import { seenDays } from './doctorRx'
import { NO_DOCTOR, type DoctorDay } from './doctorStats'
import type { VisitLine } from './patientMix'

// 주차별 주사치료 현황 [환자 자료 구역] (spec inj-week REQ-8401, design.md §1). Worker 메모리의 진료 줄·접수 줄·접수 날과
// 수납 날 줄로 한 달을 일~토 주차로 잘라 원장님(접수할 때 정한 진료의)마다 신환·재진·주사(환자·날 수)와 진료비(수납 진료의)를 센다.
// 환자·날·원장님은 원장님별 진료(room-rx)의 seenDays 그대로다. 결과에는 원장님 이름·날짜 칸·숫자만 있다(AC-8401.5)

export type InjWeekInput = {
  range: DateRange // 불러온 범위(bit.range)
  month: string // 'YYYY-MM'
  rows: readonly Pick<ConsumptionRow, 'patient' | 'date' | 'rxCode'>[]
  visits: readonly Pick<VisitLine, 'p' | 'd' | 'doc'>[]
  days: readonly Pick<PatientDay, 'patient' | 'date' | 'firstVisit'>[]
  doctors: ReadonlyMap<string, string | null> // 진료의 코드 → 이름(모르면 null)
  doctorDays: readonly DoctorDay[] // 수납한 날 · 수납 진료의 · 총진료비
  group: RxGroupDef // 주사로 볼 묶음
}

// 진료일수는 날 집합으로 세고 나머지는 더한다. once = 1회 신환(treat-week AC-1903.1)
type Tally = { days: Set<string>; fresh: number; freshInj: number; again: number; againInj: number; amount: number; once: number }
// 원장님 하나: 그 달 합 + 주차마다
type DoctorTally = { month: Tally; weeks: Tally[] }

const compareText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)
const dayKey = (p: number, d: string) => `${p}|${d}`
const newTally = (): Tally => ({ days: new Set(), fresh: 0, freshInj: 0, again: 0, againInj: 0, amount: 0, once: 0 })
const cellOf = ({ days, fresh, freshInj, again, againInj, amount, once }: Tally): InjCell => ({
  days: days.size,
  fresh,
  freshInj,
  again,
  againInj,
  amount,
  once,
})

// 원장님 이름(AC-8401.5): 이름표, 없으면 코드, 진료의 없음은 진료의 미지정. 2장(injWeekMore)도 이 규칙으로 줄을 묶는다
export function doctorLabel(doctors: ReadonlyMap<string, string | null>, doc: string | null): string {
  return doc === null ? NO_DOCTOR : doctors.get(doc) || doc
}

// 그 달 안 불러온 첫·끝 날(AC-8401.4). 이 둘 사이 날만 센다
export function loadedInMonth(range: DateRange, month: string): DateRange {
  const { from: first, to: last } = monthRange(month)
  return { from: compareYmd(range.from, first) > 0 ? range.from : first, to: compareYmd(range.to, last) < 0 ? range.to : last }
}

// 그 달 안을 일~토로 자른 칸(1주차 = 1일 ~ 첫 토요일, 마지막 주차 = 마지막 일요일 ~ 말일). weekdayOf: 6 = 토, 7 = 일
function weeksOf(month: string): DateRange[] {
  const { from: first, to: last } = monthRange(month)
  const weeks: DateRange[] = []
  for (let from = first; compareYmd(from, last) <= 0; ) {
    const saturday = addDays(from, (13 - weekdayOf(from)) % 7)
    const to = compareYmd(saturday, last) < 0 ? saturday : last
    weeks.push({ from, to })
    from = addDays(to, 1)
  }
  return weeks
}

export function injWeekMonth(input: InjWeekInput): InjWeekMonth {
  const { range, month } = input
  const { to: last } = monthRange(month)
  const { from, to } = loadedInMonth(range, month)
  const inside = (d: string) => compareYmd(d, from) >= 0 && compareYmd(d, to) <= 0

  const weeks: InjWeekSpan[] = weeksOf(month).map((week) => ({
    ...week,
    loaded: compareYmd(week.from, range.to) <= 0 && compareYmd(week.to, range.from) >= 0,
  }))
  const weekOf = (d: string) => weeks.findIndex((week) => compareYmd(d, week.from) >= 0 && compareYmd(d, week.to) <= 0)

  const tallies = new Map<string | null, DoctorTally>()
  const tallyOf = (doc: string | null) => {
    let tally = tallies.get(doc)
    if (tally === undefined) {
      tally = { month: newTally(), weeks: weeks.map(newTally) }
      tallies.set(doc, tally)
    }
    return tally
  }
  const cellsOf = (doc: string | null, d: string) => {
    const tally = tallyOf(doc)
    return [tally.month, tally.weeks[weekOf(d)]!]
  }

  // 환자·날(AC-8401.2): 그 달 안 불러온 날의 줄만 seenDays에 넣는다(p < 0은 seenDays가 뺀다)
  const seen = seenDays(
    { visits: input.visits.filter(({ d }) => inside(d)), rows: input.rows.filter(({ date }) => inside(date)) },
    [input.group],
  )
  const freshKeys = new Set<string>()
  for (const { patient, date, firstVisit } of input.days) {
    if (firstVisit && inside(date)) freshKeys.add(dayKey(patient, date))
  }
  // 1회 신환(AC-1903.1·AC-1903.2): 환자마다 그 달 안 불러온 날 가운데 그 묶음을 받은 마지막 날.
  // 신환 치료 날 d보다 늦은 날이 없으면 그 칸들(그날 원장님의 그 달·그 주)에 once를 더한다 — 다시 받은 날의 원장님은 보지 않는다
  const lastInj = new Map<number, string>()
  for (const { p, d, groups } of seen.values()) {
    if (groups[0] !== true) continue
    const last = lastInj.get(p)
    if (last === undefined || compareYmd(d, last) > 0) lastInj.set(p, d)
  }
  for (const { p, d, doc, groups } of seen.values()) {
    const isFresh = freshKeys.has(dayKey(p, d))
    const isInj = groups[0] === true
    const isOnce = isFresh && isInj && compareYmd(lastInj.get(p)!, d) <= 0
    for (const cell of cellsOf(doc, d)) {
      cell.days.add(d)
      if (isFresh) {
        cell.fresh++
        if (isInj) cell.freshInj++
        if (isOnce) cell.once++
      } else {
        cell.again++
        if (isInj) cell.againInj++
      }
    }
  }

  // 진료비(AC-8401.3): 수납한 날이 그 칸 안이고 수납 진료의가 그 원장님인 금액의 합. 진료비만 있는 진료의도 줄이 된다
  for (const { d, doc, amount } of input.doctorDays) {
    if (!inside(d)) continue
    for (const cell of cellsOf(doc, d)) cell.amount += amount
  }

  // 그 달 환자·날 수 많은 차례, 같으면 이름 차례(AC-8401.5). 이름 = 이름표, 없으면 코드, 진료의 없음은 진료의 미지정
  const labelOf = (doc: string | null) => doctorLabel(input.doctors, doc)
  const order = [...tallies]
    .map(([doc, tally]) => ({ doc, tally, name: labelOf(doc), count: tally.month.fresh + tally.month.again }))
    .sort((a, b) => b.count - a.count || compareText(a.name, b.name) || compareText(a.doc ?? '', b.doc ?? ''))

  // 병원 합: 진료일수는 어느 원장님이든 환자·날이 있는 날 수, 나머지는 원장님 칸의 합(AC-8401.2)
  const total = newTally()
  for (const { tally } of order) {
    for (const d of tally.month.days) total.days.add(d)
    total.fresh += tally.month.fresh
    total.freshInj += tally.month.freshInj
    total.again += tally.month.again
    total.againInj += tally.month.againInj
    total.amount += tally.month.amount
    total.once += tally.month.once
  }

  return {
    month,
    from,
    to,
    last,
    weeks,
    doctors: order.map(({ name, tally }) => ({
      name,
      weeks: tally.weeks.map((week, i) => (weeks[i]!.loaded ? cellOf(week) : null)),
      total: cellOf(tally.month),
    })),
    total: cellOf(total),
  }
}

// 고를 수 있는 달 = 1일이 불러온 범위 안인 달(오래된 차례, 끝 쪽은 덜 불러와도 됨).
// 기본 달 = 범위 안에 다 든 마지막 달, 없으면 고를 수 있는 마지막 달, 그것도 없으면 null(AC-8401.7)
export function injWeekMonths(range: DateRange): { available: string[]; fallback: string | null } {
  const available: string[] = []
  let full: string | null = null
  for (let month = monthOf(range.from); compareYmd(`${month}-01`, range.to) <= 0; month = addMonths(month, 1)) {
    const { from, to } = monthRange(month)
    if (compareYmd(from, range.from) < 0) continue
    available.push(month)
    if (compareYmd(to, range.to) <= 0) full = month
  }
  return { available, fallback: full ?? available[available.length - 1] ?? null }
}

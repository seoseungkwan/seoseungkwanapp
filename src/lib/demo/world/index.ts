import { addDays, addMonths, addMonthsToDay, diffDays, isYmd, monthOf, weekdayOf } from '@/lib/analytics/dates'
import type { DemoAppt, DemoPatient, DemoVisit, DemoWorld } from '../types'
import { visitOf } from './detail'
import { flowOf, type Booking, type Slot } from './flow'
import { chartOf, DOCTORS, patientOf, staffOf } from './people'

export { codeOn, DEMO_CODES, MANUAL_COVERED_FROM, type DemoCode } from './codes'
export { sumByCode, sumByDoctor, sumVisits, visitsIn, worldMonths, type DemoCodeSum, type DemoSum } from './sums'

// 지어낸 의원 24달(specs/demo design.md 6절). 오늘 날짜만으로 정해진다 — 같은 날이면 늘 같은 의원이다.
// 누가 언제 왔나는 한 번에 흉내 내고(flow.ts), 처방 · 차트 · 금액은 그날을 처음 볼 때 만들어 둔다(detail.ts)

/** 체험판의 '지금' — 오늘은 이 시각까지 온 사람만 있다 */
export const DEMO_NOW = '15:05'
const NOW = 15 * 60 + 5
const AHEAD_DAYS = 56

const clock = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`

export function makeWorld(today: string): DemoWorld {
  const from = `${addMonths(monthOf(today), -24)}-01`
  const flow = flowOf(from, today)
  const start = diffDays(flow.origin, from)
  const now = diffDays(flow.origin, today)
  const dateOf = (day: number) => addDays(flow.origin, day)
  /** 그날 온 사람. 자료 밖은 빈 목록, 오늘은 지금까지 */
  const slotsOn = (day: number): Slot[] => (day < start || day > now ? [] : day === now ? flow.slots[day]!.filter((slot) => slot.time <= NOW) : flow.slots[day]!)

  const patients: DemoPatient[] = []
  const byChart = new Map<string, DemoPatient>()
  const people = new Set<Slot['person']>()
  for (let day = start; day <= now; day++) for (const slot of slotsOn(day)) people.add(slot.person)
  for (const person of [...people].sort((a, b) => a.order - b.order)) {
    const patient = patientOf(person, dateOf(person.first))
    patients.push(patient)
    byChart.set(patient.chart, patient)
  }

  const visits = new Map<string, readonly DemoVisit[]>()
  function visitsOn(date: string): readonly DemoVisit[] {
    const known = visits.get(date)
    if (known) return known
    if (!isYmd(date)) return []
    const day = diffDays(flow.origin, date)
    const list = slotsOn(day).map((slot, i) =>
      visitOf(
        slot,
        {
          key: `${date.replaceAll('-', '')}-${String(i + 1).padStart(3, '0')}`,
          date,
          time: clock(slot.time),
          chart: chartOf(slot.person.order),
          doctor: DOCTORS[slot.doctor]!.id,
          next: slot.next && { date: dateOf(slot.next.day), time: clock(slot.next.time), kind: slot.next.kind },
        },
        now - day,
      ),
    )
    visits.set(date, list)
    return list
  }

  const firstAppt = addMonthsToDay(today, -12)
  const lastAppt = addDays(today, AHEAD_DAYS)
  function stateOf(item: Booking, came: ReadonlySet<Slot['person']>): DemoAppt['state'] {
    if (item.outcome === 'cancelled' && item.cancelDay <= now) return 'cancelled'
    if (item.day < now) return item.outcome
    if (item.day > now) return 'planned'
    if (came.has(item.person)) return 'came'
    return item.outcome === 'noshow' && item.time <= NOW - 30 ? 'noshow' : 'planned'
  }
  const appts = new Map<string, readonly DemoAppt[]>()
  function apptsOn(date: string): readonly DemoAppt[] {
    const known = appts.get(date)
    if (known) return known
    if (!isYmd(date) || date < firstAppt || date > lastAppt) return []
    const day = diffDays(flow.origin, date)
    const came = new Set(slotsOn(day).map((slot) => slot.person))
    // 오늘 지금 뒤에 잡힐 예약은 아직 없다
    const list = flow.books[day]!
      .filter((item) => item.made <= now * 1440 + NOW)
      .sort((a, b) => a.time - b.time || a.id - b.id)
      .map((item) => ({ id: `A${item.id}`, date, time: clock(item.time), minutes: item.minutes, chart: chartOf(item.person.order), kind: item.kind, who: item.who, state: stateOf(item, came) }))
    appts.set(date, list)
    return list
  }

  return {
    today,
    from,
    doctors: DOCTORS,
    staff: staffOf(today),
    patients,
    patient: (chart) => byChart.get(chart) ?? null,
    isOpen: (date) => isYmd(date) && (flow.open[diffDays(flow.origin, date)] ?? (weekdayOf(date) !== 7)),
    visitsOn,
    apptsOn,
  }
}

import { addDays, addMonths, compareYmd, eachDay, monthOf, monthRange } from '@/lib/analytics/dates'
import type { ChartVisit, DayExpect, DoctorExpect, MonthExpect, PatientsRange, PlanPerson, PlanPersonState } from '@/types/patients'
import type { ChartWords } from './injections'
import { planSteps, type OpenPlan, type PlanStep } from './nextOrder'

// 그날 오실 분 세기(specs/plan-count REQ-14906) [환자 자료 구역]. F/U 명단과 같은 잇기(nextOrder.ts planSteps)로 남은 예정을 보고,
// expectMonth는 날마다의 수만, expectPeople(specs/fu-missed)은 그 수에 든 분의 줄을 돌려준다.
//  - 오늘까지의 날 X: X 앞에 오신 마지막 날까지의 차트로 본다(그날 실제로 오셨는지와 상관없다). 온 날 < X ≤ 그다음 온 날
//  - 오늘 뒤의 날: 오늘까지의 차트로 본다(F/U 명단과 같다)
//  - 한 분은 하루에 한 번(주사 → 진료 → 치료), 그 예정이 X나 오늘 가운데 이른 날보다 EXPECT_DAYS일 넘게 앞에 적은 것이면 세지 않는다

export const EXPECT_DAYS = 91

// 그 달을 세는 데 볼 내원의 기간: 오늘까지의 날 몫, 오늘 뒤의 날 몫. 그 달에 없는 몫은 null
function windowsOf(month: string, today: string): { past: PatientsRange | null; ahead: PatientsRange | null } {
  const { from, to } = monthRange(month)
  return {
    past: from <= today ? { from: addDays(from, -EXPECT_DAYS), to: to < today ? to : today } : null,
    ahead: to > today ? { from: addDays(today, -EXPECT_DAYS), to: today } : null,
  }
}

/** 그 달을 세려면 다 읽어야 하는 기간 */
export function expectWindows(month: string, today: string): PatientsRange[] {
  const { past, ahead } = windowsOf(month, today)
  return [past, ahead].filter((range): range is PatientsRange => range !== null)
}

const KIND_ORDER: readonly OpenPlan['kind'][] = ['therapy', 'visit', 'inject']

// 한 분의 하루 하나. kind가 치료인 것도 든다. until은 다음 온 날(본 기간 안에 없으면 null)
type Planned = { chart: string; day: string; plan: OpenPlan; last: string; until: string | null }

// 그 달의 예정을 한 분 · 하루 하나로 줄인다. 수(expectMonth)와 이름(expectPeople)이 같이 써서 늘 같다.
// seen은 오늘까지의 날에서 다음 온 날을 어디까지 볼지(그 달 말일부터). 늘려도 세어지는 예정은 같고 until만 채워진다
function plannedIn(visits: readonly ChartVisit[], month: string, today: string, words: ChartWords, seen?: string): Planned[] {
  const range = monthRange(month)
  const stepsIn = ({ from, to }: PatientsRange) => planSteps(visits.filter(({ date }) => date >= from && date <= to), words)
  const { past, ahead } = windowsOf(month, today)
  const planned: Planned[] = []
  // 온 날 하나에서 남은 예정을 날마다 하나로 줄인다(같은 날이면 주사 → 진료 → 치료, 같은 종류면 나중에 적은 것). 같은 분의 다른 온 날과는 날이 겹치지 않는다
  const take = ({ date, until, plans }: PlanStep, isCounted: (day: string) => boolean, asOf: (day: string) => string) => {
    const days = new Map<string, OpenPlan>()
    for (const plan of plans) {
      const { day, written, kind } = plan
      if (day < range.from || day > range.to || !isCounted(day) || written < addDays(asOf(day), -EXPECT_DAYS)) continue
      const same = days.get(day)
      if (!same || KIND_ORDER.indexOf(kind) >= KIND_ORDER.indexOf(same.kind)) days.set(day, plan)
    }
    for (const [day, plan] of days) planned.push({ chart: plan.order.visit.chart, day, plan, last: date, until })
  }
  if (past) {
    const to = seen !== undefined && seen > past.to ? seen : past.to
    for (const step of stepsIn({ from: past.from, to })) take(step, (day) => day <= today && day > step.date && (step.until === null || day <= step.until), (day) => day)
  }
  if (ahead) {
    for (const step of stepsIn(ahead)) if (step.until === null) take(step, (day) => day > today, () => today)
  }
  return planned
}

const LATER_MONTHS = 3

/** 그 달 예정에 늦게 왔는지 볼 끝 날: 그 달 뒤 석 달의 말일과 오늘 가운데 이른 날(spec fu-late, 이름 명단과 같다) */
export function laterSeen(month: string, today: string): string {
  const limit = monthRange(addMonths(month, LATER_MONTHS)).to
  return limit < today ? limit : today
}

/**
 * 한 달의 날마다 수(모두 0인 날은 뺀다). visits는 prepareSchedule 차례이고 기간 밖의 내원이 섞여 있어도 된다(더 읽었다고 수가 달라지지 않게 걸러 쓴다).
 * dues는 정기 주사 명단의 줄(차트번호 · 다시 맞을 날)이고 오늘부터의 날만 센다.
 * 원장님을 아는 기록이면 예정을 적은 원장님마다의 수(by)도 같이 센다(spec fu-doctor). 정기 주사는 나누지 않는다
 * seen(laterSeen)을 주면 visits에 그 날까지의 내원이 다 있다고 보고 모든 날 · by 줄에 늦게 오신 분(late)을 싣는다(spec fu-late). 주지 않으면 late가 없다
 */
export function expectMonth(input: {
  visits: readonly ChartVisit[]
  dues: readonly { chart: string; due: string }[]
  month: string
  today: string
  words: ChartWords
  seen?: string
}): MonthExpect {
  const { visits, dues, month, today, words, seen } = input
  const knows = visits.some(({ doctor }) => doctor !== undefined)
  const late = seen === undefined ? {} : { late: 0 }
  const days = new Map<string, DayExpect>(
    eachDay(monthRange(month)).map((day) => [day, { day, visit: 0, inject: 0, therapy: 0, due: 0, came: 0, missed: 0, ...late, ...(knows ? { by: {} } : {}) }]),
  )
  for (const { day, plan, until } of plannedIn(visits, month, today, words, seen)) {
    const count = days.get(day)!
    const counts: DoctorExpect[] = [count]
    if (count.by) counts.push((count.by[plan.order.visit.doctor ?? ''] ??= { visit: 0, inject: 0, therapy: 0, came: 0, missed: 0, ...late }))
    for (const one of counts) {
      one[plan.kind]++
      if (plan.kind === 'therapy') continue
      if (until === day) one.came++
      else if (day < today) {
        one.missed++
        if (one.late !== undefined && until !== null) one.late++
      }
    }
  }

  const charts = new Map<string, Set<string>>()
  for (const { chart, due } of dues) {
    if (due < today || monthOf(due) !== month) continue
    const seen = charts.get(due)
    if (seen) seen.add(chart)
    else charts.set(due, new Set([chart]))
  }
  for (const [day, people] of charts) days.get(day)!.due = people.size

  return { month, days: [...days.values()].filter((one) => one.visit + one.inject + one.therapy + one.due > 0).sort((a, b) => compareYmd(a.day, b.day)) }
}

/** 명단 한 줄. 전화 · 열쇠 · 연락함은 Worker가 붙인다 */
export type PlannedPerson = Omit<PlanPerson, 'key' | 'phone' | 'contacted'> & { visitNo: string }

/** 그 기간의 명단을 만들려면 다 읽어야 하는 달: 기간의 달과, 늦게 오셨는지 볼 그 뒤 석 달(오늘이 든 달까지) */
export function peopleMonths(from: string, to: string, today: string): string[] {
  const last = monthOf(to)
  const later = addMonths(last, LATER_MONTHS)
  const seen = later < monthOf(today) ? later : monthOf(today)
  const end = last > seen ? last : seen
  const months: string[] = []
  for (let month = monthOf(from); month <= end; month = addMonths(month, 1)) months.push(month)
  return months
}

const STATE_ORDER: readonly PlanPersonState[] = ['missed', 'late', 'today', 'ahead', 'came']

/** 그 기간에 진료 · 주사로 오실 분의 줄. 날 → 안 오신 분 먼저 → 이름 차례 */
export function expectPeople(input: { visits: readonly ChartVisit[]; from: string; to: string; today: string; words: ChartWords }): PlannedPerson[] {
  const { visits, from, to, today, words } = input
  const people: PlannedPerson[] = []
  for (let month = monthOf(from); month <= monthOf(to); month = addMonths(month, 1)) {
    for (const { chart, day, plan, last, until } of plannedIn(visits, month, today, words, laterSeen(month, today))) {
      const { kind, order } = plan
      if (kind === 'therapy' || day < from || day > to) continue
      const state = day > today ? 'ahead' : until === day ? 'came' : day === today ? 'today' : until === null ? 'missed' : 'late'
      const { name, visitNo, doctor } = order.visit
      people.push({ chart, name, visitNo, day, kind, state, cameOn: until, lastVisit: last, evidence: order.next.evidence, ...(doctor === undefined ? {} : { doctor }) })
    }
  }
  return people.sort(
    (a, b) => compareYmd(a.day, b.day) || STATE_ORDER.indexOf(a.state) - STATE_ORDER.indexOf(b.state) || a.name.localeCompare(b.name, 'ko') || (a.chart < b.chart ? -1 : 1),
  )
}

/** 예정 날이 이 날보다 앞이면 [연락함]을 남기지 않는다: F/U 명단이 읽는 92일과 같다(AC-15503.2) */
export const planMarkFrom = (today: string): string => addDays(today, -92)

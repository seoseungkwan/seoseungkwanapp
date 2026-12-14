import { addDays, compareYmd, eachDay, monthOf, monthRange } from '@/lib/analytics/dates'
import type { ChartVisit, DayExpect, MonthExpect, PatientsRange } from '@/types/patients'
import type { ChartWords } from './injections'
import { planSteps, type OpenPlan } from './nextOrder'

// 그날 오실 분 세기(specs/plan-count REQ-14906) [환자 자료 구역]. F/U 명단과 같은 잇기(nextOrder.ts planSteps)로 남은 예정을 보고,
// 날마다의 수만 돌려준다. 이름 · 차트번호는 여기서 끝난다.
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

/**
 * 한 달의 날마다 수(모두 0인 날은 뺀다). visits는 prepareSchedule 차례이고 기간 밖의 내원이 섞여 있어도 된다(더 읽었다고 수가 달라지지 않게 걸러 쓴다).
 * dues는 정기 주사 명단의 줄(차트번호 · 다시 맞을 날)이고 오늘부터의 날만 센다
 */
export function expectMonth(input: {
  visits: readonly ChartVisit[]
  dues: readonly { chart: string; due: string }[]
  month: string
  today: string
  words: ChartWords
}): MonthExpect {
  const { visits, dues, month, today, words } = input
  const days = new Map<string, DayExpect>(eachDay(monthRange(month)).map((day) => [day, { day, visit: 0, inject: 0, therapy: 0, due: 0 }]))
  const stepsIn = ({ from, to }: PatientsRange) => planSteps(visits.filter(({ date }) => date >= from && date <= to), words)
  const { past, ahead } = windowsOf(month, today)

  // 온 날 하나에서 남은 예정을 날마다 하나로 줄여 센다. 같은 분의 다른 온 날과는 날이 겹치지 않는다
  const count = (plans: readonly OpenPlan[], isCounted: (day: string) => boolean, asOf: (day: string) => string) => {
    const kinds = new Map<string, OpenPlan['kind']>()
    for (const { day, written, kind } of plans) {
      if (!days.has(day) || !isCounted(day) || written < addDays(asOf(day), -EXPECT_DAYS)) continue
      const same = kinds.get(day)
      if (!same || KIND_ORDER.indexOf(kind) > KIND_ORDER.indexOf(same)) kinds.set(day, kind)
    }
    for (const [day, kind] of kinds) days.get(day)![kind]++
  }
  if (past) {
    for (const { date, until, plans } of stepsIn(past)) count(plans, (day) => day <= today && day > date && (until === null || day <= until), (day) => day)
  }
  if (ahead) {
    for (const { until, plans } of stepsIn(ahead)) if (until === null) count(plans, (day) => day > today, () => today)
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

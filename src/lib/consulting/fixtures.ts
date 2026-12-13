import { eachDay, monthOf, monthRange } from '@/lib/analytics/dates'
import type { ClinicFacts, ClinicInput, ClinicSeries, CostRow, DayRow, MonthBoard, MonthDoctor, SunapRow } from '@/types/consulting'
import { expectedOpen } from './period'

// 시험용 가짜 숫자(앱 코드에서 부르지 않는다). 실제 의원 숫자가 아니다

const HOUR = { open: 540, close: 1080, lunchFrom: 780, lunchTo: 840 }

export function makeFacts(patch: Partial<ClinicFacts> = {}): ClinicFacts {
  return {
    id: 'c1',
    joinedOn: '2024-03-01',
    emr: 'bit',
    hours: [HOUR, HOUR, HOUR, HOUR, HOUR, { open: 540, close: 780, lunchFrom: null, lunchTo: null }, null],
    hoursSaved: true,
    closedDates: [],
    doctors: [],
    members: [],
    pay: [],
    plans: [],
    groups: [],
    blockKey: null,
    ptKey: null,
    goals: [],
    ads: [],
    offs: [],
    saves: {},
    ...patch,
  }
}

type DayPatch = Partial<Omit<DayRow, 'day' | 'sunap'>> & { sunap?: SunapRow | null }
const EMPTY: Omit<DayRow, 'day'> = {
  visits: null, fresh: null, first90: null, back: null, revenue: null, rough: false, insured: null, nonPay: null, other: null,
  cohort: null, back7: null, back14: null, back30: null, partial: false, sunap: null,
}

/** 문 여는 날(월~토, 공휴일 뺌)마다 day()가 준 값으로 줄을 만든다. null이면 그 날 줄이 없다 */
export function makeSeries({ from, to, day, id = 'c1' }: { from: string; to: string; day: (d: string) => DayPatch | null; id?: string }): ClinicSeries {
  const facts = makeFacts()
  const days = eachDay({ from, to }).flatMap((d): DayRow[] => {
    if (!expectedOpen(d, facts)) return []
    const patch = day(d)
    if (patch === null) return []
    const row: DayRow = { ...EMPTY, ...patch, sunap: patch.sunap ?? null, day: d }
    if (row.back === null && row.visits !== null && row.fresh !== null) row.back = row.visits - row.fresh
    return [row]
  })
  return { id, from, to, days, appts: [], covers: [], lastDay: days.at(-1)?.day ?? null }
}

export function makeMonth(month: string, doctors: (Partial<MonthDoctor> & { name: string })[] = [], patch: Partial<MonthBoard> = {}): MonthBoard {
  return {
    month,
    asOf: monthRange(month).to,
    full: true,
    fresh: null,
    keep: null,
    lines: {},
    mix: {},
    flow: null,
    doctors: doctors.map((d) => ({ key: null, patients: 0, fresh: 0, visits: 0, days: 20, amount: null, nonPay: null, revisit: null, ...d })),
    ...patch,
  }
}

export function makeCost(month: string, patch: Partial<CostRow> = {}): CostRow {
  return { id: 'c1', month, note: null, rent: null, mgmt: null, interest: null, lease: null, material: null, outsourcing: null, other: null, doctorPay: null, staffPay: null, ...patch }
}

export function makeInput(patch: Partial<ClinicInput> & { series: ClinicSeries }): ClinicInput {
  const late = `${monthOf(patch.series.to)}-28`
  return {
    clinic: { id: patch.series.id, name: '가나정형외과', own: false, region: '부산' },
    facts: makeFacts(),
    months: [],
    info: null,
    costs: [],
    today: late > patch.series.to ? late : patch.series.to,
    ...patch,
  }
}

type Task = import('@/types/consulting').ConsultTask
/** 과제 한 줄(아직 안 끝난 보통 과제가 기본) */
export function makeTask(patch: Partial<Task> = {}): Task {
  return {
    id: 't1', clinicId: 'c1', visitId: null, kind: 'task', category: 'other', title: '할 일', detail: null, owner: null, priority: 'mid', due: null,
    status: 'open', doneOn: null, metric: null, target: null, startedOn: null, verdict: null, verdictNote: null, shared: false,
    createdAt: '2026-11-01T00:00:00Z', updatedAt: '2026-11-01T00:00:00Z', ...patch,
  }
}

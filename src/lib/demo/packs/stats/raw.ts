import { addDays, addMonths, eachDay, monthOf, monthRange } from '@/lib/analytics/dates'
import type { DateRange } from '@/types/dates'
import type { DemoOrderKind, DemoVisit, DemoWorld } from '../../types'
import { DEMO_CODES, DEMO_NOW, sumVisits, visitsIn } from '../../world'
import { mix, seedOf } from '../../world/rng'

// 세계의 접수 → 도우미 `stats.rows` 답의 JSON 글(판 8, lib/bridge 검사와 workers/stats/helperData.ts가 읽는 모양 그대로).
// 통계 표도 [자료 불러오기]도 이 글 하나에서 나온다 → 다시 불러와도 숫자가 같다(AC-14005.1 · AC-14006.3).
// 24달이면 27MB라 날마다 조각 글을 만들어 기억해 두고 이어 붙인다

const PARTS = ['patientDays', 'rows', 'visits', 'doctorDays', 'pays', 'doses', 'dx', 'nonPays', 'stays'] as const
type Part = (typeof PARTS)[number]
type Day = Record<Part, string> & { charts: readonly string[]; codes: readonly string[]; count: number; fresh: number }

const plain = (date: string) => date.replaceAll('-', '')
const clock = (time: string) => time.replace(':', '')
const minutesOf = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3))

/** 그날 한 일로 어림한 머문 시간(분). 나간 시각을 못 찾은 접수와 아직 안에 있는 사람은 null */
const STAY: Partial<Record<DemoOrderKind, number>> = { exam: 9, block: 14, injection: 8, physio: 32, manual: 34, eswt: 12 }
function stayOf(w: DemoWorld, visit: DemoVisit): number | null {
  const dice = mix(seedOf(visit.key), 41) >>> 0
  if (dice % 29 === 0) return null
  const kinds = new Set(visit.orders.map((order) => order.kind))
  const minutes = 14 + (dice % 17) + [...kinds].reduce((sum, kind) => sum + (STAY[kind] ?? 0), 0)
  return visit.date === w.today && minutesOf(visit.time) + minutes > minutesOf(DEMO_NOW) ? null : minutes
}

function makeDay(w: DemoWorld, date: string, visits: readonly DemoVisit[]): Day {
  const day = plain(date)
  const lists: Record<Part, unknown[]> = { patientDays: [], rows: [], visits: [], doctorDays: [], pays: [], doses: [], dx: [], nonPays: [], stays: [] }
  const codes = new Set<string>()
  const byDoctor = new Map<string, number>()
  for (const visit of visits) {
    const { chart } = visit
    const patient = w.patient(chart)!
    const first = plain(patient.firstDate)
    const doses = new Map<string, number>()
    for (const { code, qty, days } of visit.orders) doses.set(code, (doses.get(code) ?? 0) + qty * days)
    for (const [code, dose] of doses) {
      codes.add(code)
      lists.rows.push([chart, day, code, first])
      lists.doses.push([chart, day, code, dose])
    }
    lists.patientDays.push([chart, day, 1, first, visit.kind === 'first90' ? 1 : 0, visit.kind === 'new' ? 1 : 0])
    lists.visits.push([chart, day, clock(visit.time), patient.insurance, visit.doctor])
    byDoctor.set(visit.doctor, (byDoctor.get(visit.doctor) ?? 0) + visit.total)
    lists.pays.push([chart, day, visit.total])
    lists.nonPays.push([chart, day, visit.orders.reduce((sum, order) => sum + (order.covered ? 0 : order.amount), 0)])
    lists.dx.push(...[...new Map(visit.dx.map((dx) => [dx.code, dx])).values()].map((dx) => [chart, day, dx.code, dx.main ? 1 : 0]))
    lists.stays.push([chart, day, clock(visit.time), stayOf(w, visit)])
  }
  for (const [doctor, amount] of byDoctor) lists.doctorDays.push([day, doctor, amount])
  return {
    ...(Object.fromEntries(PARTS.map((part) => [part, JSON.stringify(lists[part]).slice(1, -1)])) as Record<Part, string>),
    charts: visits.map((visit) => visit.chart),
    codes: [...codes],
    count: visits.length,
    fresh: visits.filter((visit) => visit.kind === 'new').length,
  }
}

const known = new WeakMap<DemoWorld, Map<string, Day>>()

/** 그날 조각. only를 주면 그 환자들의 접수만(기억하지 않는다). 쉬는 날은 null */
function dayOf(w: DemoWorld, date: string, only: ReadonlySet<string> | null): Day | null {
  const days = known.get(w) ?? new Map<string, Day>()
  known.set(w, days)
  const saved = only === null ? days.get(date) : undefined
  if (saved) return saved
  const visits = only === null ? w.visitsOn(date) : w.visitsOn(date).filter((visit) => only.has(visit.chart))
  if (visits.length === 0) return null
  const made = makeDay(w, date, visits)
  if (only === null) days.set(date, made)
  return made
}

const NAMES = new Map(DEMO_CODES.map((code) => [code.code, code.name]))
const LA = ['LA354', 'LA358', 'LA247', 'LA274']

/** 보고 문장 숫자 한 벌(하루 또는 한 달) */
function reportOf(w: DemoWorld, period: string, { from, to }: DateRange) {
  const visits = visitsIn(w, from, to)
  const sum = sumVisits(visits)
  const count = (code: string) => visits.filter((visit) => visit.orders.some((order) => order.code === code)).length
  return {
    ok: true,
    period,
    totalVisits: sum.visits,
    newPatients: sum.new,
    returnPatients: sum.visits - sum.new,
    totalAmount: sum.total,
    insurerAmount: sum.claim,
    noncoveredAmount: sum.noncovered,
    cashAmount: sum.cash,
    cardAmount: sum.card,
    transferAmount: sum.transfer,
    treatments: { manual: count('도수'), eswt: count('ESWT'), carm: count('carm1'), sono: count('sono1'), cryo: 0 },
    laCodes: LA.map((code) => ({ code, count: count(code) })),
    financeUnconfirmed: false,
    notes: [],
  }
}

/**
 * from ~ to의 답 글. core를 주면 core 밖의 날은 core에 온 환자의 접수만 넣는다 → core 안의 날 · 달 숫자는 그대로인데 글이 훨씬 짧다(days.ts 조각)
 */
export function statsRows(w: DemoWorld, { from, to }: DateRange, core: DateRange | null = null): string {
  const only = core === null ? null : new Set(visitsIn(w, core.from, core.to).map((visit) => visit.chart))
  const inCore = (date: string) => core === null || (date >= core.from && date <= core.to)
  const within = from > w.today || to < w.from ? [] : eachDay({ from: from < w.from ? w.from : from, to: to > w.today ? w.today : to })
  const days = within.flatMap((date) => {
    const day = dayOf(w, date, inCore(date) ? null : only)
    return day === null ? [] : [[plain(date), day] as const]
  })
  const charts = [...new Set(days.flatMap(([, day]) => day.charts))]
  const codes = [...new Set(days.flatMap(([, day]) => day.codes))]
  const total = (key: 'count' | 'fresh') => days.reduce((sum, [, day]) => sum + day[key], 0)
  const month = monthOf(to)
  const before = addMonths(month, -1)
  const report = {
    daily: [to, addDays(to, -1)].map((day) => reportOf(w, day, { from: day, to: day })),
    monthly: [reportOf(w, month, { from: `${month}-01`, to }), reportOf(w, before, monthRange(before))],
  }
  const join = (part: Part) => `[${days.map(([, day]) => day[part]).filter(Boolean).join(',')}]`
  const cells: [string, string][] = [
    ['v', '8'],
    ['from', JSON.stringify(from)],
    ['to', JSON.stringify(to)],
    ['summary', JSON.stringify({ visits: total('count'), patients: charts.length, newPatients: total('fresh'), noChart: 0, duplicate: 0, noFirst: 0 })],
    ['days', JSON.stringify(days.map(([date, day]) => [date, day.count, day.count, day.fresh]))],
    ['patientDays', join('patientDays')],
    ['codes', JSON.stringify(codes.map((code) => [code, NAMES.get(code) ?? code]))],
    ['rows', join('rows')],
    ['report', JSON.stringify(report)],
    ['visits', join('visits')],
    ['people', JSON.stringify(charts.map((chart) => [chart, plain(w.patient(chart)!.birth), `${w.patient(chart)!.city} ${w.patient(chart)!.town}`]))],
    ['doctors', JSON.stringify(w.doctors.map(({ id, name }) => [id, name]))],
    ['doctorDays', join('doctorDays')],
    ['pays', join('pays')],
    ['doses', join('doses')],
    ['sexes', JSON.stringify(charts.map((chart) => [chart, w.patient(chart)!.sex]))],
    ['dx', join('dx')],
    ['nonPays', join('nonPays')],
    ['stays', join('stays')],
  ]
  return `{${cells.map(([key, json]) => `"${key}":${json}`).join(',')}}`
}

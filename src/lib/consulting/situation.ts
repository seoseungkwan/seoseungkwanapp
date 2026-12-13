import { addDays, diffDays } from '@/lib/analytics/dates'
import type { Clinic, ClinicInput, ConsultTask, Health, HealthStatus, MetricId, Signal, SignalKind, TaskCategory, TaskDraft, Value, Visit } from '@/types/consulting'
import type { DateRange } from '@/types/dates'
import { changeOf, metricOf, type Change } from './metrics'
import { sumOf, type Sum } from './period'

// 종합상황실 셈(spec consulting REQ-13210): 맨 위 숫자 · 의원 표 · 오늘 할 일 · 신호에서 과제 첫 값. 최근 4주 = 어제까지 28일, 견줄 때 = 그 앞 28일

export type SituationInput = {
  today: string
  clinics: readonly Clinic[]
  inputs: Readonly<Record<string, ClinicInput>>
  health: Readonly<Record<string, Health>>
  tasks: readonly ConsultTask[]
  visits: readonly Visit[]
}

const WEEKS4 = 28
const AWAY_DAYS = 60
const SOON_DAYS = 7
const MISSING_OK = 3 // 두 기간 가운데 하나라도 이보다 많이 비면 합에서 뺀다(빈 날 때문에 줄어든 것처럼 보이지 않게)

export const isOpenTask = (t: Pick<ConsultTask, 'status'>) => t.status !== 'done' && t.status !== 'dropped'
export const isLateTask = (t: Pick<ConsultTask, 'status' | 'due'>, today: string) => isOpenTask(t) && t.due !== null && t.due < today

/** 최근 4주와 그 앞 4주 */
export const fourWeeks = (today: string): { now: DateRange; prev: DateRange } => ({
  now: { from: addDays(today, -WEEKS4), to: addDays(today, -1) },
  prev: { from: addDays(today, -2 * WEEKS4), to: addDays(today, -WEEKS4 - 1) },
})

type Pair = { now: Sum; prev: Sum }
const pairSums = (input: ClinicInput, today: string): Pair => {
  const { now, prev } = fourWeeks(today)
  return { now: sumOf(input.series, now, input.facts, today), prev: sumOf(input.series, prev, input.facts, today) }
}
const isWhole = ({ now, prev }: Pair) => [now, prev].every((s) => s.openDays > 0 && s.missing <= MISSING_OK)

// ── 맨 위 숫자 ────────────────────────────────────────────

export type Total = { now: number; prev: number; change: Change | null }
export type Summary = {
  total: number
  byStatus: Record<HealthStatus, number>
  revenue: Total | null
  fresh: Total | null
  back: Total | null
  /** 합에 넣은 의원 수(두 기간 숫자가 다 있는 곳) */
  counted: number
  openTasks: number
  lateTasks: number
}

export function summaryOf({ today, clinics, inputs, health, tasks }: SituationInput): Summary {
  const byStatus: Record<HealthStatus, number> = { danger: 0, watch: 0, ok: 0, none: 0 }
  for (const c of clinics) byStatus[health[c.id]?.status ?? 'none']++
  const pairs = clinics.flatMap((c) => (inputs[c.id] ? [pairSums(inputs[c.id]!, today)] : [])).filter(isWhole)
  const total = (key: 'revenue' | 'fresh' | 'back'): Total | null => {
    const known = pairs.filter((p) => p.now[key] !== null && p.prev[key] !== null)
    if (known.length === 0) return null
    const now = known.reduce((s, p) => s + p.now[key]!, 0)
    const prev = known.reduce((s, p) => s + p.prev[key]!, 0)
    return { now, prev, change: changeOf(key, now, prev) }
  }
  return {
    total: clinics.length, byStatus, revenue: total('revenue'), fresh: total('fresh'), back: total('back'), counted: pairs.length,
    openTasks: tasks.filter(isOpenTask).length, lateTasks: tasks.filter((t) => isLateTask(t, today)).length,
  }
}

// ── 의원 표 ──────────────────────────────────────────────

export type Cell = { value: number | null; change: Change | null; why: string | null }
export type ClinicRow = {
  clinic: Clinic
  status: HealthStatus
  score: number
  revenue: Cell
  visits: Cell
  fresh: Cell
  back: Cell
  revisit30: Cell
  laborRatio: Cell
  top: Signal | null
  lastVisit: string | null
  openTasks: number
}
const NO_CELL: Cell = { value: null, change: null, why: '숫자를 아직 읽지 못했어요' }

/** 실제로 다녀오거나 통화한 마지막 날 */
export const lastVisitOf = (visits: readonly Visit[], clinicId: string, today: string): string | null =>
  visits.filter((v) => v.clinicId === clinicId && v.status === 'done' && v.day <= today).reduce<string | null>((last, v) => (last === null || v.day > last ? v.day : last), null)

export function clinicRows({ today, clinics, inputs, health, tasks, visits }: SituationInput): ClinicRow[] {
  const weeks = fourWeeks(today)
  return clinics.map((clinic) => {
    const input = inputs[clinic.id]
    const pair = input ? pairSums(input, today) : null
    const whole = pair !== null && isWhole(pair)
    const cell = (id: MetricId): Cell => {
      if (!input || pair === null) return NO_CELL
      const now: Value = metricOf(id, input, weeks.now, pair.now)
      if (now.value === null) return { value: null, change: null, why: now.why }
      // 빈 날이 많으면 합은 보이되 증감은 말하지 않는다
      const prev = whole ? metricOf(id, input, weeks.prev, pair.prev).value : null
      return { value: now.value, change: changeOf(id, now.value, prev), why: null }
    }
    return {
      clinic, status: health[clinic.id]?.status ?? 'none', score: health[clinic.id]?.score ?? 0,
      revenue: cell('revenue'), visits: cell('visits'), fresh: cell('fresh'), back: cell('back'),
      // 30일 재방문은 30일이 지난 신환만 세므로 그 앞 4주를 본다
      revisit30: input ? revisitCell(input, today) : NO_CELL,
      laborRatio: input ? laborCell(input, today) : NO_CELL,
      top: health[clinic.id]?.signals[0] ?? null, lastVisit: lastVisitOf(visits, clinic.id, today),
      openTasks: tasks.filter((t) => t.clinicId === clinic.id && isOpenTask(t)).length,
    }
  })
}

/** 30일이 다 지난 신환 4주치(59~32일 전)와 그 앞 4주치 */
function revisitCell(input: ClinicInput, today: string): Cell {
  const range = (back: number): DateRange => ({ from: addDays(today, -back - WEEKS4 + 1), to: addDays(today, -back) })
  const now = metricOf('revisit30', input, range(31))
  if (now.value === null) return { value: null, change: null, why: now.why }
  return { value: now.value, change: changeOf('revisit30', now.value, metricOf('revisit30', input, range(31 + WEEKS4)).value), why: null }
}
/** 인건비율은 달 자료라 마지막으로 다 찬 달 */
function laborCell(input: ClinicInput, today: string): Cell {
  const first = `${today.slice(0, 7)}-01`
  const month = (end: string): DateRange => ({ from: `${end.slice(0, 7)}-01`, to: end })
  const last = month(addDays(first, -1))
  const now = metricOf('laborRatio', input, last)
  if (now.value === null) return { value: null, change: null, why: now.why }
  return { value: now.value, change: changeOf('laborRatio', now.value, metricOf('laborRatio', input, month(addDays(last.from, -1))).value), why: null }
}

export type SortKey = 'status' | 'name' | 'revenue' | 'visits' | 'fresh' | 'back' | 'revisit30' | 'laborRatio' | 'lastVisit' | 'openTasks'
const STATUS_WEIGHT: Record<HealthStatus, number> = { danger: 3, watch: 2, ok: 1, none: 0 }

/** 값이 없는 의원은 어느 쪽 차례든 끝 */
export function sortRows(rows: readonly ClinicRow[], key: SortKey, way: 'up' | 'down'): ClinicRow[] {
  const valueOf = (r: ClinicRow): number | string | null => {
    if (key === 'name') return r.clinic.name
    if (key === 'status') return r.status === 'none' ? null : STATUS_WEIGHT[r.status] * 1_000_000 + r.score
    if (key === 'lastVisit') return r.lastVisit
    if (key === 'openTasks') return r.openTasks
    return r[key].value
  }
  return [...rows].sort((a, b) => {
    const [x, y] = [valueOf(a), valueOf(b)]
    if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1
    const order = typeof x === 'string' ? x.localeCompare(String(y), 'ko') : x - Number(y)
    return way === 'up' ? order : -order
  })
}

// ── 오늘 할 일 ────────────────────────────────────────────

export type TodayKind = 'visitToday' | 'late' | 'due' | 'visitSoon' | 'away'
export type TodayItem = { id: string; kind: TodayKind; clinicId: string; title: string; text: string; hand: { task: string } | { visit: string } | null; day: string | null }

const dayName = (day: string) => `${Number(day.slice(5, 7))}월 ${Number(day.slice(8, 10))}일`

/** 앞으로 갈 날: 예정으로 적은 방문 + 끝난 방문에 적은 다음 예정(그 뒤에 다녀왔거나 예정을 따로 적었으면 뺌) */
export function plannedVisits(visits: readonly Visit[]): { visit: Visit; day: string }[] {
  const out: { visit: Visit; day: string }[] = []
  for (const v of visits) {
    if (v.status === 'planned') out.push({ visit: v, day: v.day })
    else if (v.status === 'done' && v.nextDay !== null) {
      const covered = visits.some((o) => o.id !== v.id && o.clinicId === v.clinicId && o.status !== 'canceled' && o.day > v.day)
      if (!covered) out.push({ visit: v, day: v.nextDay })
    }
  }
  return out.sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0))
}

export function todayList({ today, clinics, tasks, visits }: SituationInput): TodayItem[] {
  const ids = new Set(clinics.map((c) => c.id))
  const mine = visits.filter((v) => ids.has(v.clinicId))
  const plans = plannedVisits(mine).filter((p) => p.day >= today && p.day <= addDays(today, SOON_DAYS))
  const visitItem = (p: { visit: Visit; day: string }): TodayItem => ({
    id: `visit-${p.visit.id}`, kind: p.day === today ? 'visitToday' : 'visitSoon', clinicId: p.visit.clinicId, title: p.visit.status === 'planned' ? p.visit.title : '다음 방문 예정',
    text: p.day === today ? '오늘 방문' : `${dayName(p.day)} 방문 예정`, hand: { visit: p.visit.id }, day: p.day,
  })
  const due = tasks.filter((t) => ids.has(t.clinicId) && isOpenTask(t) && t.due !== null && t.due <= today).sort((a, b) => (a.due! < b.due! ? -1 : a.due! > b.due! ? 1 : 0))
  const dueItem = (t: ConsultTask): TodayItem => ({
    id: `task-${t.id}`, kind: t.due === today ? 'due' : 'late', clinicId: t.clinicId, title: t.title,
    text: t.due === today ? '오늘까지' : `기한이 ${diffDays(t.due!, today)}일 지났어요`, hand: { task: t.id }, day: t.due,
  })
  // 기록을 한 번이라도 적기 시작한 뒤에만 '안 간 의원'을 말한다
  const away = (mine.length === 0 ? [] : clinics).flatMap((c): TodayItem[] => {
    if (plannedVisits(mine).some((p) => p.visit.clinicId === c.id && p.day >= today)) return []
    const last = lastVisitOf(mine, c.id, today)
    const days = last === null ? null : diffDays(last, today)
    if (days !== null && days <= AWAY_DAYS) return []
    return [{ id: `away-${c.id}`, kind: 'away', clinicId: c.id, title: '방문할 때가 됐어요', text: days === null ? '컨설팅 기록이 아직 없어요' : `마지막 컨설팅 뒤 ${days}일 지났어요`, hand: null, day: last }]
  })
  return [
    ...plans.filter((p) => p.day === today).map(visitItem),
    ...due.filter((t) => t.due! < today).map(dueItem),
    ...due.filter((t) => t.due === today).map(dueItem),
    ...plans.filter((p) => p.day > today).map(visitItem),
    ...away,
  ]
}

// ── 신호 → 과제 ───────────────────────────────────────────

const TASK_OF: Record<SignalKind, { category: TaskCategory; metric: MetricId | null }> = {
  revenue: { category: 'revenue', metric: 'revenuePerDay' }, visits: { category: 'revenue', metric: 'visitsPerDay' }, freshStreak: { category: 'fresh', metric: 'freshPerDay' },
  fee: { category: 'revenue', metric: 'perVisit' }, revisit: { category: 'revisit', metric: 'revisit30' }, doctorRevisit: { category: 'revisit', metric: 'revisit30' },
  labor: { category: 'labor', metric: 'laborRatio' }, cancel: { category: 'booking', metric: 'cancelRate' }, noshow: { category: 'booking', metric: 'noshowRate' }, rsv: { category: 'booking', metric: 'rsvFresh' },
  days: { category: 'hours', metric: 'openDays' }, treatment: { category: 'revenue', metric: null }, goal: { category: 'revenue', metric: 'revenue' }, breakeven: { category: 'revenue', metric: 'revenue' }, stale: { category: 'other', metric: null },
}

export type TaskSeed = Partial<TaskDraft> & Pick<TaskDraft, 'clinicId' | 'title' | 'kind' | 'category' | 'priority'>
/** 신호를 업무관리의 새 과제 첫 값으로. 저장은 사람이 누른다 */
export function taskFromSignal(signal: Signal, clinicId: string): TaskSeed {
  const proof = signal.evidence.map((e) => `${e.label} ${e.value}`).join(' · ')
  return {
    clinicId, kind: 'problem', ...TASK_OF[signal.kind], title: signal.title.slice(0, 80), priority: signal.level === 'danger' ? 'high' : 'mid',
    detail: [signal.detail, proof && `근거: ${proof}`, `먼저 해 볼 것: ${signal.tip}`].filter(Boolean).join('\n'),
  }
}

import type { OpsMinCount, OpsVisits } from '@/lib/analytics/board/ops'
import type { PatientsTotals } from '@/lib/analytics/board/patients'
import type { RevenueTotals } from '@/lib/analytics/board/revenue'
import type { ClinicInput, Compare, MeetingState, MonthBoard, MonthDoctor, Signal } from '@/types/consulting'
import type { DateRange } from '@/types/dates'
import type { Decomposition, Why } from './decompose'
import { sumOf } from './period'
import { ACTIONS } from './roadmap'
import { adjust, adjustDays, cellsFrom, daySideOf, hourCells, weekdayCells, type Adjusted, type CellSide, type DaysMeasure, type Dim, type MeasureId } from './standardize'

// 원장님 미팅(spec consulting REQ-13213 · REQ-13214, design.md §9). 미팅에 쓸 말(문제 · 질문 · 제안)을 신호에서 뽑고,
// 원장님을 골라 보거나 빼고, 같은 조건으로 맞춰 볼 칸을 만든다. 셈은 standardize.ts · decompose.ts가 한다

const failed = (value: object): value is Why => 'why' in value

// ── 미팅에 쓸 말 ───────────────────────────────────────────

const ISSUES = 3
const TIPS = 3
const JOIN = ' — '
/** 신호가 없을 때도 물어볼 것 */
const CALM_ASKS = ['요즘 진료하시면서 가장 불편하거나 아쉬운 점이 있으세요?', '접수나 대기에서 환자분들이 불편해하시는 점이 있었나요?', '앞으로 석 달 안에 바꾸고 싶은 것이 있으세요?']
const PART_ASKS: Record<Decomposition['parts'][number]['id'], string> = {
  days: '쉬는 날이 늘어난 까닭이 있었나요?',
  fresh: '처음 오시는 분들이 어떻게 알고 오시는지 들으신 것이 있나요?',
  back: '경과를 보러 다시 오시는 분이 줄었다고 느끼셨나요?',
  fee: '요즘 진료 방식이나 쓰시는 장비에서 달라진 것이 있었나요?',
}

export type Talk = { issues: string[]; asks: string[]; tips: string[] }
const unique = (list: readonly string[]) => [...new Set(list)]
/** '제목 — 자세히'를 발표 장에서 두 줄로 */
export function splitIssue(text: string): { title: string; detail: string | null } {
  const at = text.indexOf(JOIN)
  return at < 0 ? { title: text, detail: null } : { title: text.slice(0, at), detail: text.slice(at + JOIN.length) }
}

/** 급한 신호 셋까지. 모자라면 매출을 줄인 까닭(큰 것부터)으로 채운다. 부장이 고치고 뺄 첫 글이다 */
export function talkOf(signals: readonly Signal[], parts: Decomposition | Why): Talk {
  const top = signals.filter((s) => s.kind !== 'stale').slice(0, ISSUES)
  const down = failed(parts) ? [] : [...parts.parts].filter((p) => p.won < 0).sort((a, b) => a.won - b.won)
  const causes = failed(parts)
    ? []
    : down.slice(0, ISSUES - top.length).flatMap((p) => {
        const text = parts.sentences.find((s) => s.startsWith(p.id === 'days' ? '문 연 날' : p.name))
        return text === undefined ? [] : [{ id: p.id, text: `${text.replace(/\.$/, '')}${JOIN}견준 때와 나눠 본 추정이에요` }]
      })
  const asks = [...signals.filter((s) => s.kind !== 'stale').slice(0, ISSUES + 1).map((s) => s.ask), ...causes.map((c) => PART_ASKS[c.id])]
  return {
    issues: [...top.map((s) => `${s.title}${JOIN}${s.detail.replace(/\.$/, '')}`), ...causes.map((c) => c.text)],
    asks: unique(asks.length > 0 ? asks : CALM_ASKS),
    tips: unique(top.flatMap((s) => ACTIONS[s.kind].act ?? [])).slice(0, TIPS),
  }
}

// ── 원장님 고르기와 빼기 ─────────────────────────────────────

export type Scope = { mode: 'all' | 'only' | 'skip'; keys: readonly string[] }
export const ALL_DOCTORS: Scope = { mode: 'all', keys: [] }
export const inScope = ({ mode, keys }: Scope, key: string): boolean => mode === 'all' || keys.includes(key) === (mode === 'only')

const MIN_COHORT = 10
/** 원장님 한 분 또는 여러 분의 합. 환자 수는 달 · 원장님끼리 같은 분이 겹쳐 두지 않는다 */
export type DoctorCell = { visits: number; fresh: number; days: number; amount: number | null; perVisit: number | null; visitsPerDay: number | null; revisit: { n: number; back: number; rate: number | null } | null }
export type DoctorRow = { key: string; name: string; now: DoctorCell | null; prev: DoctorCell | null }
export type DoctorTable = { rows: DoctorRow[]; total: { now: DoctorCell; prev: DoctorCell }; left: string[] } // left = 뺀 분 이름

const keyOf = (d: MonthDoctor) => d.key ?? `n:${d.name}`
function cellOf(list: readonly MonthDoctor[]): DoctorCell {
  const sum = (pick: (d: MonthDoctor) => number) => list.reduce((s, d) => s + pick(d), 0)
  const [visits, days] = [sum((d) => d.visits), sum((d) => d.days)]
  const amount = list.length > 0 && list.every((d) => d.amount !== null) ? sum((d) => d.amount ?? 0) : null
  const [n, back] = [sum((d) => d.revisit?.n ?? 0), sum((d) => d.revisit?.d30 ?? 0)]
  return {
    visits, fresh: sum((d) => d.fresh), days, amount,
    perVisit: amount !== null && visits > 0 ? Math.trunc(amount / visits) : null,
    visitsPerDay: days > 0 ? visits / days : null,
    revisit: n > 0 ? { n, back, rate: n >= MIN_COHORT ? (back / n) * 100 : null } : null,
  }
}

/** 두 달(또는 여러 달을 합친 것)의 원장님별 숫자. 이쪽 내원이 많은 차례, 이쪽에 없는 분은 뒤 */
export function doctorTable(now: MonthBoard, prev: MonthBoard, scope: Scope): DoctorTable {
  const names = new Map([...prev.doctors, ...now.doctors].map((d) => [keyOf(d), d.name]))
  const of = (board: MonthBoard, key: string) => board.doctors.filter((d) => keyOf(d) === key)
  const keys = [...names.keys()].filter((key) => inScope(scope, key))
  const rows = keys.map((key): DoctorRow => {
    const [a, b] = [of(now, key), of(prev, key)]
    return { key, name: names.get(key)!, now: a.length > 0 ? cellOf(a) : null, prev: b.length > 0 ? cellOf(b) : null }
  })
  const whole = (board: MonthBoard) => cellOf(board.doctors.filter((d) => inScope(scope, keyOf(d))))
  return {
    rows: rows.sort((a, b) => (b.now?.visits ?? -1) - (a.now?.visits ?? -1)),
    total: { now: whole(now), prev: whole(prev) },
    left: [...names].flatMap(([key, name]) => (inScope(scope, key) ? [] : [name])),
  }
}

export type TreatCell = { visits: number; won: number }
export type TreatRow = { key: string; name: string; now: TreatCell | null; prev: TreatCell | null }
/** 치료 묶음별 받은 건수와 금액. picked가 비면 모두. 한 분이 여러 치료를 받으면 겹친다 */
export function treatmentTable(now: MonthBoard, prev: MonthBoard, names: ReadonlyMap<string, string>, picked: readonly string[]): TreatRow[] {
  const cell = (board: MonthBoard, key: string): TreatCell | null => {
    const one = board.mix[key]
    return one === undefined ? null : { visits: one[0], won: one[1] }
  }
  return [...names]
    .filter(([key]) => picked.length === 0 || picked.includes(key))
    .map(([key, name]): TreatRow => ({ key, name, now: cell(now, key), prev: cell(prev, key) }))
    .filter((r) => r.now !== null || r.prev !== null)
    .sort((a, b) => (b.now?.won ?? -1) - (a.now?.won ?? -1))
}

// ── 같은 조건으로 ───────────────────────────────────────────

export type SameMeasure = MeasureId | DaysMeasure
type SameMap = Record<Dim, readonly [SameMeasure, ...SameMeasure[]]>
/** 견주는 것마다 조건과 볼 수 있는 값. 원장님별 신환 · 재방문은 요일로 나눠 저장되지 않는다 */
export const SAME_DIMS: { period: SameMap; doctors: SameMap } = {
  period: { days: ['revenue', 'visits', 'fresh', 'back'], weekday: ['revenuePerDay', 'visitsPerDay', 'freshPerDay', 'perVisit', 'revisit30'], age: ['revisit30', 'perPatient'], insurance: ['perVisit'], hour: ['perVisit'] },
  doctors: { days: ['revenue', 'visits'], weekday: ['revenuePerDay', 'visitsPerDay', 'perVisit'], age: ['revisit30', 'perPatient'], insurance: ['perVisit'], hour: ['perVisit'] },
}
export const pickMeasure = (kind: keyof typeof SAME_DIMS, dim: Dim, measure: SameMeasure): SameMeasure => (SAME_DIMS[kind][dim].includes(measure) ? measure : SAME_DIMS[kind][dim][0])

/** 통계 저장본에서 쓰는 조각 셋 */
export type SameParts = { patients: PatientsTotals | null; revenue: RevenueTotals | null; arrivals: OpsVisits | null }
export type SameAsk =
  | { kind: 'period'; input: ClinicInput; now: DateRange; prev: DateRange; nowName: string; prevName: string; parts: { now: SameParts; prev: SameParts } }
  | { kind: 'doctors'; a: { key: string; name: string }; b: { key: string; name: string }; parts: SameParts }

const NO_BOARD = '이 기간의 통계가 저장돼 있지 않아서 조건을 맞출 수 없어요'
const SLOTS = 6 // 한 시간 = 10분 칸 여섯

function byHour({ mn }: OpsMinCount): number[] {
  const hours = Array.from({ length: 24 }, () => 0)
  for (const [, slot, n] of mn) hours[Math.min(23, Math.floor(slot / SLOTS))] += n
  return hours
}

/** 저장본 한 벌(한 원장님이면 key)에서 조건 칸. 저장본이 없으면 null */
function sideOf(dim: Exclude<Dim, 'days'>, measure: MeasureId, name: string, parts: SameParts, key: string | null): CellSide | null {
  const revenue = key === null ? parts.revenue?.all : parts.revenue?.byDoc[key]
  if (dim === 'weekday') {
    if (!revenue) return null
    const { wdDays, wdRev, wdVisits } = revenue
    const label = ['월', '화', '수', '목', '금', '토', '일']
    return { name, cells: cellsFrom(label.map((day, i) => (measure === 'perVisit' ? [day, wdVisits[i] ?? 0, wdRev[i] ?? 0] : [day, wdDays[i] ?? 0, (measure === 'visitsPerDay' ? wdVisits[i] : wdRev[i]) ?? 0]))) }
  }
  if (dim === 'hour') {
    const arrivals = key === null ? parts.arrivals?.all : parts.arrivals?.byDoc[key]
    return revenue && arrivals ? { name, cells: hourCells(byHour(arrivals), revenue.hourRev), whole: { n: arrivals.n, hit: revenue.rev } } : null
  }
  const doc = key === null ? parts.patients?.doc.all : parts.patients?.doc.byDoc[key]
  if (!doc) return null
  if (dim === 'insurance') return { name, cells: cellsFrom(doc.insurance.map(([kind, , visits, amount]) => [kind, visits, amount])) }
  return { name, cells: cellsFrom(doc.revisit.age.map(([band, people, cohort, back, amount]) => (measure === 'perPatient' ? [band, people, amount] : [band, cohort, back]))) }
}

/** 조건 하나를 같게 맞춰 본다. 두 기간의 진료일수 · 요일은 날 숫자로, 나머지는 통계 저장본으로 */
export function compareSame(dim: Dim, measure: SameMeasure, ask: SameAsk): Adjusted | Why {
  const use = pickMeasure(ask.kind, dim, measure)
  if (ask.kind === 'period') {
    const { input, now, prev, nowName, prevName, parts } = ask
    if (dim === 'days') {
      const side = (name: string, range: DateRange) => daySideOf(name, use as DaysMeasure, sumOf(input.series, range, input.facts, input.today))
      return adjustDays(use as DaysMeasure, side(nowName, now), side(prevName, prev))
    }
    if (dim === 'weekday') {
      const side = (name: string, range: DateRange): CellSide => ({ name, cells: weekdayCells(input, range, use as Parameters<typeof weekdayCells>[2]) })
      return adjust(dim, use as MeasureId, side(nowName, now), side(prevName, prev))
    }
    const [a, b] = [sideOf(dim, use as MeasureId, nowName, parts.now, null), sideOf(dim, use as MeasureId, prevName, parts.prev, null)]
    return a && b ? adjust(dim, use as MeasureId, a, b) : { why: NO_BOARD }
  }
  const { a, b, parts } = ask
  const doctors = { doctors: true }
  if (dim === 'days') {
    const [x, y] = [parts.revenue?.byDoc[a.key], parts.revenue?.byDoc[b.key]]
    if (!x || !y) return { why: NO_BOARD }
    const side = (name: string, one: NonNullable<typeof x>) => ({ name, total: use === 'visits' ? one.visits : one.rev, days: one.days, openDays: one.days })
    return adjustDays(use as DaysMeasure, side(a.name, x), side(b.name, y), doctors)
  }
  const [x, y] = [sideOf(dim, use as MeasureId, a.name, parts, a.key), sideOf(dim, use as MeasureId, b.name, parts, b.key)]
  return x && y ? adjust(dim, use as MeasureId, x, y, doctors) : { why: NO_BOARD }
}

// ── 남기고 다시 열기 ─────────────────────────────────────────

export type TalkNotes = Talk & { answers: string[] } // answers[i] = asks[i]의 답
export type MeetingPick = { period: { range: DateRange; compare: Compare }; scope: Scope; rx: string[] }

export function meetingState({ period: { range, compare }, scope, rx }: MeetingPick, talk: TalkNotes, names: ReadonlyMap<string, string>): MeetingState {
  const people = scope.keys.map((key) => ({ key, name: names.get(key) ?? key }))
  const text = (list: readonly string[]) => list.map((t) => t.trim()).filter(Boolean)
  return {
    v: 1, from: range.from, to: range.to, compare: compare.kind,
    ...(compare.kind === 'custom' ? { customFrom: compare.range.from, customTo: compare.range.to } : {}),
    doctors: scope.mode === 'only' ? people : [], skipped: scope.mode === 'skip' ? people : [],
    rx: [...rx], issues: text(talk.issues),
    answers: talk.asks.flatMap((ask, i) => (ask.trim() ? [{ ask: ask.trim(), answer: (talk.answers[i] ?? '').trim() }] : [])),
    tips: text(talk.tips),
  }
}

export function restoreMeeting(state: MeetingState): MeetingPick & { talk: TalkNotes } {
  const compare: Compare = state.compare === 'custom' && state.customFrom && state.customTo ? { kind: 'custom', range: { from: state.customFrom, to: state.customTo } } : { kind: state.compare === 'yoy' ? 'yoy' : 'prev' }
  const keys = (list: MeetingState['doctors']) => list.map((d) => d.key)
  const scope: Scope = state.doctors.length > 0 ? { mode: 'only', keys: keys(state.doctors) } : state.skipped.length > 0 ? { mode: 'skip', keys: keys(state.skipped) } : ALL_DOCTORS
  return {
    period: { range: { from: state.from, to: state.to }, compare }, scope, rx: [...state.rx],
    talk: { issues: [...state.issues], asks: state.answers.map((a) => a.ask), answers: state.answers.map((a) => a.answer), tips: [...(state.tips ?? [])] },
  }
}

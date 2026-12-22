import type { RxGroupDef } from '@/types/analysis'
import type { ConsumptionRow, PatientIds } from '@/types/consumption'
import type { DateRange } from '@/types/dates'
import type { DropoffLine } from '@/types/stats'
import { toConsumptionRows, toFirstVisits, toPatientDays, toStatsExtra } from '@/workers/stats/helperData'
import { addDays, addMonths, compareYmd, diffDays, monthOf, monthRange, weekdayOf } from '../dates'
import { seenDays } from '../doctorRx'
import { codesByDay, dropoffLines } from '../dropoff'
import { doctorLabel } from '../injWeek'
import { docKey, docLabel } from './docKey'
import { knownRun, type BoardComputeInput } from './input'

// 재방문·이탈 탭 합계 셈(spec stats-board REQ-10013, design.md §3, 환자 자료 구역 — Worker 안에서만).
// 도우미 답(접수 줄 · 진료 줄 · 원장님 줄)과 예약 탭 예약으로 카드 14개가 쓰는 합계만 낸다: 숫자 · 묶음 열쇠 · 'code:' 코드 열쇠 ·
// 'd:' 원장님 열쇠 · 원장님 이름 · 'YYYY-MM' 달 열쇠. 차트번호 · 환자 번호 · 환자별 날짜 줄은 내지 않는다.
// 하루(환자·날)는 지금 셈(seenDays)과 같다 — 원장님 = 그날 null 아닌 가장 작은 진료의 코드, 처방 = 대문자, 묶음 = groupMatches.
// 신환 첫날은 toFirstVisits(v5~ 신환 표시, 옛 답은 첫 내원일). 자료 끝 날(end) = 답의 끝 날과 어제 가운데 이른 날

/** 원장님 열쇠는 모든 탭이 같은 docKey('d:' + 코드, AC-10026.1). 이 파일에서 부르던 이름도 그대로 내보낸다 */
export { docKey }
/** 처방 코드 열쇠(대문자). 묶음 열쇠('t' + 16자리)와 한 칸(byRx)에 같이 둔다 */
export const codeRxKey = (code: string) => `code:${code.toUpperCase()}`
/** 끊긴 환자의 마지막 내원에 묶음이 없을 때(진찰·약만) */
export const NO_GROUP = 'none'

const NEAR = [7, 14, 30] as const
const FOLLOW_DAYS = 30 // 신환 재방문 · 신환 행방 창
const START_GAP = 30 // 그 처방을 앞 30일 안에 받지 않았으면 새로 시작
const STEPS = 4 // 회차 사이 간격 1→2 ~ 4→5회
const ACTIVE_DAYS = 90 // 다니는 환자 = 그 달 말일까지 최근 90일 안에 온 환자
const GONE_DAYS = 90 // 끊긴 환자 = 마지막 내원 뒤 오늘까지 90일 넘게 안 옴
const KEEP_NEAR = 3 // 예약 지킴 = 예약 날 ±3일 안에 옴
const COHORT_AFTER = [1, 2, 3, 6] as const

// ── 합계 모양 ─────────────────────────────────────────────

/** 28·29: 30일이 지난 신환 무리(n)의 첫 재방문까지 날수. d7 ≤ d14 ≤ d30(같은 무리, 쌓인 수), later = 30일 넘어 다시 옴 */
export type FreshCounts = { n: number; d7: number; d14: number; d30: number; later: number }
/** 30: 그 처방(묶음 · 코드)을 첫날 받은 신환(n)이 같은 처방을 다시 받기까지. once = 자료 끝까지 다시 안 받음 */
export type AgainCounts = { n: number; d7: number; d14: number; d30: number; once: number }
/** 41: 기간 안에 그 처방을 새로 시작한 환자(n)의 1→2 · 2→3 · 3→4 · 4→5회 간격 가운데값, 모든 간격(gaps개)의 가운데값 */
export type GapCounts = { n: number; steps: [number | null, number | null, number | null, number | null]; median: number | null; gaps: number }
/** 32·33: 그 달 신환을 다음 달 말까지(지금 injWeekMore 신환 따라가기와 같은 칸). switched = 다시 온 신환 중 두 번째 내원에 첫날 없던 묶음 */
export type FollowCell = { fresh: number; back: number; visits: number; span: number; switched: number; partial: boolean }
/** 34: 원장님(이름)마다 신환 날 + 30일 안 다음 내원(지금 injWeekMore 신환 행방과 같은 줄). waiting = 아직 30일이 안 됨 */
export type FateRow = { name: string; cohort: number; same: number; other: number; none: number; waiting: number }
/** 35·36: 그 달 말일(덜 끝난 달은 자료 끝 날)까지 최근 90일 안에 온 환자와 그 달 흐름 */
export type FlowMonth = { active: number; fresh: number; back: number; stay: number; lost: number; partial: boolean }
/** 37: 그 달 신환(n) 중 1 · 2 · 3 · 6달 뒤 달에 한 번이라도 온 사람. 그 달이 아직 다 지나지 않았으면 null */
export type CohortMonth = { n: number; after: [number | null, number | null, number | null, number | null] }
/** 39: 예약(옴 · 안 옴) n건 중 ±3일 안에 온 건 */
export type KeepCounts = { n: number; kept: number }
/** 40: 안 옴 예약 가운데 그 날수가 다 지난 건(nN)과 그 안에 다시 온 건(kN) */
export type ComeBackCounts = { n7: number; k7: number; n14: number; k14: number; n30: number; k30: number }

/** 처방 · 원장님 거르기 나눔. byRx 열쇠 = 묶음 열쇠 또는 'code:' 코드, byDoc 열쇠 = 'd:' 원장님 */
export type Split<V> = { all: V; byRx: Record<string, V>; byDoc: Record<string, V>; byDocRx: Record<string, Record<string, V>> }
export type ByRx<V> = { all: Record<string, V>; byDoc: Record<string, Record<string, V>> }
/** 28 요일별(spec fresh-weekday REQ-16601): 열쇠 = 처음 온 요일 '1' 월 ~ '7' 일, byDoc = 첫날 접수 원장님 'd:' 열쇠 */
export type ByWeekday = { all: Record<string, FreshCounts>; byDoc: Record<string, Record<string, FreshCounts>> }
export type FateSet = { all: FateRow[]; byRx: Record<string, FateRow[]> }
export type KeepSet = { all: KeepCounts; byDoc: Record<string, KeepCounts>; byGrp: Record<string, KeepCounts> }

export type RetentionTotals = {
  fresh: { cur: Split<FreshCounts>; prev: Split<FreshCounts> | null }
  again: { cur: ByRx<AgainCounts>; prev: ByRx<AgainCounts> | null }
  gaps: ByRx<GapCounts>
  dropoff: { all: DropoffLine[]; byDoc: Record<string, DropoffLine[]> }
  follow: Record<string, Split<FollowCell>> // 'YYYY-MM' → 그 달 신환 따라가기
  fates: { cur: FateSet; prev: FateSet | null }
  flow: Record<string, FlowMonth>
  cohort: Record<string, CohortMonth>
  lost: { all: Record<string, number>; byDoc: Record<string, Record<string, number>> } // 열쇠 = 묶음 열쇠 또는 NO_GROUP
  keep: { cur: KeepSet; prev: KeepSet | null }
  comeBack: { cur: ComeBackCounts; prev: ComeBackCounts | null }
  /** 28 처음 온 요일별(fresh-weekday). 옛 저장본에는 없다 */
  freshWd?: { cur: ByWeekday; prev: ByWeekday | null }
}

// ── Worker 메모리 ─────────────────────────────────────────

type Day = { d: string; doc: string | null; groups: string[]; keys: string[] }
type Person = { days: Day[]; first: string | null; freshDays: Set<string> }
type Mem = {
  people: Person[] // 환자 번호 = 자리
  byChart: Map<string, Person>
  rows: ConsumptionRow[] // 진료 줄(몇 번까지 받나가 지금 셈에 그대로 넘긴다)
  first: Map<number, string> // 환자 번호 → 신환 첫날
  end: string
  today: string
  names: ReadonlyMap<string, string | null>
  groups: RxGroupDef[]
}

function memoryOf(input: BoardComputeInput): Mem {
  const { rows: data, today } = input
  const end = compareYmd(data.to, addDays(today, -1)) < 0 ? data.to : addDays(today, -1)
  const numbers = new Map<string, number>()
  const charts: string[] = []
  const ids: PatientIds = {
    idOf(chart: string) {
      const key = chart.trim()
      let id = numbers.get(key)
      if (id === undefined) {
        id = charts.length
        numbers.set(key, id)
        charts.push(key)
      }
      return id
    },
  }
  // 같은 열쇠 묶음은 앞 것만(통계 탭 groupDefs와 같은 규칙)
  const groups = input.groups.filter((def, i) => input.groups.findIndex((other) => other.id === def.id) === i)
  const groupCodes = new Set(groups.flatMap((def) => def.codes.map((code) => code.toUpperCase())))
  const rows = toConsumptionRows(data, ids)
  const patientDays = toPatientDays(data, ids)
  const extra = toStatsExtra(data, ids)
  const first = toFirstVisits(data, ids)
  const visits = [...(extra?.visits ?? []), ...patientDays.map(({ patient, date }) => ({ p: patient, d: date, doc: null }))]

  const people = charts.map((): Person => ({ days: [], first: null, freshDays: new Set() }))
  for (const day of seenDays({ visits, rows }, groups).values()) {
    if (compareYmd(day.d, end) > 0) continue
    const matched = groups.filter((_, i) => day.groups[i] === true).map((def) => def.id)
    const codes = [...day.codes].filter((code) => groupCodes.has(code)).map(codeRxKey)
    people[day.p]!.days.push({ d: day.d, doc: day.doc, groups: matched, keys: [...matched, ...codes] })
  }
  for (const person of people) person.days.sort((a, b) => compareYmd(a.d, b.d))
  for (const [p, d] of first) if (compareYmd(d, end) <= 0) people[p]!.first = d
  for (const { patient, date, firstVisit } of patientDays) if (firstVisit && compareYmd(date, end) <= 0) people[patient]!.freshDays.add(date)
  return {
    people,
    byChart: new Map(charts.map((chart, i) => [chart, people[i]!])),
    rows,
    first,
    end,
    today,
    names: extra?.doctors ?? new Map(),
    groups,
  }
}

// ── 작은 도움 ─────────────────────────────────────────────

const earlier = (a: string, b: string) => (compareYmd(a, b) < 0 ? a : b)
const within = (d: string, from: string, to: string) => compareYmd(d, from) >= 0 && compareYmd(d, to) <= 0
const dayAt = (person: Person, d: string) => person.days.find((day) => day.d === d)
const nextAfter = (person: Person, d: string) => person.days.find((day) => compareYmd(day.d, d) > 0)
/** 정렬된 날 목록에 from ~ to 안 날이 있는지 */
function seenIn(person: Person, from: string, to: string): boolean {
  let lo = 0
  let hi = person.days.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (compareYmd(person.days[mid]!.d, from) < 0) lo = mid + 1
    else hi = mid
  }
  return lo < person.days.length && compareYmd(person.days[lo]!.d, to) <= 0
}
function cell<V>(table: Record<string, V>, key: string, blank: () => V): V {
  let value = table[key]
  if (value === undefined) {
    value = blank()
    table[key] = value
  }
  return value
}
function median(values: readonly number[]): number | null {
  if (values.length === 0) return null
  const sorted = [...values].sort((a, b) => a - b)
  const mid = sorted.length >> 1
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2
}
/** 기간 안 달(자료 끝 날까지) */
function monthsOf(range: DateRange, end: string): string[] {
  const to = earlier(range.to, end)
  const months: string[] = []
  if (compareYmd(range.from, to) > 0) return months
  for (let month = monthOf(range.from); compareYmd(month, monthOf(to)) <= 0; month = addMonths(month, 1)) months.push(month)
  return months
}

/** 하나의 값(v)을 all · byRx · byDoc · byDocRx에 더하는 나눔 */
function splitter<V>(blank: () => V) {
  const split: Split<V> = { all: blank(), byRx: {}, byDoc: {}, byDocRx: {} }
  const add = (day: Day | undefined, apply: (value: V) => void) => {
    apply(split.all)
    const doc = day?.doc ?? null
    for (const key of day?.keys ?? []) apply(cell(split.byRx, key, blank))
    if (doc === null) return
    apply(cell(split.byDoc, docKey(doc), blank))
    const byRx = cell(split.byDocRx, docKey(doc), () => ({}) as Record<string, V>)
    for (const key of day?.keys ?? []) apply(cell(byRx, key, blank))
  }
  return { split, add }
}

// ── 28·29 신환 재방문 ──────────────────────────────────────

/** 기간 안 첫날 + 30일이 자료 끝 안인 신환(같은 무리) */
function finishedNewcomers(mem: Mem, range: DateRange): { person: Person; first: string }[] {
  return mem.people.flatMap((person) => {
    const first = person.first
    if (first === null || !within(first, range.from, range.to) || compareYmd(addDays(first, FOLLOW_DAYS), mem.end) > 0) return []
    return [{ person, first }]
  })
}

const blankFresh = (): FreshCounts => ({ n: 0, d7: 0, d14: 0, d30: 0, later: 0 })
/** 신환 한 명(다음 내원까지 gap일, 안 왔으면 null)을 칸에 더한다 */
function countFresh(c: FreshCounts, gap: number | null) {
  c.n++
  if (gap === null) return
  if (gap <= NEAR[0]) c.d7++
  if (gap <= NEAR[1]) c.d14++
  if (gap <= NEAR[2]) c.d30++
  else c.later++
}
const gapAfter = (person: Person, first: string) => {
  const next = nextAfter(person, first)
  return next === undefined ? null : diffDays(first, next.d)
}

function freshOf(mem: Mem, range: DateRange): Split<FreshCounts> {
  const { split, add } = splitter<FreshCounts>(blankFresh)
  for (const { person, first } of finishedNewcomers(mem, range)) {
    const gap = gapAfter(person, first)
    add(dayAt(person, first), (c) => countFresh(c, gap))
  }
  return split
}

/** 28과 같은 무리 · 같은 칸을 처음 온 요일마다(fresh-weekday AC-16601.1) */
function freshWdOf(mem: Mem, range: DateRange): ByWeekday {
  const out: ByWeekday = { all: {}, byDoc: {} }
  for (const { person, first } of finishedNewcomers(mem, range)) {
    const gap = gapAfter(person, first)
    const wd = String(weekdayOf(first))
    countFresh(cell(out.all, wd, blankFresh), gap)
    const doc = dayAt(person, first)?.doc ?? null
    if (doc !== null) countFresh(cell(cell(out.byDoc, docKey(doc), () => ({})), wd, blankFresh), gap)
  }
  return out
}

// ── 30 같은 처방 재방문 ────────────────────────────────────

function againOf(mem: Mem, range: DateRange): ByRx<AgainCounts> {
  const out: ByRx<AgainCounts> = { all: {}, byDoc: {} }
  const blank = (): AgainCounts => ({ n: 0, d7: 0, d14: 0, d30: 0, once: 0 })
  for (const { person, first } of finishedNewcomers(mem, range)) {
    const day = dayAt(person, first)
    if (day === undefined) continue
    for (const key of day.keys) {
      const again = person.days.find((other) => compareYmd(other.d, first) > 0 && other.keys.includes(key))
      const gap = again === undefined ? null : diffDays(first, again.d)
      const tables = [out.all, ...(day.doc === null ? [] : [cell(out.byDoc, docKey(day.doc), () => ({}))])]
      for (const table of tables) {
        const c = cell(table, key, blank)
        c.n++
        if (gap === null) c.once++
        else {
          if (gap <= NEAR[0]) c.d7++
          if (gap <= NEAR[1]) c.d14++
          if (gap <= NEAR[2]) c.d30++
        }
      }
    }
  }
  return out
}

/** 같은 처방 재방문(30)만 — 처방별 한눈에(TASK-15)가 같은 정의로 쓴다 */
export function sameRxAgain(input: BoardComputeInput): ByRx<AgainCounts> {
  return againOf(memoryOf(input), input.range)
}

// ── 41 회차 사이 간격 ─────────────────────────────────────

function gapsOf(mem: Mem, range: DateRange): ByRx<GapCounts> {
  type Tally = { n: number; steps: number[][]; all: number[] }
  const all: Record<string, Tally> = {}
  const byDoc: Record<string, Record<string, Tally>> = {}
  const blank = (): Tally => ({ n: 0, steps: Array.from({ length: STEPS }, () => []), all: [] })
  const to = earlier(range.to, mem.end)
  for (const person of mem.people) {
    const keys = new Set(person.days.flatMap((day) => day.keys))
    for (const key of keys) {
      const list = person.days.filter((day) => day.keys.includes(key))
      // 기간 안 첫 '새로 시작'(앞 30일 안에 그 처방이 없음) 하나만 센다 — 한 사람이 한 번
      const at = list.findIndex(
        (day, i) => within(day.d, range.from, to) && (i === 0 || diffDays(list[i - 1]!.d, day.d) > START_GAP),
      )
      if (at < 0) continue
      const gaps = list.slice(at + 1, at + 1 + STEPS).map((day, i) => diffDays(list[at + i]!.d, day.d))
      const doc = list[at]!.doc
      const tallies = [cell(all, key, blank), ...(doc === null ? [] : [cell(cell(byDoc, docKey(doc), () => ({})), key, blank)])]
      for (const tally of tallies) {
        tally.n++
        gaps.forEach((gap, i) => tally.steps[i]!.push(gap))
        tally.all.push(...gaps)
      }
    }
  }
  const done = (tally: Tally): GapCounts => ({
    n: tally.n,
    steps: tally.steps.map(median) as GapCounts['steps'],
    median: median(tally.all),
    gaps: tally.all.length,
  })
  const finish = (table: Record<string, Tally>) => Object.fromEntries(Object.entries(table).map(([key, tally]) => [key, done(tally)]))
  return { all: finish(all), byDoc: Object.fromEntries(Object.entries(byDoc).map(([doc, table]) => [doc, finish(table)])) }
}

// ── 31 몇 번까지 받나(지금 dropoff 그대로, 코드는 코드 하나짜리 묶음) ──────

function dropoffOf(range: DateRange, mem: Mem): RetentionTotals['dropoff'] {
  const codes = [...new Set(mem.groups.flatMap((def) => def.codes.map((code) => code.toUpperCase())))].sort()
  const defs: RxGroupDef[] = [...mem.groups, ...codes.map((code) => ({ id: codeRxKey(code), codes: [code] }))]
  const patients = codesByDay({ rows: mem.rows, first: mem.first, range })
  const byDoc = new Map<string, Map<string, string[]>[]>()
  for (const [patient, days] of patients) {
    const firstDay = mem.first.get(patient)
    const doc = firstDay === undefined ? null : (dayAt(mem.people[patient]!, firstDay)?.doc ?? null)
    if (doc === null) continue
    const list = byDoc.get(doc) ?? []
    list.push(days)
    byDoc.set(doc, list)
  }
  return {
    all: dropoffLines(patients.values(), defs, mem.end),
    byDoc: Object.fromEntries([...byDoc].map(([doc, list]) => [docKey(doc), dropoffLines(list, defs, mem.end)])),
  }
}

// ── 32·33 신환 따라가기 ────────────────────────────────────

function followOf(mem: Mem, month: string): Split<FollowCell> {
  const last = monthRange(addMonths(month, 1)).to
  const followTo = earlier(mem.end, last)
  const { split, add } = splitter<FollowCell>(() => ({ fresh: 0, back: 0, visits: 0, span: 0, switched: 0, partial: compareYmd(last, mem.end) > 0 }))
  const { from, to } = monthRange(month)
  for (const person of mem.people) {
    const freshIn = [...person.freshDays].filter((d) => within(d, from, to) && dayAt(person, d) !== undefined).sort(compareYmd)
    const first = freshIn[0]
    if (first === undefined) continue
    const days = person.days.filter((day) => within(day.d, first, followTo))
    const firstDay = days[0]!
    const second = days[1]
    const span = second === undefined ? 0 : diffDays(first, days[days.length - 1]!.d)
    const switched = second !== undefined && second.groups.some((group) => !firstDay.groups.includes(group))
    add(firstDay, (c) => {
      c.fresh++
      c.visits += days.length
      if (second === undefined) return
      c.back++
      c.span += span
      if (switched) c.switched++
    })
  }
  return split
}

// ── 34 신환 행방 ──────────────────────────────────────────

function fatesOf(mem: Mem, range: DateRange): FateSet {
  const all = new Map<string, FateRow>()
  const byRx = new Map<string, Map<string, FateRow>>()
  const to = earlier(range.to, mem.end)
  const nameOf = (doc: string | null) => docLabel(doctorLabel(mem.names, doc))
  const rowOf = (table: Map<string, FateRow>, name: string) => {
    let row = table.get(name)
    if (row === undefined) {
      row = { name, cohort: 0, same: 0, other: 0, none: 0, waiting: 0 }
      table.set(name, row)
    }
    return row
  }
  for (const person of mem.people) {
    for (const d of person.freshDays) {
      const day = dayAt(person, d)
      if (day === undefined || !within(d, range.from, to)) continue
      const name = nameOf(day.doc)
      const until = addDays(d, FOLLOW_DAYS)
      const next = nextAfter(person, d)
      const fate: keyof Omit<FateRow, 'name' | 'cohort'> =
        compareYmd(until, mem.end) > 0 ? 'waiting' : next === undefined || compareYmd(next.d, until) > 0 ? 'none' : nameOf(next.doc) === name ? 'same' : 'other'
      for (const table of [all, ...day.keys.map((key) => byRx.get(key) ?? byRx.set(key, new Map()).get(key)!)]) {
        const row = rowOf(table, name)
        row[fate]++
        if (fate !== 'waiting') row.cohort++
      }
    }
  }
  const order = (table: Map<string, FateRow>) => [...table.values()].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
  return { all: order(all), byRx: Object.fromEntries([...byRx].map(([key, table]) => [key, order(table)])) }
}

// ── 35·36 다니는 환자 · 흐름, 37 남은 비율 ─────────────────

function flowOf(mem: Mem, month: string): FlowMonth {
  const whole = monthRange(month)
  const endOf = earlier(whole.to, mem.end)
  const prevEnd = addDays(whole.from, -1)
  const flow: FlowMonth = { active: 0, fresh: 0, back: 0, stay: 0, lost: 0, partial: compareYmd(whole.to, mem.end) > 0 }
  const activeAt = (person: Person, at: string) => seenIn(person, addDays(at, 1 - ACTIVE_DAYS), at)
  for (const person of mem.people) {
    const now = activeAt(person, endOf)
    const before = activeAt(person, prevEnd)
    if (now) flow.active++
    if (before && !now) flow.lost++
    if (person.first !== null && within(person.first, whole.from, endOf)) flow.fresh++
    else if (seenIn(person, whole.from, endOf)) {
      if (before) flow.stay++
      else flow.back++
    }
  }
  return flow
}

function cohortOf(mem: Mem, month: string): CohortMonth {
  const { from, to } = monthRange(month)
  const people = mem.people.filter((person) => person.first !== null && within(person.first, from, earlier(to, mem.end)))
  const after = COHORT_AFTER.map((k) => {
    const target = monthRange(addMonths(month, k))
    if (compareYmd(target.to, mem.end) > 0) return null
    return people.filter((person) => seenIn(person, target.from, target.to)).length
  }) as CohortMonth['after']
  return { n: people.length, after }
}

// ── 38 끊긴 환자의 마지막 치료 ─────────────────────────────

function lostOf(mem: Mem, range: DateRange): RetentionTotals['lost'] {
  const out: RetentionTotals['lost'] = { all: {}, byDoc: {} }
  const to = earlier(range.to, mem.end)
  for (const person of mem.people) {
    const last = person.days[person.days.length - 1]
    if (last === undefined || !within(last.d, range.from, to) || diffDays(last.d, mem.today) <= GONE_DAYS) continue
    const kind = last.groups[0] ?? NO_GROUP
    out.all[kind] = (out.all[kind] ?? 0) + 1
    if (last.doc !== null) {
      const table = cell(out.byDoc, docKey(last.doc), () => ({}) as Record<string, number>)
      table[kind] = (table[kind] ?? 0) + 1
    }
  }
  return out
}

// ── 39·40 예약 ────────────────────────────────────────────

function keepOf(input: BoardComputeInput, mem: Mem, range: DateRange): KeepSet {
  const set: KeepSet = { all: { n: 0, kept: 0 }, byDoc: {}, byGrp: {} }
  const blank = (): KeepCounts => ({ n: 0, kept: 0 })
  for (const appt of input.appts) {
    if ((appt.state !== 'came' && appt.state !== 'noshow') || !within(appt.day, range.from, range.to)) continue
    if (compareYmd(addDays(appt.day, KEEP_NEAR), mem.end) > 0) continue
    const person = mem.byChart.get(appt.chart.trim())
    const kept = person !== undefined && seenIn(person, addDays(appt.day, -KEEP_NEAR), addDays(appt.day, KEEP_NEAR))
    const before = person?.days.filter((day) => compareYmd(day.d, appt.day) < 0).at(-1)
    const doc = before?.doc ?? null
    const counts = [set.all, ...(doc === null ? [] : [cell(set.byDoc, docKey(doc), blank)])]
    counts.push(...(before?.groups ?? []).map((group) => cell(set.byGrp, group, blank)))
    for (const c of counts) {
      c.n++
      if (kept) c.kept++
    }
  }
  return set
}

function comeBackOf(input: BoardComputeInput, mem: Mem, range: DateRange): ComeBackCounts {
  const out: ComeBackCounts = { n7: 0, k7: 0, n14: 0, k14: 0, n30: 0, k30: 0 }
  for (const appt of input.appts) {
    if (appt.state !== 'noshow' || !within(appt.day, range.from, range.to)) continue
    const person = mem.byChart.get(appt.chart.trim())
    for (const days of NEAR) {
      const until = addDays(appt.day, days)
      if (compareYmd(until, mem.end) > 0) continue
      const back = person !== undefined && seenIn(person, addDays(appt.day, 1), until)
      out[`n${days}`]++
      if (back) out[`k${days}`]++
    }
  }
  return out
}

// ── 묶음 ─────────────────────────────────────────────────

/** 견줄 기간이 떨어진 덩어리에 있으면 그 덩어리 끝까지만 본다 — 그 뒤 안 받은 날에 온 것을 '안 왔음'으로 세지 않게 */
function memoryUntil(input: BoardComputeInput, mem: Mem, prev: DateRange | null): Mem {
  const run = prev === null ? null : knownRun(input, prev)
  return run === null || compareYmd(run.to, input.rows.to) >= 0 ? mem : memoryOf({ ...input, rows: { ...input.rows, to: run.to } })
}

export function computeRetention(input: BoardComputeInput): RetentionTotals | null {
  const mem = memoryOf(input)
  const { range, prev } = input
  const before = memoryUntil(input, mem, prev)
  const months = monthsOf(range, mem.end)
  return {
    fresh: { cur: freshOf(mem, range), prev: prev === null ? null : freshOf(before, prev) },
    again: { cur: againOf(mem, range), prev: prev === null ? null : againOf(before, prev) },
    gaps: gapsOf(mem, range),
    dropoff: dropoffOf(range, mem),
    follow: Object.fromEntries(months.map((month) => [month, followOf(mem, month)])),
    fates: { cur: fatesOf(mem, range), prev: prev === null ? null : fatesOf(before, prev) },
    flow: Object.fromEntries(months.map((month) => [month, flowOf(mem, month)])),
    cohort: Object.fromEntries(months.map((month) => [month, cohortOf(mem, month)])),
    lost: lostOf(mem, range),
    keep: { cur: keepOf(input, mem, range), prev: prev === null ? null : keepOf(input, before, prev) },
    comeBack: { cur: comeBackOf(input, mem, range), prev: prev === null ? null : comeBackOf(input, before, prev) },
    freshWd: { cur: freshWdOf(mem, range), prev: prev === null ? null : freshWdOf(before, prev) },
  }
}


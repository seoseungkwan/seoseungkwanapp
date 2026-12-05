import { addDays, compareYmd, diffDays } from '@/lib/analytics/dates'
import { groupMatches } from '@/lib/analytics/groupMatch'
import type { RxGroupDef } from '@/types/analysis'
import type { DateRange } from '@/types/dates'
import { BODY_PARTS, bodyPartOf, dxCode, type BodyPartId } from './bodyParts'
import { docKey } from './docKey'
import type { BoardComputeInput } from './input'

// 진료·처방 탭 합계 셈(spec stats-board design.md §3 · §7 · AC-10014.3~5, 환자 자료 구역 — Worker 안에서만).
// 도우미 답(접수 줄 · 진료 줄 · 접수 원장님 · 진료비 · 상병)을 환자·날로 묶어 처방별 한눈에(cRX) · 진료만 온 비율(46) ·
// 함께 받은 치료(44) · 치료 넘어감(47) · 상병 부위(48 · 49) 합계만 낸다. 차트번호 · 환자별 날짜 줄은 내지 않는다.
// 줄 열쇠 = 묶음 열쇠(groupKey) 또는 'code:' + 대문자 코드(묶음에 든 코드만), 원장님 열쇠 = docKey('d:' + 접수 원장님 코드, AC-10026.1),
// 짝 열쇠 = '묶음>묶음'. 기타 상병 코드는 환자 5명 이상만 10개까지 싣고 나머지는 수만 남긴다

/** 묶음 · 코드 줄 하나. 재진 = 내원 − 신환 첫 내원, 7·14·30일 · 1회 = 무리(cohort 기간 그 처방 신환) 기준 */
export type RxLineTotals = {
  patients: number
  newPatients: number
  visits: number
  returning: number
  prevVisits: number | null // 비교 기간 내원(불러온 범위 밖이면 null)
  cohort: number
  back7: number
  back14: number
  back30: number
  once: number
}
/** base = 기준 묶음 수, pairs['a>b'] = 그 가운데 b도 받은(47은 다음 내원에 새로 받은) 수 */
export type RxPairs = { base: Record<string, number>; pairs: Record<string, number> }
export type DxPart = { part: BodyPartId; patients: number; amount: number; visits: number; groups: Record<string, number> }
export type DxOther = { codes: { code: string; patients: number }[]; restCodes: number; restPatients: number }
export type DxTotals = { parts: DxPart[]; other: DxOther }
export type RxSet = {
  lines: Record<string, RxLineTotals>
  plain: { visits: number; plain: number } // 46: 내원 · 치료 묶음 없는 내원
  together: RxPairs // 44: 같은 날 함께 받은 묶음
  flow: RxPairs // 47: 신환 첫 내원 묶음 → 다음 내원의 다른 묶음
  dx: DxTotals | null // 48 · 49(상병 줄 없는 답이면 null)
}
export type RxTotals = { cohort: DateRange | null; all: RxSet; byDoc: Record<string, RxSet> }

export const DX_TOP = 10
export const DX_MIN_PATIENTS = 5
const WINDOW = 30

type Day = {
  chart: string
  d: string // YYYY-MM-DD
  isNew: boolean
  doc: string | null
  codes: Set<string>
  hits: boolean[] // 묶음마다
  lineKeys: string[] // 이날 받은 줄 열쇠(묶음 · 코드)
  pay: number
  dx: string | null // 주상병(대문자 · 점 없음)
}

const dash = (ymd: string) => `${ymd.slice(0, 4)}-${ymd.slice(4, 6)}-${ymd.slice(6, 8)}`
const inRange = (d: string, range: DateRange) => compareYmd(d, range.from) >= 0 && compareYmd(d, range.to) <= 0
const earlier = (a: string, b: string) => (compareYmd(a, b) <= 0 ? a : b)
const later = (a: string, b: string) => (compareYmd(a, b) >= 0 ? a : b)
const bump = (record: Record<string, number>, key: string, by = 1) => {
  record[key] = (record[key] ?? 0) + by
}

// 같은 열쇠는 앞 묶음만(통계 탭 · doctorRx와 같은 규칙)
function uniqueDefs(groups: readonly RxGroupDef[]): RxGroupDef[] {
  const seen = new Set<string>()
  return groups.filter((def) => (seen.has(def.id) ? false : (seen.add(def.id), true)))
}

// 30일 넘게 지켜본 신환 무리 기간: 기간 끝과 (끝 날 − 30일) 가운데 앞 날까지. 그날이 기간 첫날보다 앞이면 같은 길이만큼 앞으로 옮긴다
function cohortSpan(range: DateRange, end: string, dataFrom: string): DateRange | null {
  const last = addDays(end, -WINDOW)
  const to = earlier(range.to, last)
  const from = compareYmd(to, range.from) >= 0 ? range.from : addDays(to, -diffDays(range.from, range.to))
  const clipped = { from: later(from, dataFrom), to }
  return compareYmd(clipped.from, clipped.to) <= 0 ? clipped : null
}

function buildDays(input: BoardComputeInput, defs: readonly RxGroupDef[]): Map<string, Day> {
  const { rows } = input
  const days = new Map<string, Day>()
  const markNew = rows.v >= 5
  const dayOf = (chart: string, ymd: string): Day => {
    const key = `${chart}\u0000${ymd}`
    let day = days.get(key)
    if (day === undefined) {
      day = { chart, d: dash(ymd), isNew: false, doc: null, codes: new Set(), hits: [], lineKeys: [], pay: 0, dx: null }
      days.set(key, day)
    }
    return day
  }
  for (const [chart, ymd, , first, , newMark = 0] of rows.patientDays) {
    const day = dayOf(chart.trim(), ymd)
    if (markNew ? newMark > 0 : first === ymd) day.isNew = true
  }
  const extra = rows.extra
  for (const [chart, ymd, , , doc] of extra?.visits ?? []) {
    if (chart === null) continue
    const day = dayOf(chart.trim(), ymd)
    if (doc !== null && (day.doc === null || doc < day.doc)) day.doc = doc
  }
  for (const [chart, ymd, code, first] of rows.rows) {
    const day = dayOf(chart.trim(), ymd)
    day.codes.add(code.trim().toUpperCase())
    if (!markNew && first === ymd) day.isNew = true
  }
  for (const [chart, ymd, amount] of extra?.pays ?? []) {
    const day = days.get(`${chart.trim()}\u0000${ymd}`)
    if (day !== undefined) day.pay += amount
  }
  for (const [chart, ymd, code, main] of extra?.dx ?? []) {
    if (main !== 1) continue
    const day = days.get(`${chart.trim()}\u0000${ymd}`)
    if (day !== undefined && day.dx === null) day.dx = dxCode(code)
  }
  const groupCodes = new Set(defs.flatMap((def) => def.codes.map((code) => code.trim().toUpperCase())))
  for (const day of days.values()) {
    const codes = [...day.codes]
    day.hits = defs.map((def) => codes.length > 0 && groupMatches(def, codes))
    day.lineKeys = [...defs.flatMap((def, g) => (day.hits[g] ? [def.id] : [])), ...codes.filter((code) => groupCodes.has(code)).map((code) => `code:${code}`)]
  }
  return days
}

type Ctx = {
  range: DateRange
  prev: DateRange | null // 불러온 범위 안일 때만
  cohort: DateRange | null
  end: string
  defs: readonly RxGroupDef[]
  lineKeys: readonly string[]
  timeline: ReadonlyMap<string, Day[]> // 환자 → 날 차례
  hasDx: boolean
}

const emptyLine = (prev: boolean): RxLineTotals => ({
  patients: 0,
  newPatients: 0,
  visits: 0,
  returning: 0,
  prevVisits: prev ? 0 : null,
  cohort: 0,
  back7: 0,
  back14: 0,
  back30: 0,
  once: 0,
})

// 그 환자가 d 뒤에 그 줄을 다시 받은 첫 날(끝 날까지)
function nextWith(timeline: readonly Day[], d: string, key: string, end: string): string | null {
  for (const day of timeline) {
    if (compareYmd(day.d, d) <= 0) continue
    if (compareYmd(day.d, end) > 0) return null
    if (day.lineKeys.includes(key)) return day.d
  }
  return null
}

function nextVisit(timeline: readonly Day[], d: string): Day | null {
  return timeline.find((day) => compareYmd(day.d, d) > 0) ?? null
}

function dxTotals(period: readonly Day[], defs: readonly RxGroupDef[]): DxTotals {
  const parts = new Map<BodyPartId, DxPart>(BODY_PARTS.map((part) => [part.id, { part: part.id, patients: 0, amount: 0, visits: 0, groups: {} }]))
  // 환자마다 부위별 날 수 · 첫 날, 주상병 있는 날 진료비 합
  const people = new Map<string, { count: Map<BodyPartId, number>; first: Map<BodyPartId, string>; amount: number }>()
  const otherCodes = new Map<string, Set<string>>()
  for (const day of period) {
    if (day.dx === null) continue
    const id = bodyPartOf(day.dx)
    const part = parts.get(id)!
    part.visits++
    defs.forEach((def, g) => {
      if (day.hits[g]) bump(part.groups, def.id)
    })
    let person = people.get(day.chart)
    if (person === undefined) {
      person = { count: new Map(), first: new Map(), amount: 0 }
      people.set(day.chart, person)
    }
    person.count.set(id, (person.count.get(id) ?? 0) + 1)
    const seen = person.first.get(id)
    if (seen === undefined || compareYmd(day.d, seen) < 0) person.first.set(id, day.d)
    person.amount += day.pay
    if (id === 'other') {
      const charts = otherCodes.get(day.dx) ?? new Set<string>()
      charts.add(day.chart)
      otherCodes.set(day.dx, charts)
    }
  }
  const order = new Map(BODY_PARTS.map((part, i) => [part.id, i]))
  for (const person of people.values()) {
    // 가장 많이 온 부위, 같으면 먼저 온 부위, 그래도 같으면 표 차례
    const [best] = [...person.count].sort(
      ([a, na], [b, nb]) => nb - na || compareYmd(person.first.get(a)!, person.first.get(b)!) || order.get(a)! - order.get(b)!,
    )
    const part = parts.get(best![0])!
    part.patients++
    part.amount += person.amount
  }
  const ranked = [...otherCodes]
    .map(([code, charts]) => ({ code, charts }))
    .sort((a, b) => b.charts.size - a.charts.size || (a.code < b.code ? -1 : a.code > b.code ? 1 : 0))
  const shown = ranked.filter((item) => item.charts.size >= DX_MIN_PATIENTS).slice(0, DX_TOP)
  const rest = ranked.filter((item) => !shown.includes(item))
  const restCharts = new Set(rest.flatMap((item) => [...item.charts]))
  return {
    parts: BODY_PARTS.map((part) => parts.get(part.id)!),
    other: { codes: shown.map((item) => ({ code: item.code, patients: item.charts.size })), restCodes: rest.length, restPatients: restCharts.size },
  }
}

function rxSet(days: readonly Day[], ctx: Ctx): RxSet {
  const { range, prev, cohort, end, defs } = ctx
  const lines: Record<string, RxLineTotals> = {}
  for (const key of ctx.lineKeys) lines[key] = emptyLine(prev !== null)
  const patients = new Map<string, Set<string>>()
  const newPatients = new Map<string, Set<string>>()
  const cohortSeen = new Map<string, Set<string>>()
  const addTo = (map: Map<string, Set<string>>, key: string, chart: string) => {
    const set = map.get(key) ?? new Set<string>()
    set.add(chart)
    map.set(key, set)
  }
  const plain = { visits: 0, plain: 0 }
  const together: RxPairs = { base: {}, pairs: {} }
  const flow: RxPairs = { base: {}, pairs: {} }
  const period: Day[] = []

  for (const day of [...days].sort((a, b) => compareYmd(a.d, b.d))) {
    if (prev !== null && inRange(day.d, prev)) for (const key of day.lineKeys) lines[key]!.prevVisits!++
    // 무리: 그 줄의 신환 날(무리 기간 안) → 다시 받은 첫 날까지 간격
    if (cohort !== null && day.isNew && inRange(day.d, cohort)) {
      const timeline = ctx.timeline.get(day.chart) ?? []
      for (const key of day.lineKeys) {
        const seen = cohortSeen.get(key)
        if (seen?.has(day.chart)) continue
        addTo(cohortSeen, key, day.chart)
        const line = lines[key]!
        line.cohort++
        const next = nextWith(timeline, day.d, key, end)
        if (next === null) {
          line.once++
          continue
        }
        const gap = diffDays(day.d, next)
        if (gap <= 7) line.back7++
        if (gap <= 14) line.back14++
        if (gap <= WINDOW) line.back30++
      }
    }
    if (!inRange(day.d, range)) continue
    period.push(day)
    plain.visits++
    if (!day.hits.some(Boolean)) plain.plain++
    for (const key of day.lineKeys) {
      const line = lines[key]!
      line.visits++
      addTo(patients, key, day.chart)
      if (day.isNew) {
        addTo(newPatients, key, day.chart)
      } else line.returning++
    }
    defs.forEach((def, g) => {
      if (!day.hits[g]) return
      bump(together.base, def.id)
      defs.forEach((other, k) => {
        if (k !== g && day.hits[k]) bump(together.pairs, `${def.id}>${other.id}`)
      })
    })
    if (day.isNew && day.hits.some(Boolean)) {
      const next = nextVisit(ctx.timeline.get(day.chart) ?? [], day.d)
      defs.forEach((def, g) => {
        if (!day.hits[g]) return
        bump(flow.base, def.id)
        if (next === null) return
        defs.forEach((other, k) => {
          if (next.hits[k] && !day.hits[k]) bump(flow.pairs, `${def.id}>${other.id}`)
        })
      })
    }
  }
  for (const key of ctx.lineKeys) {
    lines[key]!.patients = patients.get(key)?.size ?? 0
    lines[key]!.newPatients = newPatients.get(key)?.size ?? 0
  }
  return { lines, plain, together, flow, dx: ctx.hasDx ? dxTotals(period, defs) : null }
}

export function computeRx(input: BoardComputeInput): RxTotals | null {
  const { rows, range } = input
  const defs = uniqueDefs(input.groups)
  const days = buildDays(input, defs)
  const dataFrom = rows.from
  const end = earlier(rows.to, addDays(input.today, -1))
  const prev = input.prev !== null && compareYmd(input.prev.from, rows.from) >= 0 && compareYmd(input.prev.to, rows.to) <= 0 ? input.prev : null
  const cohort = cohortSpan(range, end, dataFrom)

  const timeline = new Map<string, Day[]>()
  for (const day of days.values()) {
    const list = timeline.get(day.chart) ?? []
    list.push(day)
    timeline.set(day.chart, list)
  }
  for (const list of timeline.values()) list.sort((a, b) => compareYmd(a.d, b.d))

  const lineKeys = [...new Set([...defs.map((def) => def.id), ...[...days.values()].flatMap((day) => day.lineKeys)])]
  const ctx: Ctx = { range, prev, cohort, end, defs, lineKeys, timeline, hasDx: rows.extra?.dx !== undefined }
  const all = [...days.values()]
  const doctors = [...new Set(all.flatMap((day) => (day.doc !== null && inRange(day.d, range) ? [day.doc] : [])))].sort()
  const byDoc: Record<string, RxSet> = {}
  for (const doc of doctors) byDoc[docKey(doc)] = rxSet(all.filter((day) => day.doc === doc), ctx)
  return { cohort, all: rxSet(all, ctx), byDoc }
}

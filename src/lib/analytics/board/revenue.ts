import { addMonths, compareYmd, diffDays, monthOf, weekStartOf, weekdayOf } from '@/lib/analytics/dates'
import { groupMatches } from '@/lib/analytics/groupMatch'
import type { DateRange } from '@/types/dates'
import { docKey } from './docKey'
import type { BoardComputeInput } from './input'

// 매출 탭 합계 셈(spec stats-board design.md §3 · REQ-10011, 환자 자료 구역 — Worker 안에서만).
// 도우미 답의 환자·날 진료비(pays) · 비급여(nonPays, v7) · 접수 줄(visits: 시각 · 진료의) · 진료 줄(rows: 처방 코드)로
// 처방 · 원장님으로 나눌 수 있는 매출 숫자를 센다(1 · 5 · 2 · 8 · 74 · 14 · 13 · 7의 Worker 몫). 금액은 원 단위 정수 그대로 더한다.
// - 내원 = 접수 줄 수. 원장님은 그 환자 그날 접수 줄의 null 아닌 가장 작은 진료의 코드(doctorStats · room-rx AC-9901.1과 같은 규칙)이고,
//   원장님 내원은 그 원장님 접수 줄 수다. 처방(묶음 · 코드)은 그 처방이 든 환자·날(groupMatches 규칙)의 진료비 · 접수 줄이다
// - 진료한 날 = 그 범위 접수 줄이 있는 날. 수납만 있는 날(접수 없음)의 진료비는 매출 합 · 요일 · 추이에는 들고 시간대 · 구간 · 구성에는 없다
// 합계만 낸다: 숫자 · 묶음 열쇠 · 'code:' 코드 · 원장님 열쇠('d:' + 코드, AC-10026.1) · 'M/D' · 'YYYY-MM' 글. 차트번호 · 환자별 날짜 줄은 내지 않는다.
// 금액 줄(pays)이 없는 답(도우미 0.11.0 전)이면 null — 그 카드는 '도우미를 업데이트하면 보여요'

/** 1회 진료비 구간 경계: 1만 미만 · 1~3만 · 3~10만 · 10만 넘게(10만은 3~10만) */
export const REVENUE_BAND_EDGES = [10_000, 30_000] as const
const BAND_TOP = 100_000
/** 매출 쏠림의 위 몫(%) */
export const SPREAD_SHARES = [10, 20, 50] as const
/** 구성(7)에서 어느 묶음에도 들지 않은 내원의 열쇠 */
export const MIX_NONE = 'none'

export type TrendUnit = 'day' | 'week' | 'month'
/** 앞 기간(BoardComputeInput.prev) 값. 불러온 줄이 앞 기간을 다 덮지 않으면 null */
export type RevenuePrev = { rev: number; visits: number; days: number; wdDays: number[] }
/** 처방 · 원장님 한 갈래의 합. wd* = 요일(월~일) 일곱 칸, hourRev = 첫 접수 시(0~23) 스물네 칸, trend = labels 칸마다 매출 */
export type RevenueScope = {
  rev: number
  visits: number
  days: number
  wdDays: number[]
  wdRev: number[]
  wdVisits: number[]
  hourRev: number[]
  trend: number[]
  prev: RevenuePrev | null
}
/** 구성(7): 묶음 열쇠(첫 번째로 맞는 묶음, 없으면 none) → [내원(접수 있는 환자·날), 매출] */
export type RevenueMix = Record<string, [visits: number, rev: number]>
/** 전체 · 원장님 갈래: 구간(14) · 비급여 합(v7, 없으면 null) · 구성(7)이 더 있다 */
export type RevenueMain = RevenueScope & {
  bands: { counts: number[]; amounts: number[] } // counts = 구간마다 환자·날 수(칸 이름 'visits'는 환자 줄처럼 보여 바꿈, AC-10026.2)
  nonPay: number | null
  mix: RevenueMix
  prevMix: RevenueMix | null
}
export type RevenueTotals = {
  unit: TrendUnit
  labels: string[] // 하루 · 주 = 'M/D'(주는 월요일, 기간 첫 칸은 첫날), 달 = 'YYYY-MM'
  all: RevenueMain
  byRx: Record<string, RevenueScope> // 묶음 열쇠 · 'code:' + 대문자 코드(묶음에 든 코드만)
  byDoc: Record<string, RevenueMain> // 원장님 코드
  byDocRx: Record<string, Record<string, RevenueScope>> // 원장님 코드 → 묶음 열쇠(코드는 나누지 않는다)
  spread: { patients: number; total: number; top: number[] } | null // 13: 환자 수 · 매출 합 · 위 10 · 20 · 50% 환자가 낸 매출
}

const DAY_UNIT_MAX = 31
const WEEK_UNIT_MAX = 92
const WEEKDAYS = 7
const HOURS = 24

type Side = 'now' | 'prev'
// 환자·날 하나(Worker 메모리에만). lines = 차트번호 있는 접수 줄 수, docs = 진료의마다 그 줄 수
type PatientDay = { chart: string; d: string; lines: number; docs: Map<string, number>; doc: string | null; hour: number | null; codes: string[]; pay: number; nonPay: number }

const zeros = (n: number) => Array.from({ length: n }, () => 0)
const dashed = (day: string) => `${day.slice(0, 4)}-${day.slice(4, 6)}-${day.slice(6, 8)}`
const inside = (d: string, range: DateRange) => compareYmd(d, range.from) >= 0 && compareYmd(d, range.to) <= 0
const shortDay = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`
const later = (a: string, b: string) => (compareYmd(a, b) >= 0 ? a : b)

function trendSlots(range: DateRange): { unit: TrendUnit; labels: string[]; slotOf(d: string): number } {
  const length = diffDays(range.from, range.to) + 1
  if (length <= DAY_UNIT_MAX) {
    const labels = Array.from({ length }, (_, i) => {
      const d = new Date(`${range.from}T00:00:00Z`)
      d.setUTCDate(d.getUTCDate() + i)
      return shortDay(d.toISOString().slice(0, 10))
    })
    return { unit: 'day', labels, slotOf: (d) => diffDays(range.from, d) }
  }
  if (length <= WEEK_UNIT_MAX) {
    const first = weekStartOf(range.from)
    const count = Math.floor(diffDays(first, weekStartOf(range.to)) / 7) + 1
    const labels = Array.from({ length: count }, (_, i) => {
      const d = new Date(`${first}T00:00:00Z`)
      d.setUTCDate(d.getUTCDate() + i * 7)
      return shortDay(later(d.toISOString().slice(0, 10), range.from))
    })
    return { unit: 'week', labels, slotOf: (d) => Math.floor(diffDays(first, weekStartOf(d)) / 7) }
  }
  const firstMonth = monthOf(range.from)
  const labels: string[] = []
  for (let month = firstMonth; compareYmd(month, monthOf(range.to)) <= 0; month = addMonths(month, 1)) labels.push(month)
  return { unit: 'month', labels, slotOf: (d) => labels.indexOf(monthOf(d)) }
}

// 한 갈래를 세는 통: 날 모음은 Set으로 두고 끝에 요일 칸으로 바꾼다
class Tally {
  rev = 0
  visits = 0
  readonly dayset = new Set<string>()
  readonly wdRev = zeros(WEEKDAYS)
  readonly wdVisits = zeros(WEEKDAYS)
  readonly hourRev = zeros(HOURS)
  readonly trend: number[]
  readonly prev = { rev: 0, visits: 0, dayset: new Set<string>() }
  constructor(slots: number) {
    this.trend = zeros(slots)
  }
  money(side: Side, d: string, amount: number, hour: number | null, slot: number): void {
    if (side === 'prev') {
      this.prev.rev += amount
      return
    }
    this.rev += amount
    this.wdRev[weekdayOf(d) - 1] += amount
    if (hour !== null) this.hourRev[hour] += amount
    if (slot >= 0 && slot < this.trend.length) this.trend[slot] += amount
  }
  visit(side: Side, d: string, count: number): void {
    if (count <= 0) return
    if (side === 'prev') {
      this.prev.visits += count
      this.prev.dayset.add(d)
      return
    }
    this.visits += count
    this.dayset.add(d)
    this.wdVisits[weekdayOf(d) - 1] += count
  }
  scope(withPrev: boolean): RevenueScope {
    return {
      rev: this.rev,
      visits: this.visits,
      days: this.dayset.size,
      wdDays: weekdayCount(this.dayset),
      wdRev: [...this.wdRev],
      wdVisits: [...this.wdVisits],
      hourRev: [...this.hourRev],
      trend: [...this.trend],
      prev: withPrev ? { rev: this.prev.rev, visits: this.prev.visits, days: this.prev.dayset.size, wdDays: weekdayCount(this.prev.dayset) } : null,
    }
  }
}

function weekdayCount(days: ReadonlySet<string>): number[] {
  const counts = zeros(WEEKDAYS)
  for (const d of days) counts[weekdayOf(d) - 1] += 1
  return counts
}

function bandOf(amount: number): number {
  if (amount < REVENUE_BAND_EDGES[0]) return 0
  if (amount < REVENUE_BAND_EDGES[1]) return 1
  return amount <= BAND_TOP ? 2 : 3
}

// 전체 · 원장님 갈래의 덧붙임: 구간 · 비급여 · 구성
class MainTally extends Tally {
  readonly bandVisits = zeros(4)
  readonly bandAmounts = zeros(4)
  nonPay = 0
  readonly mix: RevenueMix = {}
  readonly prevMix: RevenueMix = {}
  extra(side: Side, day: PatientDay, mixKey: string): void {
    if (side === 'now') this.nonPay += day.nonPay
    if (day.lines === 0) return
    const mix = side === 'now' ? this.mix : this.prevMix
    const cell = mix[mixKey] ?? (mix[mixKey] = [0, 0])
    cell[0] += 1
    cell[1] += day.pay
    if (side === 'now') {
      const band = bandOf(day.pay)
      this.bandVisits[band] += 1
      this.bandAmounts[band] += day.pay
    }
  }
  main(withPrev: boolean, hasNonPay: boolean): RevenueMain {
    return {
      ...this.scope(withPrev),
      bands: { counts: [...this.bandVisits], amounts: [...this.bandAmounts] },
      nonPay: hasNonPay ? this.nonPay : null,
      mix: this.mix,
      prevMix: withPrev ? this.prevMix : null,
    }
  }
}

const codeKey = (code: string) => `code:${code.toUpperCase()}`

export function computeRevenue(input: BoardComputeInput): RevenueTotals | null {
  const { rows: data, range, groups } = input
  const extra = data.extra
  if (extra?.pays === undefined) return null
  const prevRange = input.prev !== null && compareYmd(data.from, input.prev.from) <= 0 && compareYmd(data.to, input.prev.to) >= 0 ? input.prev : null
  const sideOf = (d: string): Side | null => (inside(d, range) ? 'now' : prevRange !== null && inside(d, prevRange) ? 'prev' : null)
  const { unit, labels, slotOf } = trendSlots(range)
  const slots = labels.length

  const dates = new Map<string, string>()
  const dateOf = (day: string) => {
    let d = dates.get(day)
    if (d === undefined) {
      d = dashed(day)
      dates.set(day, d)
    }
    return d
  }
  const patientDays = new Map<string, PatientDay>()
  const dayOf = (chart: string, d: string): PatientDay => {
    const person = chart.trim()
    const key = `${person}|${d}`
    let found = patientDays.get(key)
    if (found === undefined) {
      found = { chart: person, d, lines: 0, docs: new Map(), doc: null, hour: null, codes: [], pay: 0, nonPay: 0 }
      patientDays.set(key, found)
    }
    return found
  }

  const all = new MainTally(slots)
  const docs = new Map<string, MainTally>()
  const docTally = (code: string) => {
    let tally = docs.get(code)
    if (tally === undefined) {
      tally = new MainTally(slots)
      docs.set(code, tally)
    }
    return tally
  }

  // 접수 줄: 전체 · 원장님 내원과 진료한 날, 환자·날의 첫 접수 시 · 원장님
  for (const [chart, day, time, , doc] of extra.visits) {
    const d = dateOf(day)
    const side = sideOf(d)
    if (side === null) continue
    all.visit(side, d, 1)
    if (doc !== null) docTally(doc).visit(side, d, 1)
    if (chart === null) continue
    const patientDay = dayOf(chart, d)
    patientDay.lines += 1
    if (doc !== null) {
      patientDay.docs.set(doc, (patientDay.docs.get(doc) ?? 0) + 1)
      if (patientDay.doc === null || doc < patientDay.doc) patientDay.doc = doc
    }
    const hour = time === null ? null : Number(time.slice(0, 2))
    if (hour !== null && hour >= 0 && hour < HOURS && (patientDay.hour === null || hour < patientDay.hour)) patientDay.hour = hour
  }
  for (const [chart, day, code] of data.rows) {
    const d = dateOf(day)
    if (sideOf(d) !== null) dayOf(chart, d).codes.push(code)
  }
  for (const [chart, day, amount] of extra.pays) {
    const d = dateOf(day)
    if (sideOf(d) !== null) dayOf(chart, d).pay += amount
  }
  const hasNonPay = extra.nonPays !== undefined
  for (const [chart, day, amount] of extra.nonPays ?? []) {
    const d = dateOf(day)
    if (sideOf(d) !== null) dayOf(chart, d).nonPay += amount
  }

  // 묶음에 든 코드만 코드 갈래를 둔다(대문자로 견준다)
  const groupCodes = new Set(groups.flatMap((group) => group.codes.map((code) => code.toUpperCase())))
  const rx = new Map<string, Tally>()
  const rxTally = (key: string) => {
    let tally = rx.get(key)
    if (tally === undefined) {
      tally = new Tally(slots)
      rx.set(key, tally)
    }
    return tally
  }
  const docRx = new Map<string, Map<string, Tally>>()
  const docRxTally = (doc: string, key: string) => {
    let byKey = docRx.get(doc)
    if (byKey === undefined) {
      byKey = new Map()
      docRx.set(doc, byKey)
    }
    let tally = byKey.get(key)
    if (tally === undefined) {
      tally = new Tally(slots)
      byKey.set(key, tally)
    }
    return tally
  }
  const perPatient = new Map<string, number>()

  for (const day of patientDays.values()) {
    const side = sideOf(day.d)
    if (side === null) continue
    const slot = side === 'now' ? slotOf(day.d) : -1
    const matched = groups.filter((group) => groupMatches(group, day.codes)).map((group) => group.id)
    const mixKey = matched[0] ?? MIX_NONE

    all.money(side, day.d, day.pay, day.hour, slot)
    all.extra(side, day, mixKey)
    if (day.doc !== null) {
      const tally = docTally(day.doc)
      tally.money(side, day.d, day.pay, day.hour, slot)
      tally.extra(side, day, mixKey)
    }
    const codes = new Set(day.codes.map((code) => code.toUpperCase()).filter((code) => groupCodes.has(code)))
    for (const key of [...matched, ...[...codes].map(codeKey)]) {
      const tally = rxTally(key)
      tally.money(side, day.d, day.pay, day.hour, slot)
      tally.visit(side, day.d, day.lines)
    }
    if (day.doc !== null) {
      const docLines = day.docs.get(day.doc) ?? 0
      for (const key of matched) {
        const tally = docRxTally(day.doc, key)
        tally.money(side, day.d, day.pay, day.hour, slot)
        tally.visit(side, day.d, docLines)
      }
    }
    if (side === 'now') perPatient.set(day.chart, (perPatient.get(day.chart) ?? 0) + day.pay)
  }

  const withPrev = prevRange !== null
  return {
    unit,
    labels,
    all: all.main(withPrev, hasNonPay),
    byRx: Object.fromEntries([...rx].map(([key, tally]) => [key, tally.scope(withPrev)])),
    byDoc: Object.fromEntries([...docs].map(([doc, tally]) => [docKey(doc), tally.main(withPrev, hasNonPay)])),
    byDocRx: Object.fromEntries([...docRx].map(([doc, byKey]) => [docKey(doc), Object.fromEntries([...byKey].map(([key, tally]) => [key, tally.scope(withPrev)]))])),
    spread: spreadOf([...perPatient.values()]),
  }
}

// 13: 환자를 기간 진료비 합 순으로 세워 위 10 · 20 · 50%(사람 수 올림)가 낸 매출
function spreadOf(amounts: number[]): RevenueTotals['spread'] {
  if (amounts.length === 0) return null
  const sorted = [...amounts].sort((a, b) => b - a)
  const total = sorted.reduce((sum, amount) => sum + amount, 0)
  const top = SPREAD_SHARES.map((share) => sorted.slice(0, Math.ceil((sorted.length * share) / 100)).reduce((sum, amount) => sum + amount, 0))
  return { patients: sorted.length, total, top }
}

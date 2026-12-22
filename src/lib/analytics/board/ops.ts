import { diffDays, isYmd, weekdayOf } from '@/lib/analytics/dates'
import { groupMatches } from '@/lib/analytics/groupMatch'
import type { RxGroupDef } from '@/types/analysis'
import type { DateRange } from '@/types/dates'
import type { StatsRowsData } from '@/workers/stats/helperData'
import { docKey } from './docKey'
import type { BoardAppt, BoardComputeInput } from './input'
import { NO_STAY_CODES, stayTotals, type StayTotals } from './stays'

// 운영·예약 탭 합계 셈(spec stats-board REQ-10016 · design.md §3, 환자 자료 구역 — Worker 'board' 일).
// 접수 줄(차트번호 · 시각 · 원장님)과 예약 탭 예약을 합계로만 바꾼다. 답에는 차트번호 · 날짜 글이 없다:
// - 접수: 요일(1=월 … 7=일)마다 건수와 [요일, 10분 칸(0~143), 건] · [요일, 시(8~20시로 접음), 건] 칸(건 있는 칸만)
// - 예약: 내원 건 · 그날 그 환자 예약이 있던 건 · 안 온 예약 · 놓친 매출(원) · 미리 잡은 날수 다섯 칸
// 시 칸은 시간대별 접수(visitHours)와 같은 규칙(HHmm 앞 두 자리, 8시 전은 8시 · 20시 뒤는 20시)이고 '문 연 날'도 같다(시각 있는 접수가 있던 날)
// - 머문 시간(new-stay AC-10906.1): 네 칸 뒤 stays · prevStays — 셈은 stays.ts(도우미 v8 답이 아니면 null)

/** 원장님 · 전체 접수: 10분 칸까지(진료시간 밖 접수 75 · 시간대별 접수 70) */
export type OpsMinCount = { n: number; wd: number[]; mn: number[][] }
/** 처방 · 원장님×처방 접수: 시 칸까지(70 거르기 · 69 거르기) */
export type OpsCount = { n: number; wd: number[]; hr: number[][] }
export type OpsVisits = {
  open: number[] // 요일마다 문 연 날 수
  all: OpsMinCount
  byDoc: Record<string, OpsMinCount>
  byRx: Record<string, OpsCount> // 묶음 열쇠(늘) · 'code:' + 코드(묶음 코드 + 접수 많은 위 30개)
  byDocRx: Record<string, Record<string, OpsCount>> // 건 있는 칸만
}
/** 비교 기간: 같은 셈, 처방 칸은 건만(열쇠는 보는 기간과 같다) */
export type OpsPrevVisits = {
  open: number[]
  all: OpsMinCount
  byDoc: Record<string, OpsMinCount>
  byRx: Record<string, number>
  byDocRx: Record<string, Record<string, number>>
}
export type OpsAppts = {
  visits: number // 내원 건(환자·날 접수 수의 합)
  booked: number // 그중 그날 그 환자 예약(취소 아님)이 있던 건
  noshow: number // 안 온 예약 건
  lost: number | null // 놓친 매출(원). 진료비 줄이 없는 도우미 답이면 null
  lead: number[] // 미리 잡은 날수 다섯 칸(LEAD_NAMES)
}
/**
 * 접수 합계 칸 이름은 arrivals · prevArrivals('visits' 객체 칸은 환자 줄처럼 보여 바꿈, AC-10026.2 — 'visits'는 숫자 칸에만).
 * stays · prevStays(환자가 머문 시간, new-stay AC-10906.1)는 새 판이 늘 쓰고 옛 저장 줄에는 없다
 */
export type OpsTotals = {
  arrivals: OpsVisits | null
  prevArrivals: OpsPrevVisits | null
  appts: OpsAppts | null
  prevAppts: OpsAppts | null
  stays?: StayTotals | null
  prevStays?: StayTotals | null
  uisRsv?: OpsUisRsv
}
/**
 * 의사랑 예약으로 셌을 때만 있는 칸(specs/uis-helper REQ-18119, 통계 Worker boardJob이 붙인다). months = 'YYYY-MM' → [예약, 안 옴](다 아는 달만) ·
 * next = 다음 예약을 셀 수 있는 날부터 온 신환과 그 가운데 다음 예약이 있는 분(셀 수 있는 날이 없으면 null)
 */
export type OpsUisRsv = { months: Record<string, [total: number, missed: number]>; next: { fresh: number; booked: number } | null }

/** 코드 나눔에 두는 접수 많은 코드 수(묶음 코드는 따로 늘 둔다) — 저장 몸 크기 */
export const OPS_TOP_CODES = 30
export const LEAD_NAMES = ['당일', '1일 전', '2–3일 전', '4–7일 전', '8일 넘게'] as const
export const OPS_FIRST_HOUR = 8
export const OPS_LAST_HOUR = 20
export const OPS_BINS = 144 // 하루 10분 칸 수

const RECEIPT_TIME = /^(\d{2})(\d{2})$/

const dashed = (day: string) => `${day.slice(0, 4)}-${day.slice(4, 6)}-${day.slice(6, 8)}`
const plain = (ymd: string) => ymd.replaceAll('-', '')
const chartKey = (chart: string) => chart.trim().replace(/^0+/, '')
/** 환자·날 열쇠(앞 0을 없앤 차트번호 | YYYYMMDD) — 머문 시간 셈(stays.ts)도 같은 열쇠로 접수 줄 · 처방을 잇는다 */
export const dayKey = (chart: string, day: string) => `${chartKey(chart)}|${day}`
const codeKey = (code: string) => `code:${code.toUpperCase()}`
const week = () => [0, 0, 0, 0, 0, 0, 0]
const covers = (rows: StatsRowsData, range: DateRange) => rows.from <= range.from && range.to <= rows.to

/** 'HHmm' → 하루 분(모르면 null) */
function minuteOf(time: string | null): number | null {
  const m = time === null ? null : RECEIPT_TIME.exec(time)
  if (m === null) return null
  const h = Number(m[1])
  const min = Number(m[2])
  return h < 24 && min < 60 ? h * 60 + min : null
}

/** 원장님 열쇠 docKey(코드) — 빈 코드면 나누지 않는다. 숫자만 5자리 넘는 코드도 'd:' 앞말이 붙어 빼지 않는다(AC-10026.1) */
function docOf(doc: string | null): string | null {
  const code = doc?.trim() ?? ''
  return code === '' ? null : docKey(code)
}

type Line = { pd: string | null; day: string; w: number; minute: number | null; doc: string | null }

function linesIn(rows: StatsRowsData, range: DateRange): Line[] {
  const from = plain(range.from)
  const to = plain(range.to)
  const out: Line[] = []
  for (const [chart, day, time, , doc] of rows.extra?.visits ?? []) {
    if (day < from || day > to) continue
    out.push({ pd: chart === null ? null : dayKey(chart, day), day, w: weekdayOf(dashed(day)), minute: minuteOf(time), doc: docOf(doc) })
  }
  return out
}

/** 환자·날 → 그날 받은 처방 코드(대문자) */
export function codesByDay(rows: StatsRowsData): Map<string, string[]> {
  const out = new Map<string, Set<string>>()
  for (const [chart, day, code] of rows.rows) {
    const key = dayKey(chart, day)
    const set = out.get(key) ?? new Set<string>()
    set.add(code.toUpperCase())
    out.set(key, set)
  }
  return new Map([...out].map(([key, set]) => [key, [...set]]))
}

/** 코드 나눔에 둘 코드: 기간에 나온 묶음 코드 + 접수 많은 위 OPS_TOP_CODES개(같으면 코드 차례) */
function codeSet(lines: readonly Line[], codes: Map<string, string[]>, groups: readonly RxGroupDef[]): Set<string> {
  const count = new Map<string, number>()
  for (const line of lines) for (const code of (line.pd === null ? undefined : codes.get(line.pd)) ?? []) count.set(code, (count.get(code) ?? 0) + 1)
  const top = [...count]
    .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
    .slice(0, OPS_TOP_CODES)
    .map(([code]) => code)
  const grouped = groups.flatMap((group) => group.codes.map((code) => code.toUpperCase())).filter((code) => count.has(code))
  return new Set([...grouped, ...top])
}

/** 환자·날 → 그날 든 처방 열쇠(묶음 id · 'code:' 코드) */
function keysByDay(codes: Map<string, string[]>, groups: readonly RxGroupDef[], kept: Set<string>): Map<string, string[]> {
  const out = new Map<string, string[]>()
  for (const [pd, list] of codes) {
    const keys = groups.filter((group) => groupMatches(group, list)).map((group) => group.id)
    for (const code of list) if (kept.has(code)) keys.push(codeKey(code))
    if (keys.length > 0) out.set(pd, keys)
  }
  return out
}

/** [요일, 칸] → 건 지도를 차례 맞춘 세 칸 목록으로 */
function triples(cells: Map<number, number>, width: number): number[][] {
  return [...cells]
    .sort((a, b) => a[0] - b[0])
    .map(([cell, n]) => [Math.floor(cell / width) + 1, cell % width, n])
}

type MinTally = { n: number; wd: number[]; cells: Map<number, number> }
type HourTally = { n: number; wd: number[]; cells: Map<number, number> }
const tally = (): MinTally => ({ n: 0, wd: week(), cells: new Map() })
const HOUR_WIDTH = OPS_LAST_HOUR + 1 // 시 칸 = 요일 × 21 + 시

function addMin(t: MinTally, line: Line): void {
  t.n++
  t.wd[line.w - 1]++
  if (line.minute === null) return
  const cell = (line.w - 1) * OPS_BINS + Math.floor(line.minute / 10)
  t.cells.set(cell, (t.cells.get(cell) ?? 0) + 1)
}
function addHour(t: HourTally, line: Line): void {
  t.n++
  t.wd[line.w - 1]++
  if (line.minute === null) return
  const hour = Math.min(OPS_LAST_HOUR, Math.max(OPS_FIRST_HOUR, Math.floor(line.minute / 60)))
  const cell = (line.w - 1) * HOUR_WIDTH + hour
  t.cells.set(cell, (t.cells.get(cell) ?? 0) + 1)
}
const minOut = (t: MinTally): OpsMinCount => ({ n: t.n, wd: t.wd, mn: triples(t.cells, OPS_BINS) })
const hourOut = (t: HourTally): OpsCount => ({ n: t.n, wd: t.wd, hr: triples(t.cells, HOUR_WIDTH) })

type Tallies = {
  open: number[]
  all: MinTally
  byDoc: Map<string, MinTally>
  byRx: Map<string, HourTally>
  byDocRx: Map<string, Map<string, HourTally>>
}

function tallyLines(lines: readonly Line[], keys: Map<string, string[]>, rxKeys: readonly string[]): Tallies {
  const t: Tallies = { open: week(), all: tally(), byDoc: new Map(), byRx: new Map(rxKeys.map((key) => [key, tally()])), byDocRx: new Map() }
  const openDays = new Set<string>()
  for (const line of lines) {
    if (line.minute !== null && !openDays.has(line.day)) {
      openDays.add(line.day)
      t.open[line.w - 1]++
    }
    addMin(t.all, line)
    const doc = line.doc === null ? null : (t.byDoc.get(line.doc) ?? tally())
    if (line.doc !== null && doc !== null) {
      t.byDoc.set(line.doc, doc)
      addMin(doc, line)
    }
    for (const key of (line.pd === null ? undefined : keys.get(line.pd)) ?? []) {
      const rx = t.byRx.get(key)
      if (rx !== undefined) addHour(rx, line)
      if (line.doc === null) continue
      const docRx = t.byDocRx.get(line.doc) ?? new Map<string, HourTally>()
      t.byDocRx.set(line.doc, docRx)
      const cell = docRx.get(key) ?? tally()
      docRx.set(key, cell)
      addHour(cell, line)
    }
  }
  return t
}

const mapOut = <A, B>(map: Map<string, A>, out: (a: A) => B): Record<string, B> => Object.fromEntries([...map].map(([key, value]) => [key, out(value)]))

function visitsOf(t: Tallies): OpsVisits {
  return {
    open: t.open,
    all: minOut(t.all),
    byDoc: mapOut(t.byDoc, minOut),
    byRx: mapOut(t.byRx, hourOut),
    byDocRx: mapOut(t.byDocRx, (inner) => mapOut(inner, hourOut)),
  }
}
function prevVisitsOf(t: Tallies): OpsPrevVisits {
  return {
    open: t.open,
    all: minOut(t.all),
    byDoc: mapOut(t.byDoc, minOut),
    byRx: mapOut(t.byRx, (x) => x.n),
    byDocRx: mapOut(t.byDocRx, (inner) => mapOut(inner, (x) => x.n)),
  }
}

// ── 예약 ──

/** 미리 잡은 날수 → 다섯 칸 자리(당일 · 1일 · 2–3일 · 4–7일 · 8일 넘게) */
function leadSlot(days: number): number {
  if (days <= 0) return 0
  if (days === 1) return 1
  if (days <= 3) return 2
  if (days <= 7) return 3
  return 4
}

function apptsOf(input: BoardComputeInput, range: DateRange): OpsAppts | null {
  const appts = input.appts.filter((appt) => appt.day >= range.from && appt.day <= range.to)
  if (appts.length === 0) return null
  const from = plain(range.from)
  const to = plain(range.to)
  const bookedDays = new Set(appts.filter((appt) => appt.state !== 'cancel' && chartKey(appt.chart) !== '').map((appt) => dayKey(appt.chart, plain(appt.day))))
  let visits = 0
  let booked = 0
  for (const [chart, day, receptions] of input.rows.patientDays) {
    if (day < from || day > to) continue
    visits += receptions
    if (bookedDays.has(dayKey(chart, day))) booked += receptions
  }
  const lead = [0, 0, 0, 0, 0]
  for (const appt of appts) {
    if (appt.state === 'cancel' || appt.made === null || !isYmd(appt.made)) continue
    const days = diffDays(appt.made, appt.day)
    if (days >= 0) lead[leadSlot(days)]++
  }
  return { visits, booked, noshow: appts.filter((appt) => appt.state === 'noshow').length, lost: lostOf(input.rows, appts), lead }
}

/** 놓친 매출 = 종류마다 ⌊안 온 예약 수 × 그 종류 온 예약(그날 진료비 있는 것)의 진료비 합 ÷ 그 수⌋의 합(원 미만은 종류마다 버림) */
function lostOf(rows: StatsRowsData, appts: readonly BoardAppt[]): number | null {
  const pays = rows.extra?.pays
  if (pays === undefined) return null
  const paid = new Map<string, number>()
  for (const [chart, day, amount] of pays) paid.set(dayKey(chart, day), (paid.get(dayKey(chart, day)) ?? 0) + amount)
  const kinds = new Map<string, { noshow: number; sum: number; count: number }>()
  for (const appt of appts) {
    const kind = kinds.get(appt.kind ?? '') ?? { noshow: 0, sum: 0, count: 0 }
    kinds.set(appt.kind ?? '', kind)
    if (appt.state === 'noshow') kind.noshow++
    if (appt.state !== 'came' || chartKey(appt.chart) === '') continue
    const amount = paid.get(dayKey(appt.chart, plain(appt.day)))
    if (amount === undefined) continue
    kind.sum += amount
    kind.count++
  }
  let lost = 0
  for (const kind of kinds.values()) if (kind.noshow > 0 && kind.count > 0) lost += Math.max(0, Math.floor((kind.noshow * kind.sum) / kind.count))
  return lost
}

export function computeOps(input: BoardComputeInput): OpsTotals {
  const { rows, range, prev, groups } = input
  const hasPrev = prev !== null && covers(rows, prev)
  let visits: OpsVisits | null = null
  let prevVisits: OpsPrevVisits | null = null
  if (rows.extra !== undefined) {
    const codes = codesByDay(rows)
    const lines = linesIn(rows, range)
    const kept = codeSet(lines, codes, groups)
    const keys = keysByDay(codes, groups, kept)
    const rxKeys = [...new Set([...groups.map((group) => group.id), ...[...kept].map(codeKey)])]
    visits = visitsOf(tallyLines(lines, keys, rxKeys))
    if (hasPrev) prevVisits = prevVisitsOf(tallyLines(linesIn(rows, prev), keys, rxKeys))
  }
  const stay = input.stay ?? NO_STAY_CODES
  const stays = stayTotals(rows, range, stay)
  return {
    arrivals: visits,
    prevArrivals: prevVisits,
    appts: apptsOf(input, range),
    prevAppts: hasPrev && input.appts.some((appt) => appt.day >= prev.from && appt.day <= prev.to) ? apptsOf(input, prev) : null,
    stays,
    prevStays: hasPrev && stays !== null ? stayTotals(rows, prev, stay) : null,
  }
}

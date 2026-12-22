import { createPatientIds } from '@/lib/parsers/bit'
import type { RxGroupDef } from '@/types/analysis'
import type { InjCell, InjWeekMonth } from '@/types/injWeek'
import {
  dashed,
  toConsumptionRows,
  toFirstVisits,
  toPatientDays,
  toPatientPays,
  toStatsExtra,
} from '@/workers/stats/helperData'
import { addDays, addMonths, compareYmd, monthOf, monthRange } from '../dates'
import { groupMatches } from '../groupMatch'
import { doctorLabel, injWeekMonth } from '../injWeek'
import { docLabel } from './docKey'
import type { BoardComputeInput } from './input'

// 원장님·치료사 탭 새 합계 셈(spec stats-board REQ-10015, design.md §3, 환자 자료 구역 — Worker 'board' 일 안).
// 도우미 답(그 기간을 덮는 접수 · 진료 · 금액 줄)과 예약 탭 예약으로 원장님 · 시행자마다 합계만 낸다. 결과에는 원장님 이름 ·
// 시행자 id · 묶음 열쇠('t' + 16자리) · 'code:' 코드 · 'YYYY-MM' 달 · 숫자만 있다(차트번호 · 환자 번호 · 환자별 날짜 없음).
// 원장님 = 접수할 때 정한 진료의(doctorStats와 같은 규칙): 내원 · 환자 · 신환은 접수 줄마다, 금액(총진료비 · 비급여)은 환자·날의
// null 아닌 가장 작은 진료의 코드에게, 그날 접수가 없으면 진료의 미지정. 도우미 0.18.0 미만(nonPays 없음)이면 비급여는 null

/** 시간대 부하(57) 칸: 9시 ~ 18시. 밖의 접수는 가까운 끝 칸에 넣는다 */
export const PEOPLE_HOURS: readonly number[] = [9, 10, 11, 12, 13, 14, 15, 16, 17, 18]
const LONG_MONTHS = 6 // 오래 다니는 환자(58): 최근 6달
const LONG_MIN = 4 // 그중 4달 이상
const RECENT_DAYS = 34 // 주차별 치료율(54): 기간 끝 앞 5주가 걸친 달의 주차를 싣는다

/** 원장님 한 줄(56 진료일 · 59 비급여 · 60 목표 · 50 견줌). amount = 총진료비 합(금액 줄 없으면 null), nonPay = 비급여 합(0.18.0 미만 null) */
export type PeopleDocTotal = { name: string; patients: number; newPatients: number; visits: number; days: number; amount: number | null; nonPay: number | null }
/** 처방별 원장님 한 줄(50 · 24를 처방 거르기로): 그 묶음(코드)을 받은 환자·날의 접수 줄만 센다 */
export type PeopleRxDoc = { name: string; patients: number; newPatients: number; visits: number; amount: number | null }
/** 시간대 부하 한 줄(57): days = 진료한 날 수, cells = PEOPLE_HOURS 칸마다 접수 수 */
export type PeopleHourRow = { name: string; days: number; cells: number[] }
/** 1회 신환 한 달(52): settled = 불러온 자료가 그 달 말일까지 덮음(아니면 집계 중) */
export type PeopleOnceMonth = { month: string; settled: boolean; docs: { name: string; newPatients: number; once: number }[] }
/** 묶음 하나의 주차별 주사 셈(54 · 55): sum = 기간 안 달들의 합(weeks 빈 칸), weeks = 기간 끝 앞 5주가 걸친 달의 injWeekMonth */
export type PeopleInj = { group: string; sum: InjWeekMonth; weeks: InjWeekMonth[] }
/** 시행자 한 줄(65 · 66): n = 그날 온 예약 환자·날 수, amount = 그 환자·날 총진료비 합, groups = 묶음 열쇠마다 그 환자·날 수 */
export type PeopleStaff = { staff: string; n: number; amount: number | null; groups: Record<string, number> }
export type PeopleTotals = {
  docs: PeopleDocTotal[]
  rx: Record<string, PeopleRxDoc[]>
  long: { n: number; docs: { name: string; n: number }[] } | null // null = 불러온 자료가 최근 6달 첫날을 덮지 못함
  hours: { docs: PeopleHourRow[]; rx: Record<string, PeopleHourRow[]> }
  once: { all: PeopleOnceMonth[]; rx: Record<string, PeopleOnceMonth[]> }
  inj: PeopleInj[]
  staff: PeopleStaff[]
}

type Visit = { p: number; d: string; h: number | null; doc: string | null }
type Money = { p: number; d: string; amount: number }

const compareText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)
const dayKey = (p: number, d: string) => `${p}|${d}`
const codeKey = (code: string) => `code:${code.toUpperCase()}`
const hourAt = (h: number) => Math.min(PEOPLE_HOURS.length - 1, Math.max(0, h - PEOPLE_HOURS[0]!))

function sumMoney(list: readonly Money[], inside: (d: string) => boolean): Map<string, number> {
  const byDay = new Map<string, number>()
  for (const { p, d, amount } of list) {
    if (!inside(d)) continue
    const key = dayKey(p, d)
    byDay.set(key, (byDay.get(key) ?? 0) + amount)
  }
  return byDay
}

// 환자·날마다 접수 원장님: 그날 접수 줄의 null 아닌 가장 작은 진료의 코드(doctorStats receptionDoctors와 같은 규칙)
function receptionDoctors(visits: readonly Visit[]): Map<string, string> {
  const byDay = new Map<string, string>()
  for (const { p, d, doc } of visits) {
    if (p < 0 || doc === null) continue
    const key = dayKey(p, d)
    const now = byDay.get(key)
    if (now === undefined || compareText(doc, now) < 0) byDay.set(key, doc)
  }
  return byDay
}

function docRows(visits: readonly Visit[], label: (doc: string | null) => string, payDay: Map<string, number> | null, nonPayDay: Map<string, number> | null, recDoc: Map<string, string>, first: ReadonlyMap<number, string>, inside: (d: string) => boolean): PeopleDocTotal[] {
  type Tally = { patients: Set<number>; newPatients: Set<number>; visits: number; days: Set<string>; amount: number; nonPay: number }
  const tallies = new Map<string | null, Tally>()
  const tallyOf = (doc: string | null) => {
    let tally = tallies.get(doc)
    if (tally === undefined) {
      tally = { patients: new Set(), newPatients: new Set(), visits: 0, days: new Set(), amount: 0, nonPay: 0 }
      tallies.set(doc, tally)
    }
    return tally
  }
  for (const { p, d, doc } of visits) {
    if (!inside(d)) continue
    const tally = tallyOf(doc)
    tally.visits++
    tally.days.add(d)
    if (p < 0) continue
    tally.patients.add(p)
    if (first.get(p) === d) tally.newPatients.add(p)
  }
  for (const [key, amount] of payDay ?? []) tallyOf(recDoc.get(key) ?? null).amount += amount
  for (const [key, amount] of nonPayDay ?? []) tallyOf(recDoc.get(key) ?? null).nonPay += amount
  return [...tallies]
    .map(([doc, tally]) => ({
      name: label(doc),
      patients: tally.patients.size,
      newPatients: tally.newPatients.size,
      visits: tally.visits,
      days: tally.days.size,
      amount: payDay === null ? null : tally.amount,
      nonPay: nonPayDay === null ? null : tally.nonPay,
    }))
    .sort((a, b) => b.patients - a.patients || compareText(a.name, b.name))
}

/** 환자·날마다 받은 처방 열쇠(맞은 묶음 id · 'code:' 코드) */
function dayKeysOf(rows: readonly { patient: number; date: string; rxCode: string }[], groups: readonly RxGroupDef[]): Map<string, string[]> {
  const codes = new Map<string, Set<string>>()
  for (const { patient, date, rxCode } of rows) {
    const key = dayKey(patient, date)
    let set = codes.get(key)
    if (set === undefined) {
      set = new Set()
      codes.set(key, set)
    }
    set.add(rxCode.toUpperCase())
  }
  const keys = new Map<string, string[]>()
  for (const [key, set] of codes) {
    const list = [...set]
    keys.set(key, [...groups.filter((def) => groupMatches(def, list)).map((def) => def.id), ...list.map(codeKey)])
  }
  return keys
}

function rxRows(visits: readonly Visit[], keysOf: Map<string, string[]>, label: (doc: string | null) => string, payDay: Map<string, number> | null, recDoc: Map<string, string>, first: ReadonlyMap<number, string>, inside: (d: string) => boolean): Record<string, PeopleRxDoc[]> {
  type Tally = { patients: Set<number>; newPatients: Set<number>; visits: number; amount: number }
  const byKey = new Map<string, Map<string | null, Tally>>()
  const tallyOf = (key: string, doc: string | null) => {
    let docs = byKey.get(key)
    if (docs === undefined) {
      docs = new Map()
      byKey.set(key, docs)
    }
    let tally = docs.get(doc)
    if (tally === undefined) {
      tally = { patients: new Set(), newPatients: new Set(), visits: 0, amount: 0 }
      docs.set(doc, tally)
    }
    return tally
  }
  for (const { p, d, doc } of visits) {
    if (p < 0 || !inside(d)) continue
    for (const key of keysOf.get(dayKey(p, d)) ?? []) {
      const tally = tallyOf(key, doc)
      tally.visits++
      tally.patients.add(p)
      if (first.get(p) === d) tally.newPatients.add(p)
    }
  }
  for (const [day, amount] of payDay ?? []) {
    for (const key of keysOf.get(day) ?? []) tallyOf(key, recDoc.get(day) ?? null).amount += amount
  }
  const out: Record<string, PeopleRxDoc[]> = {}
  for (const [key, docs] of byKey) {
    const rows = [...docs]
      .filter(([, tally]) => tally.visits > 0)
      .map(([doc, tally]) => ({
        name: label(doc),
        patients: tally.patients.size,
        newPatients: tally.newPatients.size,
        visits: tally.visits,
        amount: payDay === null ? null : tally.amount,
      }))
      .sort((a, b) => b.patients - a.patients || compareText(a.name, b.name))
    if (rows.length > 0) out[key] = rows
  }
  return out
}

function hourRows(visits: readonly Visit[], label: (doc: string | null) => string, keep: (v: Visit) => boolean): PeopleHourRow[] {
  const byDoc = new Map<string, { days: Set<string>; cells: number[] }>()
  for (const visit of visits) {
    if (!keep(visit)) continue
    const name = label(visit.doc)
    let row = byDoc.get(name)
    if (row === undefined) {
      row = { days: new Set(), cells: PEOPLE_HOURS.map(() => 0) }
      byDoc.set(name, row)
    }
    row.days.add(visit.d)
    if (visit.h !== null) row.cells[hourAt(visit.h)]!++
  }
  return [...byDoc]
    .map(([name, row]) => ({ name, days: row.days.size, cells: row.cells }))
    .sort((a, b) => b.days - a.days || compareText(a.name, b.name))
}

// 오래 다니는 환자(AC-10015.3): 첫 내원이 최근 6달 첫날 앞이고(isBefore), 최근 6달 가운데 4달 이상 온 환자를 그 6달 내원이 가장 많은 원장님에게
function longPatients(input: BoardComputeInput, visits: readonly Visit[], isBefore: (p: number, start: string) => boolean, label: (doc: string | null) => string): PeopleTotals['long'] {
  const { to } = input.range
  const start = monthRange(addMonths(monthOf(to), -(LONG_MONTHS - 1))).from
  if (compareYmd(input.rows.from, start) > 0) return null
  const seen = new Map<number, { months: Set<string>; docs: Map<string, number> }>()
  for (const { p, d, doc } of visits) {
    if (p < 0 || compareYmd(d, start) < 0 || compareYmd(d, to) > 0) continue
    let row = seen.get(p)
    if (row === undefined) {
      row = { months: new Set(), docs: new Map() }
      seen.set(p, row)
    }
    row.months.add(monthOf(d))
    const name = label(doc)
    row.docs.set(name, (row.docs.get(name) ?? 0) + 1)
  }
  const counts = new Map<string, number>()
  let n = 0
  for (const [p, row] of seen) {
    if (row.months.size < LONG_MIN || !isBefore(p, start)) continue
    const [name] = [...row.docs].sort((a, b) => b[1] - a[1] || compareText(a[0], b[0]))[0]!
    counts.set(name, (counts.get(name) ?? 0) + 1)
    n++
  }
  return { n, docs: [...counts].map(([name, count]) => ({ name, n: count })).sort((a, b) => b.n - a.n || compareText(a.name, b.name)) }
}

// 1회 신환 달 합(52): 그 달 안 신환(첫 내원일이 기간 안) — 처방 전체는 그 달 말일(불러온 끝)까지 다시 안 온 사람,
// 묶음은 첫날 그 묶음을 받고 그 달 말일까지 그 묶음을 다시 안 받은 사람. 원장님 = 첫날 접수 원장님
function onceMonths(input: BoardComputeInput, first: ReadonlyMap<number, string>, visitDays: Map<number, string[]>, keysOf: Map<string, string[]>, recDoc: Map<string, string>, label: (doc: string | null) => string, groupId: string | null): PeopleOnceMonth[] {
  const { from, to } = input.range
  const months: PeopleOnceMonth[] = []
  for (let month = monthOf(from); compareYmd(`${month}-01`, to) <= 0; month = addMonths(month, 1)) {
    const last = monthRange(month).to
    const settled = compareYmd(input.rows.to, last) >= 0
    const end = settled ? last : input.rows.to
    const docs = new Map<string, { newPatients: number; once: number }>()
    for (const [p, d] of first) {
      if (monthOf(d) !== month || compareYmd(d, from) < 0 || compareYmd(d, to) > 0) continue
      const has = (day: string) => groupId === null || (keysOf.get(dayKey(p, day)) ?? []).includes(groupId)
      if (!has(d)) continue
      const again = (visitDays.get(p) ?? []).some((day) => compareYmd(day, d) > 0 && compareYmd(day, end) <= 0 && has(day))
      const name = label(recDoc.get(dayKey(p, d)) ?? null)
      const count = docs.get(name) ?? { newPatients: 0, once: 0 }
      count.newPatients++
      if (!again) count.once++
      docs.set(name, count)
    }
    months.push({ month, settled, docs: [...docs].map(([name, count]) => ({ name, ...count })).sort((a, b) => compareText(a.name, b.name)) })
  }
  return months
}

const addCell = (a: InjCell, b: InjCell): InjCell => ({
  days: a.days + b.days,
  fresh: a.fresh + b.fresh,
  freshInj: a.freshInj + b.freshInj,
  again: a.again + b.again,
  againInj: a.againInj + b.againInj,
  amount: a.amount + b.amount,
  once: (a.once ?? 0) + (b.once ?? 0),
})
const ZERO: InjCell = { days: 0, fresh: 0, freshInj: 0, again: 0, againInj: 0, amount: 0, once: 0 }

/** 기간 안 달들의 injWeekMonth를 원장님 이름마다 더한 한 장(주차 칸 없음) */
function sumMonths(input: BoardComputeInput, months: readonly InjWeekMonth[]): InjWeekMonth {
  const docs = new Map<string, InjCell>()
  let total = ZERO
  for (const month of months) {
    for (const doc of month.doctors) docs.set(doc.name, addCell(docs.get(doc.name) ?? ZERO, doc.total))
    total = addCell(total, month.total)
  }
  return {
    month: monthOf(input.range.to),
    from: input.range.from,
    to: input.range.to,
    last: input.range.to,
    weeks: [],
    doctors: [...docs]
      .map(([name, cell]) => ({ name, weeks: [], total: cell }))
      .sort((a, b) => b.total.fresh + b.total.again - (a.total.fresh + a.total.again) || compareText(a.name, b.name)),
    total,
  }
}

export function computePeople(input: BoardComputeInput): PeopleTotals | null {
  const data = input.rows
  const ids = createPatientIds()
  const extra = toStatsExtra(data, ids)
  if (extra === null) return null
  const rows = toConsumptionRows(data, ids)
  const patientDays = toPatientDays(data, ids)
  const first = toFirstVisits(data, ids)
  const pays = toPatientPays(data, ids)
  const nonPays = data.extra?.nonPays === undefined ? null : data.extra.nonPays.map(([chart, day, amount]) => ({ p: ids.idOf(chart), d: dashed(day), amount }))
  const { from, to } = input.range
  const inside = (d: string) => compareYmd(d, from) >= 0 && compareYmd(d, to) <= 0
  // 이름 표에 없는 원장님은 코드를 이름 대신 쓰되 숫자만 5자리 넘으면 앞말을 붙인다(차트번호 모양이 아니게, AC-10026.1). 주차별 셈(injWeekMonth)도 같은 이름 표
  const names = new Map(extra.doctors)
  for (const { doc } of [...extra.visits, ...extra.doctorDays]) if (doc !== null && !names.get(doc)) names.set(doc, docLabel(doc))
  const label = (doc: string | null) => doctorLabel(names, doc)
  const visits: Visit[] = extra.visits

  const recDoc = receptionDoctors(visits)
  const payDay = pays === null ? null : sumMoney(pays, inside)
  const nonPayDay = nonPays === null ? null : sumMoney(nonPays, inside)
  const keysOf = dayKeysOf(rows, input.groups)

  // 비트 첫 내원일(신환 표시 아님) — 오래 다니는 환자만 쓴다
  const firstRaw = new Map<number, string>()
  for (const [chart, , , day] of data.patientDays) {
    if (day === null) continue
    const p = ids.idOf(chart)
    const d = dashed(day)
    const seen = firstRaw.get(p)
    if (seen === undefined || compareYmd(d, seen) < 0) firstRaw.set(p, d)
  }
  // 자료 불러오기로 받은 의사랑(held)은 자료보다 앞부터 다닌 분의 첫 내원일을 모른다: 그날 뒤로 신규 표시가 없으면 그 앞부터 다닌 분이다(specs/uis-helper AC-18119.1)
  const marked = new Map<number, string>()
  for (const [chart, day, , , , newMark = 0] of input.held === undefined ? [] : data.patientDays) if (newMark > 0) marked.set(ids.idOf(chart), dashed(day))
  const isBefore = (p: number, start: string) => {
    const first = (input.held === undefined ? firstRaw : marked).get(p)
    return first === undefined ? input.held !== undefined : compareYmd(first, start) < 0
  }
  const visitDays = new Map<number, string[]>()
  for (const { p, d } of visits) {
    if (p < 0) continue
    const list = visitDays.get(p)
    if (list === undefined) visitDays.set(p, [d])
    else list.push(d)
  }

  const hoursRx: Record<string, PeopleHourRow[]> = {}
  const rxKeys = new Set<string>()
  for (const { p, d } of visits) {
    if (p >= 0 && inside(d)) for (const key of keysOf.get(dayKey(p, d)) ?? []) rxKeys.add(key)
  }
  for (const key of rxKeys) {
    hoursRx[key] = hourRows(visits, label, (v) => v.p >= 0 && inside(v.d) && (keysOf.get(dayKey(v.p, v.d)) ?? []).includes(key))
  }

  const onceRx: Record<string, PeopleOnceMonth[]> = {}
  for (const def of input.groups) onceRx[def.id] = onceMonths(input, first, visitDays, keysOf, recDoc, label, def.id)

  // 주차별 · 여러 묶음 치료율: 묶음마다 기간이 걸친 달의 injWeekMonth(그 달 안 기간 날만)
  const recentFrom = monthOf(addDays(to, -RECENT_DAYS))
  const inj = input.groups.map((def): PeopleInj => {
    const months: InjWeekMonth[] = []
    for (let month = monthOf(from); compareYmd(`${month}-01`, to) <= 0; month = addMonths(month, 1)) {
      months.push(injWeekMonth({ range: input.range, month, rows, visits, days: patientDays, doctors: names, doctorDays: extra.doctorDays, group: def }))
    }
    return { group: def.id, sum: sumMonths(input, months), weeks: months.filter((month) => compareYmd(month.month, recentFrom) >= 0) }
  })

  // 시행자(AC-10015.6): 기간 안 '왔음' 예약의 시행자 · 환자 · 날은 한 번
  const payAll = pays === null ? null : sumMoney(pays, () => true)
  const staff = new Map<string, PeopleStaff>()
  const counted = new Set<string>()
  for (const appt of input.appts) {
    if (appt.state !== 'came' || appt.staff === null || !inside(appt.day)) continue
    const p = ids.idOf(appt.chart)
    const key = dayKey(p, appt.day)
    if (counted.has(`${appt.staff}\u0000${key}`)) continue
    counted.add(`${appt.staff}\u0000${key}`)
    const row = staff.get(appt.staff) ?? { staff: appt.staff, n: 0, amount: payAll === null ? null : 0, groups: {} }
    staff.set(appt.staff, row)
    row.n++
    if (row.amount !== null) row.amount += payAll!.get(key) ?? 0
    for (const id of keysOf.get(key) ?? []) {
      if (id.startsWith('code:')) continue
      row.groups[id] = (row.groups[id] ?? 0) + 1
    }
  }

  return {
    docs: docRows(visits, label, payDay, nonPayDay, recDoc, first, inside),
    rx: rxRows(visits, keysOf, label, payDay, recDoc, first, inside),
    long: longPatients(input, visits, isBefore, label),
    hours: { docs: hourRows(visits, label, (v) => inside(v.d)), rx: hoursRx },
    once: { all: onceMonths(input, first, visitDays, keysOf, recDoc, label, null), rx: onceRx },
    inj,
    staff: [...staff.values()].sort((a, b) => b.n - a.n || (b.amount ?? 0) - (a.amount ?? 0) || compareText(a.staff, b.staff)),
  }
}

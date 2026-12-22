import { addDays, addMonths, eachDay, isYmd, monthOf } from '@/lib/analytics/dates'
import type { ClinicReportNumbers } from '@/types/clinicReport'
import type { DateRange } from '@/types/dates'
import type { PaidRow, PersonRow, UisMergedSnapshot, UisOwnedPeople, Ymd } from '@/types/uisMerge'
import { MAX_STATS_ROWS, type StatsRowsData, type StatsRowsExtra } from '@/workers/stats/helperData'
import { paidMoney } from '../money'
import { mergedRange } from './store'

// 합친 의사랑 자료(창 메모리 snapshot) → 비트 도우미 답과 같은 StatsRowsData v8(specs/uis-merge design.md §3-4 · §4) [환자 자료 구역].
// 결과는 JSON.stringify → loadJob → 지금 parseStatsRows가 다시 검사한다. from · to는 YYYY-MM-DD, 줄 안 날짜 칸만 YYYYMMDD.
// 합본 쓰기 · 저장 계획도 같은 셈을 쓰도록 peopleOf(사람 값 · 보험 · 진료실 · newMark · first)와 derivePatientDays를 내보낸다.
// 처방 기록 수진자명(patient)은 읽지 않는다(AC-11103.6). 모든 줄은 정렬해 내보낸다 — 넣은 차례와 상관없이 같은 결과(AC-11107.4)

/** parseStatsRows가 받는 v8 글자 모양: 도우미 답처럼 extra 칸이 맨 위에 펼쳐져 있다 */
export type StatsRowsV8 = Omit<StatsRowsData, 'v' | 'extra'> & { v: 8 } & Required<StatsRowsExtra>

/** toStatsRows의 답. rows · patientDays가 70만 줄(MAX_STATS_ROWS)을 넘으면 만들지 않는다(AC-11108.10) */
export type UisRowsResult = { ok: true; data: StatsRowsV8 } | { ok: false; code: 'E-UIS-MERGE-BIG' }

/** 사람 값(design.md §3-4) */
export type UisPerson = { birth: Ymd | null; sex: 'M' | 'F' | null; area: string | null }
/** (차트, 날)의 환자 목록 보험구분 · 진료실 */
export type UisPlace = { insurance: string | null; room: string | null }

export type UisPeople = {
  /** 차트 → 사람 값: 우선순위 높은 덩어리 값, null은 다음 덩어리 값으로 채움. 환자 목록 덩어리에 든 차트만 */
  persons: ReadonlyMap<string, UisPerson>
  /** 그 날 날 정해진 줄 → 날 없는 줄(덩어리 우선순위 차례)의 보험구분 · 진료실. 없으면 null */
  placeOf: (chart: string, day: Ymd) => UisPlace
  /** 차트 → newMark 날 = 신규 후보 날 가운데 가장 이른 하루 */
  newMark: ReadonlyMap<string, Ymd>
  /** patientDays가 있는 환자마다 first: newMark 날, newMark가 없거나 그보다 이른 patientDays가 있으면 null */
  first: ReadonlyMap<string, Ymd | null>
}

/** (차트, 날) 한 줄(design.md §4 patientDays · extra.visits). insurance = 환자별 수납 → 환자 목록, doctor = 그날 처방 기록 진료의 → 환자 목록 진료실 */
export type UisPatientDay = {
  chart: string
  day: Ymd
  first: Ymd | null
  first90: boolean
  newMark: boolean
  insurance: string | null
  doctor: string | null
}

const MAX_INSURANCE = 100 // parseStatsRows 보험 이름 한도
const MAX_AREA = 80 // 동네 한도
const MAX_DOCTOR = 40 // 원장님 이름(코드 칸도 같은 글) 한도
const MAX_CODE = 40

const FIRST90_DAYS = 90
const DOSE_UNITS = 1000 // 총투여량 합은 소수 셋째 자리까지

const cmp = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0)
const compact = (day: Ymd): string => day.replaceAll('-', '')
/** 날이 10자로 끝에 붙어 차트번호에 어떤 글자가 들어도 두 (차트, 날)이 같은 열쇠가 되지 않는다 */
const keyOf = (chart: string, day: Ymd): string => `${chart}|${day}`
const given = (text: string | null): string | null => (text === null || text === '' ? null : text)
const cut = (text: string | null, max: number): string | null => (text === null ? null : text.slice(0, max))

/** 덩어리 우선순위(design.md §3-4): 원본 > 합본 · 원본끼리 drop 큰 쪽 · 합본끼리 made 늦은 쪽(같으면 drop 큰 쪽) · 그다음 span 끝(그다음 시작)이 늦은 쪽 */
function byPriority(a: UisOwnedPeople, b: UisOwnedPeople): number {
  const [x, y] = [a.owner, b.owner]
  if (x.source !== y.source) return x.source === 'loose' ? -1 : 1
  if (x.source === 'hapbon' && x.made !== y.made) return cmp(y.made ?? '', x.made ?? '')
  if (x.drop !== y.drop) return y.drop - x.drop
  return cmp(b.span.to, a.span.to) || cmp(b.span.from, a.span.from)
}

/** 날이 정해진 줄: 칸에 날이 있거나, 날 칸이 없고 덩어리 span이 하루인 줄 */
const datedDay = (row: PersonRow, chunk: UisOwnedPeople): Ymd | null =>
  row.day ?? (chunk.span.from === chunk.span.to ? chunk.span.from : null)

/** 차트 → 내원 날들(차례대로) = 처방 기록 ∪ 환자별 수납 ∪ 날 정해진 환자 목록 줄 */
function visitIndex(snapshot: UisMergedSnapshot): Map<string, Ymd[]> {
  const sets = new Map<string, Set<Ymd>>()
  const add = (chart: string, day: Ymd) => {
    const days = sets.get(chart)
    if (days === undefined) sets.set(chart, new Set([day]))
    else days.add(day)
  }
  for (const rows of Object.values(snapshot.days.rxlog)) for (const row of rows) add(row.chart, row.day)
  for (const rows of Object.values(snapshot.days.paid)) for (const row of rows) add(row.chart, row.day)
  for (const chunk of snapshot.dayppl) {
    for (const row of chunk.rows) {
      const day = datedDay(row, chunk)
      if (day !== null) add(row.chart, day)
    }
  }
  return new Map([...sets].map(([chart, days]) => [chart, [...days].sort(cmp)]))
}

/** 빈 칸만 채운다(앞이 이김) */
function fill<T extends Record<string, unknown>>(into: Map<string, T>, key: string, value: T): void {
  const seen = into.get(key)
  if (seen === undefined) {
    into.set(key, { ...value })
    return
  }
  for (const name of Object.keys(value) as (keyof T)[]) {
    if (seen[name] === null) seen[name] = value[name]
  }
}

function peopleFrom(snapshot: UisMergedSnapshot, visits: ReadonlyMap<string, Ymd[]>): UisPeople {
  const chunks = [...snapshot.dayppl].sort(byPriority)
  const persons = new Map<string, UisPerson>()
  const dated = new Map<string, UisPlace>()
  const undated = new Map<string, UisPlace>()
  const newMark = new Map<string, Ymd>()
  for (const chunk of chunks) {
    for (const row of chunk.rows) {
      fill(persons, row.chart, { birth: row.birth, sex: row.sex, area: given(row.area) })
      const place = { insurance: given(row.insurance), room: given(row.room) }
      const day = datedDay(row, chunk)
      if (day === null) fill(undated, row.chart, place)
      else fill(dated, keyOf(row.chart, day), place)
      if (!row.isNew) continue
      // 신규 후보 날: 날 정해진 줄은 그 날, 날 없는 줄은 덩어리 기간 안 그 차트의 첫 내원 날(없으면 후보 없음)
      const candidate = day ?? visits.get(row.chart)?.find((d) => d >= chunk.span.from && d <= chunk.span.to) ?? null
      if (candidate === null) continue
      const seen = newMark.get(row.chart)
      if (seen === undefined || candidate < seen) newMark.set(row.chart, candidate)
    }
  }
  const first = new Map<string, Ymd | null>()
  for (const [chart, days] of visits) {
    const mark = newMark.get(chart)
    first.set(chart, mark !== undefined && mark === days[0] ? mark : null)
  }
  const placeOf = (chart: string, day: Ymd): UisPlace => {
    const on = dated.get(keyOf(chart, day))
    const any = undated.get(chart)
    return { insurance: on?.insurance ?? any?.insurance ?? null, room: on?.room ?? any?.room ?? null }
  }
  return { persons, placeOf, newMark, first }
}

/** 날 → 그날 온 분을 다 아나: 그날 환자 목록이 있거나 (다 끝난) 날 합계가 0명 */
function dayKnower({ days, dayppl }: UisMergedSnapshot): (day: Ymd) => boolean {
  const seen = new Map<Ymd, boolean>()
  return (day) => {
    const before = seen.get(day)
    if (before !== undefined) return before
    const known = dayppl.some(({ span }) => span.from <= day && day <= span.to) || days.daysum[day]?.every((row) => row.patients === 0 && row.open !== true) === true
    seen.set(day, known)
    return known
  }
}

/**
 * 90일 넘게 안 오다 온 날인가. 자료 불러오기로 받은 처방 줄에는 초진 칸이 없어(specs/uis-helper REQ-18119) 내원 날로 센다.
 * 앞 90일 가운데 모르는 날이 있으면 짐작하지 않는다(그 카드는 caps.f90Gap이 까닭 글로 덮음)
 */
function isBack90(visited: readonly Ymd[], day: Ymd, known: (day: Ymd) => boolean): boolean {
  const from = addDays(day, -FIRST90_DAYS)
  if (visited.some((one) => one >= from && one < day)) return false
  for (let one = from; one < day; one = addDays(one, 1)) if (!known(one)) return false
  return true
}

/** came = 자료 불러오기로 받은 날(처방 기록에 초진 칸이 없음): 처방을 받지 않은 분도 내원 날로 90일초진을 센다 */
function linesFrom(snapshot: UisMergedSnapshot, visits: ReadonlyMap<string, Ymd[]>, people: UisPeople, came: readonly DateRange[] = []): UisPatientDay[] {
  const doctors = new Map<string, string>() // (차트, 날) → 진료의 글자 차례 첫째
  const firstVisit = new Set<string>() // (차트, 날) 처방 기록 초진
  const noMark = new Set<string>() // (차트, 날) 자료 불러오기로 받아 초진 칸이 없음
  for (const rows of Object.values(snapshot.days.rxlog)) {
    for (const row of rows) {
      const key = keyOf(row.chart, row.day)
      const doctor = given(row.doctor)
      const seen = doctors.get(key)
      if (doctor !== null && (seen === undefined || doctor < seen)) doctors.set(key, doctor)
      if (row.first === true) firstVisit.add(key)
      else if (row.first === null && typeof row.dose === 'number') noMark.add(key)
    }
  }
  const insurance = new Map<string, string>() // (차트, 날) → 환자별 수납 보험구분(첫 줄)
  for (const rows of Object.values(snapshot.days.paid)) {
    for (const row of rows) {
      const key = keyOf(row.chart, row.day)
      const value = given(row.insurance)
      if (value !== null && !insurance.has(key)) insurance.set(key, value)
    }
  }

  const known = dayKnower(snapshot)
  const byCame = new Set(came.flatMap((span) => eachDay(span)))
  const lines: UisPatientDay[] = []
  for (const [chart, days] of visits) {
    const first = people.first.get(chart) ?? null
    const mark = people.newMark.get(chart)
    for (const day of days) {
      const key = keyOf(chart, day)
      const place = people.placeOf(chart, day)
      const newMark = mark === day
      lines.push({
        chart,
        day,
        first,
        first90: !newMark && (firstVisit.has(key) || ((noMark.has(key) || byCame.has(day)) && isBack90(days, day, known))),
        newMark,
        insurance: insurance.get(key) ?? place.insurance,
        doctor: doctors.get(key) ?? place.room,
      })
    }
  }
  return lines.sort((a, b) => cmp(a.day, b.day) || cmp(a.chart, b.chart))
}

/** 사람 값 · (차트, 날) 보험 · 진료실 · newMark · first(design.md §3-4) — toStatsRows · 합본 쓰기 · 저장 계획이 같은 값을 쓴다 */
export const peopleOf = (snapshot: UisMergedSnapshot): UisPeople => peopleFrom(snapshot, visitIndex(snapshot))

/** (차트, 날)마다 patientDays · visits 값, 날 차례(같은 날은 차트 차례) */
export function derivePatientDays(snapshot: UisMergedSnapshot): UisPatientDay[] {
  const visits = visitIndex(snapshot)
  return linesFrom(snapshot, visits, peopleFrom(snapshot, visits))
}

/** 처방 목록 명칭 → 처방 기록 처방명 → 처방량 처방명칭 → 코드 그대로. 이름이 여럿이면 글자 차례 첫째(차례와 상관없게) */
function codesOf(snapshot: UisMergedSnapshot): StatsRowsData['codes'] {
  const listed = new Map<string, string>()
  for (const { code, name } of snapshot.codes) if (!listed.has(code) && name !== '') listed.set(code, name)
  const logged = new Map<string, string | null>()
  const counted = new Map<string, string | null>()
  const note = (into: Map<string, string | null>, code: string, name: string | null) => {
    const value = given(name)
    const seen = into.get(code) ?? null
    into.set(code, value !== null && (seen === null || value < seen) ? value : seen)
  }
  for (const rows of Object.values(snapshot.days.rxlog)) for (const row of rows) note(logged, row.code, row.name)
  for (const { payload } of snapshot.rxqty) for (const row of payload.rows) note(counted, row.code, row.name)
  const all = new Set([...snapshot.codes.map((row) => row.code), ...logged.keys(), ...counted.keys()])
  return [...all]
    .filter((code) => code.length >= 1 && code.length <= MAX_CODE)
    .sort(cmp)
    .map((code) => [code, listed.get(code) ?? logged.get(code) ?? counted.get(code) ?? code])
}

/** 1단계는 report 숫자를 맞추지 않는다(일일 [to, to−1] · 월말 [달(to), 앞 달]) */
function reportOf(to: Ymd): StatsRowsData['report'] {
  const no = (period: string): ClinicReportNumbers => ({ ok: false, period, reason: 'history_unsupported' })
  const month = monthOf(to)
  return { daily: [no(to), no(addDays(to, -1))], monthly: [no(month), no(addMonths(month, -1))] }
}

/**
 * 합친 자료 → StatsRowsData v8(design.md §4). 날을 덮는 것이 없으면 null(빈 창 · 처방 목록만).
 * 처방 기록 줄 또는 (차트, 날)이 70만 줄을 넘으면 만들기 전에 E-UIS-MERGE-BIG. came = 덮은 날(coverage)의 같은 칸
 */
export function toStatsRows(snapshot: UisMergedSnapshot, came: readonly DateRange[] = []): UisRowsResult | null {
  const range = mergedRange(snapshot) // 화면 coverage().range · 합본 기간과 같은 함수(AC-11109.4)
  if (range === null) return null
  let rxlogCount = 0
  for (const rows of Object.values(snapshot.days.rxlog)) rxlogCount += rows.length
  if (rxlogCount > MAX_STATS_ROWS) return { ok: false, code: 'E-UIS-MERGE-BIG' }
  const visits = visitIndex(snapshot)
  let visitCount = 0
  for (const days of visits.values()) visitCount += days.length
  if (visitCount > MAX_STATS_ROWS) return { ok: false, code: 'E-UIS-MERGE-BIG' }

  const people = peopleFrom(snapshot, visits)
  const lines = linesFrom(snapshot, visits, people, came)
  const firstOf = (chart: string): string | null => {
    const first = people.first.get(chart) ?? null
    return first === null ? null : compact(first)
  }

  // 날: 날 합계 줄이 있으면 그 숫자, 없으면 그날 patientDays 수 · newMark 수(visits = patients)
  const counts = new Map<Ymd, { patients: number; newPatients: number }>()
  for (const line of lines) {
    const count = counts.get(line.day) ?? { patients: 0, newPatients: 0 }
    count.patients += 1
    if (line.newMark) count.newPatients += 1
    counts.set(line.day, count)
  }
  for (const [day, rows] of Object.entries(snapshot.days.daysum)) {
    // 덜 끝난 날의 0명은 아직 모르는 것이라 줄을 만들지 않는다
    if (rows.length > 0 && !(rows[0].open === true && rows[0].patients === 0)) counts.set(day, { patients: rows[0].patients, newPatients: rows[0].newPatients })
  }
  const days: StatsRowsData['days'] = [...counts]
    .sort(([a], [b]) => cmp(a, b))
    .map(([day, { patients, newPatients }]) => [compact(day), patients, patients, newPatients])
  const summary = { visits: 0, patients: 0, newPatients: 0, noChart: 0, duplicate: 0, noFirst: 0 }
  for (const [, visitsOn, patients, newPatients] of days) {
    summary.visits += visitsOn
    summary.patients += patients
    summary.newPatients += newPatients
  }
  for (const first of people.first.values()) if (first === null) summary.noFirst += 1

  // 진료 줄: 같은 (차트, 날, 코드)는 한 줄. 총투여량은 그 줄들의 합(자료 불러오기로 받은 줄에만 있다)
  const seenRows = new Set<string>()
  const rows: StatsRowsData['rows'] = []
  const doseSums = new Map<string, { line: [string, string, string]; sum: number }>()
  for (const list of Object.values(snapshot.days.rxlog)) {
    for (const { chart, day, code, dose } of list) {
      const key = `${keyOf(chart, day)}|${code}`
      if (typeof dose === 'number') {
        const seen = doseSums.get(key)
        if (seen === undefined) doseSums.set(key, { line: [chart, compact(day), code], sum: dose })
        else seen.sum += dose
      }
      if (seenRows.has(key)) continue
      seenRows.add(key)
      rows.push([chart, compact(day), code, firstOf(chart)])
    }
  }
  rows.sort((a, b) => cmp(a[1], b[1]) || cmp(a[0], b[0]) || cmp(a[2], b[2]))
  const doses = [...doseSums.values()]
    .map(({ line, sum }): [string, string, string, number] => [...line, Math.max(0, Math.round(sum * DOSE_UNITS) / DOSE_UNITS)])
    .sort((a, b) => cmp(a[1], b[1]) || cmp(a[0], b[0]) || cmp(a[2], b[2]))

  // 환자별 수납: (차트, 날)마다 칸 합(paidMoney)
  const paidBy = new Map<string, { chart: string; day: Ymd; rows: PaidRow[] }>()
  for (const list of Object.values(snapshot.days.paid)) {
    for (const row of list) {
      const key = keyOf(row.chart, row.day)
      const seen = paidBy.get(key)
      if (seen === undefined) paidBy.set(key, { chart: row.chart, day: row.day, rows: [row] })
      else seen.rows.push(row)
    }
  }

  const patientDays: StatsRowsData['patientDays'] = []
  const visitLines: StatsRowsExtra['visits'] = []
  const pays: [string, string, number][] = []
  const nonPays: [string, string, number][] = []
  const doctorSums = new Map<string, number>() // `${날}|${원장님}` → 총진료비 합
  const doctorNames = new Set<string>()
  for (const line of lines) {
    const day = compact(line.day)
    const doctor = cut(line.doctor, MAX_DOCTOR)
    patientDays.push([line.chart, day, 1, firstOf(line.chart), line.first90 ? 1 : 0, line.newMark ? 1 : 0])
    visitLines.push([line.chart, day, null, cut(line.insurance, MAX_INSURANCE), doctor])
    if (doctor !== null) doctorNames.add(doctor)
    const paid = paidBy.get(keyOf(line.chart, line.day))
    if (paid === undefined) continue
    const money = paidMoney(paid.rows)
    const total = money.total ?? 0
    pays.push([line.chart, day, total])
    if (money.noncovered !== null) nonPays.push([line.chart, day, money.noncovered])
    if (doctor !== null) {
      const key = `${day}|${doctor}`
      doctorSums.set(key, (doctorSums.get(key) ?? 0) + total)
    }
  }
  const doctorDays: StatsRowsExtra['doctorDays'] = [...doctorSums]
    .map(([key, amount]): [string, string, number] => [key.slice(0, 8), key.slice(9), amount])
    .sort((a, b) => cmp(a[0], b[0]) || cmp(a[1], b[1]))

  const charts = [...visits.keys()].sort(cmp)
  const personLines: StatsRowsExtra['people'] = []
  const sexes: [string, 'M' | 'F' | null][] = []
  for (const chart of charts) {
    const found = people.persons.get(chart)
    const birth = found?.birth ?? null
    personLines.push([chart, birth !== null && isYmd(birth) ? compact(birth) : null, cut(found?.area ?? null, MAX_AREA)])
    sexes.push([chart, found?.sex ?? null])
  }

  return {
    ok: true,
    data: {
      v: 8,
      from: range.from,
      to: range.to,
      summary,
      days,
      patientDays,
      codes: codesOf(snapshot),
      rows,
      report: reportOf(range.to),
      visits: visitLines,
      people: personLines,
      doctors: [...doctorNames].sort(cmp).map((name) => [name, name]),
      doctorDays,
      pays,
      doses,
      sexes,
      dx: [],
      nonPays,
      stays: [],
    },
  }
}

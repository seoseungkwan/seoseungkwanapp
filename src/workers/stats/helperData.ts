import { addDays, addMonths, isYmd, monthOf } from '@/lib/analytics/dates'
import type { DoctorDay } from '@/lib/analytics/doctorStats'
import type { Person, VisitLine } from '@/lib/analytics/patientMix'
import type { ValuePay } from '@/lib/analytics/patientValue'
import type { PatientDay } from '@/types/analysis'
import type { ClinicReportNumbers } from '@/types/clinicReport'
import type { ConsumptionRow, PatientIds } from '@/types/consumption'
import type { DoseLine } from '@/types/stats'
import { StatsDataError } from './assemble'

// 도우미 stats.rows 답(JSON 글자) → 검사 → 계산이 아는 모양 [환자 자료 구역]. 정해 둔 열쇠·모양이 아니면 번호만 던진다.
// 차트번호는 이 파일을 지나면 메모리 번호(PatientIds)로만 남는다. 이 모양들은 Worker 안에서만 쓴다(화면에 보내는 모양은 types/stats.ts)

export const MAX_STATS_ROWS = 700_000
const MAX_CODE = 40
const MAX_AMOUNT = 10 ** 14 // 절댓값 한도. 음수도 받는다(원본 medicore/reports.py _amount)

const REPORT_COUNTS = ['totalVisits', 'newPatients', 'returnPatients'] as const
const REPORT_AMOUNTS = [
  'totalAmount',
  'insurerAmount',
  'noncoveredAmount',
  'cashAmount',
  'cardAmount',
  'transferAmount',
] as const
const TREATMENTS = ['manual', 'eswt', 'carm', 'sono', 'cryo'] as const
const SUMMARY_KEYS = ['visits', 'patients', 'newPatients', 'noChart', 'duplicate', 'noFirst'] as const
const TOP_KEYS = ['v', 'from', 'to', 'summary', 'days', 'patientDays', 'codes', 'rows', 'report']
// v3(stats-bit-sections AC-2701.1)는 v2 열쇠를 그대로 두고 이 넷을 더한다. v4(first90 AC-4402.1)는 v3과 같은 열쇠이고 접수 줄만 다섯 칸이다.
// v5(new-mark AC-6201.1)도 v3과 같은 열쇠이고 접수 줄만 여섯 칸이다. 도우미 0.11.0의 v5(stats-insights AC-6106.1)는 맨 끝에 pays를 더한다:
// v5에서만 받는 열쇠이고 없어도 된다(0.11.0 전 v5 답). v2~v4 답에 있으면 모르는 열쇠다.
// v6(도우미 0.17.0, room-rx AC-9903.1)은 v5 열쇠 + pays + doses(맨 끝)이고 둘 다 있어야 한다. 접수 줄은 v5와 같은 여섯 칸이다. doses는 v6~v8 답에만 있다.
// v7(도우미 0.18.0, stats-board AC-10018.4)은 v6 열쇠 + sexes · dx · nonPays(맨 끝)이고 셋 다 있어야 한다. 접수 줄은 v5와 같은 여섯 칸이다.
// v8(도우미 0.20.0, new-stay AC-10902.1)은 v7 열쇠 + stays(맨 끝)이고 있어야 한다. 접수 줄은 v5와 같은 여섯 칸이다
const V3_KEYS = ['visits', 'people', 'doctors', 'doctorDays']
const V5_OPTIONAL = ['pays']
const V6_KEYS = ['pays', 'doses']
const V7_KEYS = ['sexes', 'dx', 'nonPays']
const V8_KEYS = ['stays']
const MAX_DOCTORS = 1_000
const MAX_INSURANCE = 100 // 보험 이름 한도(비트 InsCodNam보다 넉넉하게)
const MAX_AREA = 80 // 주소 앞부분은 도우미가 80자에서 자른다(AC-2701.3)
const MAX_DOCTOR_NAME = 40 // 원장님 이름은 도우미가 40자까지 보낸다(AC-2701.4)
const RECEIPT_TIME = /^\d{4}$/ // HHmm, 0000~2359(AC-2701.1). 접수 시는 앞 두 자리
const LAST_TIME = 2359
const MAX_STAY_MINUTES = 1439 // 머문 분은 하루(같은 날 접수 → 수납) 안이다(new-stay AC-10902.1)

export type StatsSummary = Record<(typeof SUMMARY_KEYS)[number], number>
// v3 새 열쇠 넷, 검사한 그대로(차트번호 글자가 있다. Worker 메모리로는 toStatsExtra를 거쳐 번호로만 간다). 날짜는 YYYYMMDD
export type StatsRowsExtra = {
  visits: [chart: string | null, day: string, time: string | null, insurance: string | null, doctor: string | null][]
  people: [chart: string, birth: string | null, area: string | null][]
  doctors: [code: string, name: string | null][]
  doctorDays: [day: string, doctor: string, amount: number][]
  // 도우미 0.11.0의 v5 답·v6 답에만(stats-insights AC-6106.2): 환자·날 진료비 총액. 금액은 원 단위 정수이고 환불이 더 큰 날은 음수다. 없으면 열쇠가 없다
  pays?: [chart: string, day: string, amount: number][]
  // v6~v8 답에만(room-rx AC-9903.1): 환자·날·처방 코드마다 Σ 투여량 × 일수(0 이상, 소수 셋째 자리). (차트번호, 날)은 진료 줄에 있다. 없으면 열쇠가 없다
  doses?: [chart: string, day: string, code: string, qty: number][]
  // 아래 셋은 v7·v8 답에만(도우미 0.18.0, stats-board AC-10018.4). 없으면(v6 이하) 열쇠가 없다 — 그 줄을 쓰는 카드는 '도우미를 업데이트하면 보여요'.
  // 성별: 기간 환자마다 한 줄, 'M'·'F' 밖은 null. 차트번호는 접수 줄(patientDays)에 있는 환자다
  sexes?: [chart: string, sex: 'M' | 'F' | null][]
  // 상병: 환자·진료일·코드마다 한 줄, 코드는 대문자·점 없음, main 1 = 주상병. (차트번호, 진료일)은 접수 줄에 있다(처방 없는 접수 포함)
  dx?: [chart: string, day: string, code: string, main: 0 | 1][]
  // 비급여: pays와 같은 환자·수납일 묶음의 OrpNonAmt 합(원 단위 정수, 음수 = 환불). 차트번호는 접수 줄에 있는 환자다
  nonPays?: [chart: string, day: string, amount: number][]
  // 머문 시간: v8 답에만(도우미 0.20.0, new-stay AC-10902.1). 없으면(v7 이하) 열쇠가 없다 — 그 카드는 '도우미를 업데이트하면 보여요'.
  // 내원마다 한 줄, (차트번호, 진료일)은 접수 줄에 있다
  stays?: StayRow[]
}
// 머문 시간 한 줄(내원 하나): 접수 시각 HHmm(모르면 null), 머문 분 = 접수 → 그 내원 마지막 수납 0~1439분(수납 기록이 없거나 다른 날 수납 · 시각 이상이면 null)
export type StayRow = [chart: string, day: string, time: string | null, minutes: number | null]
export type StatsRowsData = {
  v: 2 | 3 | 4 | 5 | 6 | 7 | 8
  from: string // YYYY-MM-DD, 요청과 같다
  to: string
  summary: StatsSummary
  days: [day: string, visits: number, patients: number, newPatients: number][] // 날짜는 YYYYMMDD
  // 환자·날마다 한 줄, 날짜는 YYYYMMDD. first90(그날 90일초진 접수 수, 0 ~ receptions)은 v4~v6 답에만,
  // newMark(그날 센 접수 가운데 비트 내원 구분 '1' 신환 표시 수, 0 ~ receptions)는 v5~v8 답에만 있다
  patientDays: [chart: string, day: string, receptions: number, first: string | null, first90?: number, newMark?: number][]
  codes: [code: string, name: string][]
  rows: [chart: string, day: string, code: string, first: string | null][] // 날짜는 YYYYMMDD
  report: { daily: ClinicReportNumbers[]; monthly: ClinicReportNumbers[] }
  extra?: StatsRowsExtra // v3~v8에만
}

// 비트 전용 세 칸의 Worker 메모리 모양(design.md). p는 진료 줄과 같은 PatientIds 번호, 날짜는 YYYY-MM-DD
export type StatsExtra = {
  visits: VisitLine[]
  people: Map<number, Person>
  doctors: Map<string, string | null>
  doctorDays: DoctorDay[]
}

// 진료 줄 한 칸(처방별 신환·재진 계산용, Worker 메모리에만). f = 첫 내원일, 없으면 ''(어떤 날과도 같지 않고 어떤 기간 첫날보다 앞이라 신환이 아니다)
export type VisitRow = { p: number; d: string; c: string; f: string }

function bad(): never {
  throw new StatsDataError('E-BRIDGE-BAD-REPLY')
}

// 모양은 맞는데 진료 줄과 접수 줄이 어긋남: 불러오는 사이에 접수가 바뀌었다
function changed(): never {
  throw new StatsDataError('E-STATS-CHANGED')
}

type Fields = Record<string, unknown>
export const isRecord = (x: unknown): x is Fields => typeof x === 'object' && x !== null && !Array.isArray(x)
const isCount = (x: unknown): x is number => Number.isSafeInteger(x) && (x as number) >= 0
const isAmount = (x: unknown): x is number => Number.isSafeInteger(x) && Math.abs(x as number) <= MAX_AMOUNT
const isCode = (x: unknown): x is string => typeof x === 'string' && x.length >= 1 && x.length <= MAX_CODE

function hasExactly(o: Fields, keys: readonly string[], optional: readonly string[] = []): boolean {
  return keys.every((key) => Object.hasOwn(o, key)) && Object.keys(o).every((key) => keys.includes(key) || optional.includes(key))
}

const COMPACT_DAY = /^\d{8}$/
// YYYYMMDD → YYYY-MM-DD
export const dashed = (day: string) => `${day.slice(0, 4)}-${day.slice(4, 6)}-${day.slice(6)}`

// 700,000줄에서 같은 날짜를 또 따지지 않게 맞은 날을 기억한다
function dayChecker() {
  const known = new Set<string>()
  return (x: unknown): x is string => {
    if (typeof x !== 'string') return false
    if (known.has(x)) return true
    if (!COMPACT_DAY.test(x) || !isYmd(dashed(x))) return false
    known.add(x)
    return true
  }
}

// 같은 날짜 글자를 줄마다 새로 만들지 않는다
function dashedMemo() {
  const seen = new Map<string, string>()
  return (day: string) => {
    let text = seen.get(day)
    if (text === undefined) {
      text = dashed(day)
      seen.set(day, text)
    }
    return text
  }
}

function isReportSet(x: unknown, period: string): boolean {
  if (!isRecord(x) || x.period !== period) return false
  if (x.ok === false) return hasExactly(x, ['ok', 'period', 'reason']) && typeof x.reason === 'string'
  if (x.ok !== true) return false
  const { treatments, laCodes, notes, financeUnconfirmed, financeUnconfirmedReason } = x
  return (
    hasExactly(x, ['ok', 'period', ...REPORT_COUNTS, ...REPORT_AMOUNTS, 'treatments', 'laCodes', 'financeUnconfirmed', 'notes'], ['financeUnconfirmedReason']) &&
    REPORT_COUNTS.every((key) => isCount(x[key])) &&
    REPORT_AMOUNTS.every((key) => isAmount(x[key])) &&
    isRecord(treatments) &&
    hasExactly(treatments, TREATMENTS) &&
    TREATMENTS.every((key) => isCount(treatments[key])) &&
    Array.isArray(laCodes) &&
    laCodes.every((la: unknown) => isRecord(la) && hasExactly(la, ['code', 'count']) && isCode(la.code) && isCount(la.count)) &&
    typeof financeUnconfirmed === 'boolean' &&
    (financeUnconfirmedReason === undefined || typeof financeUnconfirmedReason === 'string') &&
    Array.isArray(notes) &&
    notes.every((note: unknown) => typeof note === 'string')
  )
}

// 일일 to·to−1, 월말 to가 든 달·그 앞 달 (AC-504.1). 보고를 빼 달라고 했으면(asked 거짓, quiet-upload AC-18208.2) 빈 목록 둘이어야 한다
function checkReport(report: unknown, to: string, asked: boolean): void {
  if (!isRecord(report) || !hasExactly(report, ['daily', 'monthly'])) bad()
  if (!asked) {
    if (![report.daily, report.monthly].every((sets) => Array.isArray(sets) && sets.length === 0)) bad()
    return
  }
  const thisMonth = monthOf(to)
  const periods = { daily: [to, addDays(to, -1)], monthly: [thisMonth, addMonths(thisMonth, -1)] }
  for (const kind of ['daily', 'monthly'] as const) {
    const sets = report[kind]
    if (!Array.isArray(sets) || sets.length !== 2 || !sets.every((set, i) => isReportSet(set, periods[kind][i]))) bad()
  }
}

type DayRules = { from: string; to: string; isDay: (x: unknown) => x is string } // from·to는 YYYYMMDD
type Firsts = Map<string, string | null> // 환자 → 첫 내원일. 검사 안에서만 차트번호를 든다
type Receipts = { firsts: Firsts; visits: Set<string> } // visits = 접수 줄의 환자·날

// 두 배열에 같은 세 칸. 돌려주는 값은 PatientIds와 같은 열쇠(앞뒤 공백을 뺀 차트번호)다
function personOf(chart: unknown, day: unknown, first: unknown, { from, to, isDay }: DayRules): string {
  if (typeof chart !== 'string' || !isDay(day)) bad()
  if (day < from || day > to) bad()
  if (first !== null && (!isDay(first) || first > day)) bad()
  const person = chart.trim()
  if (person === '') bad()
  return person
}

// 한 배열 안에서 한 환자의 첫 내원일은 하나
function noteFirst(firsts: Firsts, person: string, first: string | null): void {
  const seen = firsts.get(person)
  if (seen === undefined) firsts.set(person, first)
  else if (seen !== first) bad()
}

// 날짜는 8자라 차트번호에 어떤 글자가 들어도 두 환자·날이 같은 열쇠가 되지 않는다
const visitKey = (person: string, day: string) => `${person}|${day}`

function checkRows(rows: unknown, rules: DayRules): Firsts {
  if (!Array.isArray(rows) || rows.length > MAX_STATS_ROWS) bad()
  const firsts: Firsts = new Map()
  for (const row of rows as unknown[]) {
    if (!Array.isArray(row) || row.length !== 4) bad()
    const [chart, day, code, first] = row as unknown[]
    if (!isCode(code)) bad()
    noteFirst(firsts, personOf(chart, day, first, rules), first as string | null)
  }
  return firsts
}

// 칸 수 = v2·v3 답은 네 칸, v4 답은 다섯 칸, v5~v7 답은 여섯 칸. 다섯째 칸(90일초진 접수 수)·여섯째 칸(신환 표시 접수 수)은
// 있으면 0 이상 그날 접수 수 이하 정수다
function checkPatientDays(lines: unknown, rules: DayRules, cells: 4 | 5 | 6): Receipts {
  if (!Array.isArray(lines) || lines.length > MAX_STATS_ROWS) bad()
  const firsts: Firsts = new Map()
  const visits = new Set<string>()
  const upTo = (x: unknown, receptions: number) => isCount(x) && x <= receptions
  for (const line of lines as unknown[]) {
    if (!Array.isArray(line) || line.length !== cells) bad()
    const [chart, day, receptions, first, first90, newMark] = line as unknown[]
    if (!isCount(receptions) || receptions < 1) bad()
    if (cells >= 5 && !upTo(first90, receptions)) bad()
    if (cells === 6 && !upTo(newMark, receptions)) bad()
    const person = personOf(chart, day, first, rules)
    const visit = visitKey(person, day as string)
    if (visits.has(visit)) bad()
    visits.add(visit)
    noteFirst(firsts, person, first as string | null)
  }
  return { firsts, visits }
}

// 처방 없는 접수가 있으니 반대쪽(patientDays에만 있는 환자·날)은 어긋남이 아니다. days와는 대조하지 않는다(design.md)
function checkAgreement(rows: StatsRowsData['rows'], rowFirsts: Firsts, receipts: Receipts): void {
  for (const [chart, day] of rows) {
    if (!receipts.visits.has(visitKey(chart.trim(), day))) changed()
  }
  for (const [person, first] of rowFirsts) {
    if (receipts.firsts.get(person) !== first) changed()
  }
}

// 첫 내원을 못 찾은 환자는 기간 합계 noFirst에 든다. 줄 없는 환자도 세므로 합계가 더 클 수는 있다.
// 대조를 지났으면 rows의 환자는 모두 patientDays에도 있으니 patientDays의 환자가 곧 두 배열의 환자다
function checkNoFirst(firsts: Firsts, noFirst: number): void {
  let withoutFirst = 0
  for (const first of firsts.values()) {
    if (first === null) withoutFirst++
  }
  if (withoutFirst > noFirst) bad()
}

// ── v3 새 열쇠 넷 (AC-2702.2) ─────────────────────────────

function listOf(x: unknown, max: number): unknown[] {
  if (!Array.isArray(x) || x.length > max) bad()
  return x
}

function cellsOf(x: unknown, count: number): unknown[] {
  if (!Array.isArray(x) || x.length !== count) bad()
  return x
}

const isText = (x: unknown, max: number): x is string => typeof x === 'string' && x.length <= max
const isReceiptTime = (x: unknown) => typeof x === 'string' && RECEIPT_TIME.test(x) && Number(x) <= LAST_TIME
const inRange = (day: string, { from, to }: DayRules) => day >= from && day <= to

// 원장님 줄: 코드는 한 줄씩. 돌려주는 값은 아는 코드 모음
function checkDoctors(list: unknown): Set<string> {
  const codes = new Set<string>()
  for (const line of listOf(list, MAX_DOCTORS)) {
    const [code, name] = cellsOf(line, 2)
    if (!isCode(code) || codes.has(code)) bad()
    if (name !== null && !isText(name, MAX_DOCTOR_NAME)) bad()
    codes.add(code)
  }
  return codes
}

// 사람 줄: 환자(앞뒤 공백을 뺀 차트번호)마다 한 줄. 돌려주는 값은 아는 환자 모음(PatientIds와 같은 열쇠)
function checkPeople(list: unknown, { isDay }: DayRules): Set<string> {
  const charts = new Set<string>()
  for (const line of listOf(list, MAX_STATS_ROWS)) {
    const [chart, birth, area] = cellsOf(line, 3)
    if (typeof chart !== 'string') bad()
    const person = chart.trim()
    if (person === '' || charts.has(person)) bad()
    if (birth !== null && !isDay(birth)) bad()
    if (area !== null && !isText(area, MAX_AREA)) bad()
    charts.add(person)
  }
  return charts
}

// 접수 줄: 차트번호는 사람 줄에, 진료의 코드는 원장님 줄에 있어야 한다
function checkVisitLines(list: unknown, rules: DayRules, charts: Set<string>, doctors: Set<string>): void {
  for (const line of listOf(list, MAX_STATS_ROWS)) {
    const [chart, day, time, insurance, doctor] = cellsOf(line, 5)
    if (chart !== null && (typeof chart !== 'string' || !charts.has(chart.trim()))) bad()
    if (!rules.isDay(day) || !inRange(day, rules)) bad()
    if (time !== null && !isReceiptTime(time)) bad()
    if (insurance !== null && !isText(insurance, MAX_INSURANCE)) bad()
    if (doctor !== null && !(isCode(doctor) && doctors.has(doctor))) bad()
  }
}

// 날·원장님 금액: 수납일은 불러온 기간 안, 금액은 지금 보고 금액과 같은 한도(음수 = 환불)
function checkDoctorDays(list: unknown, rules: DayRules, doctors: Set<string>): void {
  for (const line of listOf(list, MAX_STATS_ROWS)) {
    const [day, doctor, amount] = cellsOf(line, 3)
    if (!rules.isDay(day) || !inRange(day, rules)) bad()
    if (!isCode(doctor) || !doctors.has(doctor) || !isAmount(amount)) bad()
  }
}

// 환자·날 금액(stats-insights AC-6106.2): 차트번호는 빈 글자가 아니면 된다(접수 줄·사람 줄에 없는 환자도 미수입금을 낼 수 있다),
// 수납일은 불러온 기간 안, 금액은 지금 보고 금액과 같은 한도의 정수(음수 = 환불이 더 큰 날). 줄 수 한도는 다른 줄과 같다
function checkPays(list: unknown, rules: DayRules): void {
  for (const line of listOf(list, MAX_STATS_ROWS)) {
    const [chart, day, amount] = cellsOf(line, 3)
    if (typeof chart !== 'string' || chart.trim() === '') bad()
    if (!rules.isDay(day) || !inRange(day, rules) || !isAmount(amount)) bad()
  }
}

// 환자·날·코드 양(room-rx AC-9903.1): 칸 넷, 진료일은 YYYYMMDD, 코드는 다른 코드 칸과 같은 글자, 양은 유한한 0 이상 숫자이고
// (앞뒤 공백을 뺀 차트번호, 진료일)이 진료 줄(rows)에 있어야 한다 — 그래서 진료일도 불러온 기간 안이다. 줄 수 한도는 다른 줄과 같다
function checkDoses(list: unknown, { isDay }: DayRules, treated: ReadonlySet<string>): void {
  for (const line of listOf(list, MAX_STATS_ROWS)) {
    const [chart, day, code, qty] = cellsOf(line, 4)
    if (typeof chart !== 'string' || !isDay(day) || !isCode(code)) bad()
    if (typeof qty !== 'number' || !Number.isFinite(qty) || qty < 0) bad()
    if (!treated.has(visitKey(chart.trim(), day))) bad()
  }
}

// 진료 줄의 환자·날 모음(visitKey). checkRows를 지난 줄만 넘긴다
function treatedDays(rows: StatsRowsData['rows']): Set<string> {
  const days = new Set<string>()
  for (const [chart, day] of rows) days.add(visitKey(chart.trim(), day))
  return days
}

// ── v7 새 열쇠 셋 (stats-board AC-10018.4) ─────────────────────────────

// 상병 코드: 다른 코드 칸과 같은 1~40자이고 점·영문 소문자가 없다(도우미가 대문자로 바꾸고 점을 뺀다)
const DX_UNFOLDED = /[.a-z]/

// 성별: 접수 줄 환자마다 한 줄까지(앞뒤 공백을 뺀 차트번호가 같으면 같은 환자), 성별은 'M'·'F'·null
function checkSexes(list: unknown, receipts: Receipts): void {
  const seen = new Set<string>()
  for (const line of listOf(list, MAX_STATS_ROWS)) {
    const [chart, sex] = cellsOf(line, 2)
    if (typeof chart !== 'string') bad()
    const person = chart.trim()
    if (!receipts.firsts.has(person) || seen.has(person)) bad()
    if (sex !== null && sex !== 'M' && sex !== 'F') bad()
    seen.add(person)
  }
}

// 상병: (앞뒤 공백을 뺀 차트번호, 진료일)이 접수 줄에 있어야 한다(처방 없는 접수도 상병이 있다) — 그래서 진료일도 불러온 기간 안이다.
// 코드는 1~40자 대문자·점 없음, 주상병은 숫자 0·1
function checkDx(list: unknown, { isDay }: DayRules, receipts: Receipts): void {
  for (const line of listOf(list, MAX_STATS_ROWS)) {
    const [chart, day, code, main] = cellsOf(line, 4)
    if (typeof chart !== 'string' || !isDay(day) || !isCode(code) || DX_UNFOLDED.test(code)) bad()
    if (main !== 0 && main !== 1) bad()
    if (!receipts.visits.has(visitKey(chart.trim(), day))) bad()
  }
}

// 비급여: pays와 같은 모양(수납일은 불러온 기간 안, 금액은 같은 한도의 정수, 음수 = 환불)이고 차트번호는 접수 줄에 있는 환자다
function checkNonPays(list: unknown, rules: DayRules, receipts: Receipts): void {
  checkPays(list, rules)
  for (const line of list as unknown[][]) {
    if (!receipts.firsts.has((line[0] as string).trim())) bad()
  }
}

// ── v8 새 열쇠 하나 (new-stay AC-10902.1·AC-10902.2) ─────────────────────────────

// 머문 시간: 칸 넷, (앞뒤 공백을 뺀 차트번호, 진료일)이 접수 줄에 있어야 한다 — 그래서 진료일도 불러온 기간 안이다.
// 접수 시각은 null 또는 숫자 4자, 머문 분은 null 또는 0~1439 정수
function checkStays(list: unknown, { isDay }: DayRules, receipts: Receipts): void {
  for (const line of listOf(list, MAX_STATS_ROWS)) {
    const [chart, day, time, minutes] = cellsOf(line, 4)
    if (typeof chart !== 'string' || chart.trim() === '' || !isDay(day)) bad()
    if (time !== null && !(typeof time === 'string' && RECEIPT_TIME.test(time))) bad()
    if (minutes !== null && !(isCount(minutes) && minutes <= MAX_STAY_MINUTES)) bad()
    if (!receipts.visits.has(visitKey(chart.trim(), day))) bad()
  }
}

function checkExtra(value: Fields, rules: DayRules, receipts: Receipts): StatsRowsExtra {
  const doctors = checkDoctors(value.doctors)
  const charts = checkPeople(value.people, rules)
  checkVisitLines(value.visits, rules, charts, doctors)
  checkDoctorDays(value.doctorDays, rules, doctors)
  const extra = { visits: value.visits, people: value.people, doctors: value.doctors, doctorDays: value.doctorDays } as StatsRowsExtra
  if (!Object.hasOwn(value, 'pays')) return extra
  checkPays(value.pays, rules)
  const paid = { ...extra, pays: value.pays as StatsRowsExtra['pays'] }
  if (value.v !== 6 && value.v !== 7 && value.v !== 8) return paid
  checkDoses(value.doses, rules, treatedDays(value.rows as StatsRowsData['rows']))
  const dosed = { ...paid, doses: value.doses as StatsRowsExtra['doses'] }
  if (value.v !== 7 && value.v !== 8) return dosed
  checkSexes(value.sexes, receipts)
  checkDx(value.dx, rules, receipts)
  checkNonPays(value.nonPays, rules, receipts)
  const boarded = {
    ...dosed,
    sexes: value.sexes as StatsRowsExtra['sexes'],
    dx: value.dx as StatsRowsExtra['dx'],
    nonPays: value.nonPays as StatsRowsExtra['nonPays'],
  }
  if (value.v !== 8) return boarded
  checkStays(value.stays, rules, receipts)
  return { ...boarded, stays: value.stays as StatsRowsExtra['stays'] }
}

// 판마다 받는 열쇠: v2 = TOP_KEYS, v3·v4 = + V3_KEYS, v5 = + pays(있어도 없어도), v6 = + pays·doses(둘 다), v7 = v6 + sexes·dx·nonPays(셋 다),
// v8 = v7 + stays
function keysOk(value: Fields & { v: StatsRowsData['v'] }): boolean {
  if (value.v === 2) return hasExactly(value, TOP_KEYS)
  if (value.v === 6) return hasExactly(value, [...TOP_KEYS, ...V3_KEYS, ...V6_KEYS])
  if (value.v === 7) return hasExactly(value, [...TOP_KEYS, ...V3_KEYS, ...V6_KEYS, ...V7_KEYS])
  if (value.v === 8) return hasExactly(value, [...TOP_KEYS, ...V3_KEYS, ...V6_KEYS, ...V7_KEYS, ...V8_KEYS])
  return hasExactly(value, [...TOP_KEYS, ...V3_KEYS], value.v === 5 ? V5_OPTIONAL : [])
}

// 접수 줄 칸 수: v2·v3 넷, v4 다섯, v5~v8 여섯
const PATIENT_DAY_CELLS = { 2: 4, 3: 4, 4: 5, 5: 6, 6: 6, 7: 6, 8: 6 } as const
const isVersion = (v: unknown): v is StatsRowsData['v'] => v === 2 || v === 3 || v === 4 || v === 5 || v === 6 || v === 7 || v === 8

export function parseStatsRows(text: string, req: { from: string; to: string; report?: false }): StatsRowsData {
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch {
    bad() // 파서 예외 글에는 자료 조각이 들어 있다
  }
  if (!isRecord(value) || !isVersion(value.v)) bad()
  if (!keysOk(value as Fields & { v: StatsRowsData['v'] })) bad()
  if (value.from !== req.from || value.to !== req.to) bad()

  const { summary, days, codes } = value
  if (!isRecord(summary) || !hasExactly(summary, SUMMARY_KEYS) || !SUMMARY_KEYS.every((key) => isCount(summary[key]))) bad()

  const isDay = dayChecker()
  const from = req.from.replaceAll('-', '')
  const to = req.to.replaceAll('-', '')
  const isDayRow = (x: unknown) =>
    Array.isArray(x) && x.length === 4 && isDay(x[0]) && x[0] >= from && x[0] <= to && isCount(x[1]) && isCount(x[2]) && isCount(x[3])
  if (!Array.isArray(days) || !days.every(isDayRow)) bad()
  const isCodeRow = (x: unknown) => Array.isArray(x) && x.length === 2 && isCode(x[0]) && typeof x[1] === 'string'
  if (!Array.isArray(codes) || !codes.every(isCodeRow)) bad()

  const rules = { from, to, isDay }
  const rowFirsts = checkRows(value.rows, rules)
  const receipts = checkPatientDays(value.patientDays, rules, PATIENT_DAY_CELLS[value.v])
  checkReport(value.report, req.to, req.report !== false)
  const extra = value.v === 2 ? null : checkExtra(value, rules, receipts)

  // 모양을 다 본 뒤에 대조한다: 모양이 틀린 답이 '접수가 바뀌었어요'로 보이지 않게
  const v2 = value as unknown as StatsRowsData
  checkAgreement(v2.rows, rowFirsts, receipts)
  checkNoFirst(receipts.firsts, v2.summary.noFirst)
  if (extra === null) return v2
  const data = Object.fromEntries(TOP_KEYS.map((key) => [key, value[key]])) as unknown as StatsRowsData
  return { ...data, extra }
}

// v5~v7 답이면 신환 날(그 환자·날 센 접수에 비트 신환 표시가 하나라도 있는 날, spec new-mark)의 모음이고 열쇠는 visitKey(앞뒤 공백을 뺀 차트번호, YYYYMMDD).
// v2~v4 답이면 null — 지금처럼 첫 내원일 = 그날이 신환이다(AC-6202.6). 아래 진료 줄·접수 줄·첫 내원일 표가 모두 이것으로 신환을 정한다
function newDays(data: StatsRowsData): Set<string> | null {
  if (data.v < 5) return null
  const days = new Set<string>()
  for (const [chart, day, , , , newMark = 0] of data.patientDays) {
    if (newMark > 0) days.add(visitKey(chart.trim(), day))
  }
  return days
}

// 그 환자·날이 신환인지: v5는 신환 날 모음, 아니면 첫 내원일 = 그날
function newVisitTest(data: StatsRowsData): (chart: string, day: string, first: string | null) => boolean {
  const marked = newDays(data)
  if (marked === null) return (_chart, day, first) => first === day
  return (chart, day) => marked.has(visitKey(chart.trim(), day))
}

// 지금 파서가 내는 모양 그대로: 신환 날(v2~v4는 첫 내원일 = 진료일)이면 신환, 외래만 읽었고, 동네·유형은 도우미가 읽지 않는다
export function toConsumptionRows(data: StatsRowsData, ids: PatientIds): ConsumptionRow[] {
  const names = new Map(data.codes)
  const dateOf = dashedMemo()
  const isNew = newVisitTest(data)
  return data.rows.map(([chart, day, code, first]) => ({
    rxCode: code,
    rxName: names.get(code) || code, // 이름이 없거나 빈 글자면 코드
    rxType: '',
    date: dateOf(day),
    firstVisit: isNew(chart, day, first),
    outpatient: true,
    patient: ids.idOf(chart),
    region: null,
  }))
}

// 접수 줄 → aggregate의 셋째 인자. ids는 진료 줄과 같은 것을 넘긴다(같은 환자 = 같은 번호).
// v4~v6 답이면 줄마다 first90을 싣는다(모든 줄에 있으면 v4~v6이다). v2·v3 답의 줄에는 열쇠가 없다.
// v5~v7 답이면 firstVisit = 그 줄의 신환 표시가 1 이상(AC-6202.1). 신환 표시 수는 싣지 않는다
export function toPatientDays(data: StatsRowsData, ids: PatientIds): PatientDay[] {
  const dateOf = dashedMemo()
  const isNew = newVisitTest(data)
  return data.patientDays.map(([chart, day, receptions, first, first90]) => {
    const line: PatientDay = { patient: ids.idOf(chart), date: dateOf(day), receptions, firstVisit: isNew(chart, day, first) }
    if (first90 !== undefined) line.first90 = first90
    return line
  })
}

// v5~v7 답이면 f = 신환 날이면 그날, 아니면 ''(rxVisitSplit은 f = d만 신환으로 본다, AC-6202.2·AC-6202.4). v2~v4는 첫 내원일
export function toVisitRows(data: StatsRowsData, ids: PatientIds): VisitRow[] {
  const dateOf = dashedMemo()
  const marked = newDays(data)
  return data.rows.map(([chart, day, code, first]) => {
    const d = dateOf(day)
    const f = marked === null ? (first === null ? '' : dateOf(first)) : marked.has(visitKey(chart.trim(), day)) ? d : ''
    return { p: ids.idOf(chart), d, c: code, f }
  })
}

// v3~v6 새 자료 → Worker 메모리 모양. v2면 null. ids는 진료 줄·접수 줄과 같은 것을 넘긴다(같은 환자 = 같은 번호).
// 차트번호 없는 접수는 p = -1, 접수 시는 HHmm의 앞 두 자리
export function toStatsExtra(data: StatsRowsData, ids: PatientIds): StatsExtra | null {
  const { extra } = data
  if (extra === undefined) return null
  const dateOf = dashedMemo()
  return {
    visits: extra.visits.map(([chart, day, time, ins, doc]) => ({
      p: chart === null ? -1 : ids.idOf(chart),
      d: dateOf(day),
      h: time === null ? null : Number(time.slice(0, 2)),
      ins,
      doc,
    })),
    people: new Map(extra.people.map(([chart, birth, area]) => [ids.idOf(chart), { birth: birth === null ? null : dateOf(birth), area }])),
    doctors: new Map(extra.doctors),
    doctorDays: extra.doctorDays.map(([day, doc, amount]) => ({ d: dateOf(day), doc, amount })),
  }
}

// v5~v7 답의 환자·날 금액 → Worker 메모리 모양(stats-insights AC-6106.2). ids는 진료 줄·접수 줄과 같은 것을 넘긴다(같은 환자 = 같은 번호).
// 금액 줄이 없는 답(v2~v4, 도우미 0.11.0 전 v5)이면 null. 이 줄은 Worker 밖으로 나가지 않는다(patientValue가 1명당 숫자로만 바꾼다)
export function toPatientPays(data: StatsRowsData, ids: PatientIds): ValuePay[] | null {
  const pays = data.extra?.pays
  if (pays === undefined) return null
  const dateOf = dashedMemo()
  return pays.map(([chart, day, amount]) => ({ p: ids.idOf(chart), d: dateOf(day), amount }))
}

// v6 답의 양 줄 → Worker 메모리 모양(room-rx AC-9903.1). ids는 진료 줄·접수 줄과 같은 것을 넘긴다(같은 환자 = 같은 번호, 차트번호 대신 환자 번호).
// 양 줄이 없는 답(v2~v5)이면 null. 이 줄은 Worker 밖으로 나가지 않는다(doctorRx가 원장님별 합으로만 바꾼다)
export function toDoseLines(data: StatsRowsData, ids: PatientIds): DoseLine[] | null {
  const doses = data.extra?.doses
  if (doses === undefined) return null
  const dateOf = dashedMemo()
  return doses.map(([chart, day, code, qty]) => ({ p: ids.idOf(chart), d: dateOf(day), code, qty }))
}

// 환자 → 첫 내원일(YYYY-MM-DD, 접수 줄 patientDays의 것). 첫 내원을 못 찾은 환자는 넣지 않는다(신환이 아니다).
// v5~v7 답이면 그 환자의 불러온 기간 안 가장 이른 신환 날이고, 신환 날이 없는 환자는 넣지 않는다(AC-6202.3)
export function toFirstVisits(data: StatsRowsData, ids: PatientIds): Map<number, string> {
  const dateOf = dashedMemo()
  const firsts = new Map<number, string>()
  const marked = newDays(data)
  for (const [chart, day, , first] of data.patientDays) {
    const found = marked === null ? first : marked.has(visitKey(chart.trim(), day)) ? day : null
    if (found === null) continue
    const patient = ids.idOf(chart)
    const date = dateOf(found)
    const seen = firsts.get(patient)
    if (seen === undefined || date < seen) firsts.set(patient, date)
  }
  return firsts
}

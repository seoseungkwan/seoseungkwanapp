import { eachDay, isYmd } from '@/lib/analytics/dates'
import { validateUisRxPayload } from '@/lib/payload/uisarang'
import { toRegion } from '@/lib/parsers/region'
import type { DateRange } from '@/types/dates'
import type { Cell, Grid } from '@/types/parse'
import type { RevenueDayRow } from '@/types/revenue'
import type { UisRefuseCode, UisRxRow, UisVisitDay } from '@/types/uisarang'
import type { CodeRow, HapbonParts, PaidRow, PersonRow, RxlogRow, RxPeriod, UisDayKind, UisMergeRead, UisPeopleSpan, Ymd } from '@/types/uisMerge'
import { uisRevenueRow } from '../money'
import { readSheets, sheetNames } from './book'
import {
  HAPBON_BIT_HEADER,
  HAPBON_HEADERS,
  HAPBON_MARK,
  HAPBON_SHEET,
  HAPBON_VERSION,
  INFO_LABEL,
  SOURCE,
  TOTAL,
  UNIT_LABEL,
  VISIT_MARK,
  type HapbonUnitKind,
} from './format'

// 의사랑 합본 xlsx → 합본 읽기 결과(specs/uis-merge design.md §7, AC-11114.1~3) [환자 자료 구역].
// 첫 장은 허용 칸 여섯(처방코드 · 처방명칭 · 차트번호 · 처방일자 · 주치의 · 초재진구분)만 읽는다 — 성명 · 주소 · 주민번호 같은 칸은 보지 않는다.
// 덮은 날은 '합본 정보'의 종류별 줄 그대로다. 환자 목록 덩어리는 '합본 정보'의 기간마다 하나이고,
// 그 줄은 2장 '내원'(덩어리 안 날 → 날 정해진 줄)과 3장 '환자'(사람 값 → 여러 날 덩어리의 날 없는 줄)에서 다시 만든다.
// 다시 만든 창의 §3-4 값(사람 값 · 보험구분 · 진료실 · newMark · first)과 StatsRowsData는 합본을 만든 창과 같다(AC-11114.3)

export type HapbonRead = Extract<UisMergeRead, { kind: 'hapbon' }>
export type HapbonFile =
  | { status: 'read'; read: HapbonRead }
  | { status: 'refused'; code: UisRefuseCode; kind: 'hapbon'; span: DateRange | null; row?: number }

/** 읽기를 멈추는 까닭(row = 그 장 빈 줄을 뺀 줄 번호, 1부터) */
class Refuse {
  constructor(
    readonly code: UisRefuseCode,
    readonly row?: number,
  ) {}
}

const SHEET_WRONG = () => new Refuse('E-UIS-HAP-SHEET')
const MADE_SHAPE = /^(\d{4}-\d{2}-\d{2}) ([01]\d|2[0-3]):[0-5]\d$/
const KIND_OF_LABEL = new Map<string, HapbonUnitKind>(Object.entries(UNIT_LABEL).map(([kind, label]) => [label, kind as HapbonUnitKind]))
const DAY_KINDS: readonly UisDayKind[] = ['rxlog', 'paid', 'daysum', 'paysum']

const cmp = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0)
const keyOf = (chart: string, day: Ymd): string => `${chart}|${day}`

/** 'xlsx이고 합본 정보 장이 있음'(A1 · 판 · 다른 장은 readHapbon이 보고 E-UIS-HAP-SHEET · E-UIS-HAP-VERSION으로 멈춘다) */
export function isHapbon(bytes: Uint8Array): boolean {
  const names = sheetNames(bytes)
  return names !== null && names.includes(HAPBON_SHEET.info)
}

// ── 칸 읽기(못 읽으면 그 줄 번호로 E-UIS-ROW) ──────────────────

/** 한 줄: cells = 칸(줄 끝 빈 칸은 떼어져 있음), no = 빈 줄을 뺀 줄 번호 */
type Line = { cells: readonly Cell[]; no: number }

const linesOf = (grid: Grid, start: number): Line[] => grid.slice(start).map((cells, i) => ({ cells, no: start + i + 1 }))
const bad = (line: Line): Refuse => new Refuse('E-UIS-ROW', line.no)
const cellOf = (line: Line, at: number): Cell => line.cells[at] ?? null

/** 글자(숫자 칸은 글자로). 빈칸 → null */
function text(line: Line, at: number): string | null {
  const cell = cellOf(line, at)
  if (cell === null || cell === '') return null
  return typeof cell === 'number' ? String(cell) : cell
}
function needText(line: Line, at: number): string {
  const value = text(line, at)
  if (value === null) throw bad(line)
  return value
}
function day(line: Line, at: number): Ymd {
  const cell = cellOf(line, at)
  if (typeof cell !== 'string' || !isYmd(cell)) throw bad(line)
  return cell
}
function dayOrNull(line: Line, at: number): Ymd | null {
  return cellOf(line, at) === null ? null : day(line, at)
}
/** 원 단위 정수(음수 가능) 또는 빈칸 */
function won(line: Line, at: number): number | null {
  const cell = cellOf(line, at)
  if (cell === null) return null
  if (typeof cell !== 'number' || !Number.isSafeInteger(cell)) throw bad(line)
  return cell
}
/** 0 이상 정수 또는 빈칸 */
function count(line: Line, at: number): number | null {
  const value = won(line, at)
  if (value !== null && value < 0) throw bad(line)
  return value
}
/** 숫자(소수 가능) 또는 빈칸 */
function amount(line: Line, at: number): number | null {
  const cell = cellOf(line, at)
  if (cell === null) return null
  if (typeof cell !== 'number' || !Number.isFinite(cell)) throw bad(line)
  return cell
}
/** 1 · 0 */
function flag(line: Line, at: number): boolean {
  const cell = cellOf(line, at)
  if (cell !== 0 && cell !== 1) throw bad(line)
  return cell === 1
}

// ── 장 모양 ────────────────────────────────────────────

const sameHead = (row: readonly Cell[] | undefined, head: readonly string[]): boolean =>
  row !== undefined && row.length === head.length && head.every((name, i) => row[i] === name)

/** 장이 있고 headAt 줄이 그 장 머리 칸과 이름 · 차례 · 수가 같아야 한다 */
function sheetOf(sheets: ReadonlyMap<string, Grid>, name: string, headAt: number): Grid {
  const grid = sheets.get(name)
  if (grid === undefined || !sameHead(grid[headAt], HAPBON_HEADERS[name])) throw SHEET_WRONG()
  return grid
}

const RX_HEAD_AT = 2 // 제목 · 기간 줄 다음(빈 줄은 이미 빠짐)
const INFO_HEAD_AT = 4 // A1 · 판 · 기간 · 만든 때 다음(빈 줄은 이미 빠짐)

type Info = {
  range: DateRange
  made: string
  covered: Record<UisDayKind, DateRange[]>
  dayppl: DateRange[]
  rxqty: DateRange[]
}

/** 합본 정보: A1 → 판 → 나머지 모양(장 모양 검사 뒤 값은 readInfo) */
function checkInfo(sheets: ReadonlyMap<string, Grid>): Grid {
  const grid = sheets.get(HAPBON_SHEET.info)
  if (grid === undefined || !sameHead(grid[0], [HAPBON_MARK])) throw SHEET_WRONG()
  const version = grid[1]
  if (version === undefined || version[0] !== INFO_LABEL.version || version.length > 2) throw SHEET_WRONG()
  if (version[1] !== HAPBON_VERSION && version[1] !== String(HAPBON_VERSION)) throw new Refuse('E-UIS-HAP-VERSION')
  if (grid[2]?.[0] !== INFO_LABEL.range || grid[3]?.[0] !== INFO_LABEL.made) throw SHEET_WRONG()
  if (!sameHead(grid[INFO_HEAD_AT], HAPBON_HEADERS[HAPBON_SHEET.info])) throw SHEET_WRONG()
  return grid
}

function spanOf(line: Line, fromAt: number, toAt: number): DateRange {
  const from = day(line, fromAt)
  const to = day(line, toAt)
  if (to < from) throw bad(line)
  return { from, to }
}

function readInfo(grid: Grid): Info {
  const [range, made] = linesOf(grid, 2)
  const info: Info = {
    range: spanOf(range, 1, 2),
    made: needText(made, 1),
    covered: { rxlog: [], paid: [], daysum: [], paysum: [] },
    dayppl: [],
    rxqty: [],
  }
  if (range.cells.length > 3) throw bad(range)
  if (made.cells.length > 2 || !MADE_SHAPE.test(info.made) || !isYmd(info.made.slice(0, 10))) throw bad(made)
  for (const line of linesOf(grid, INFO_HEAD_AT + 1)) {
    const kind = KIND_OF_LABEL.get(text(line, 0) ?? '')
    if (kind === undefined || line.cells.length > 3) throw bad(line)
    const span = spanOf(line, 1, 2)
    if (kind === 'dayppl' || kind === 'rxqty') info[kind].push(span)
    else info.covered[kind].push(span)
  }
  return info
}

// ── 장마다 줄 ───────────────────────────────────────────

const RX_AT = Object.fromEntries(HAPBON_BIT_HEADER.map((name, i) => [name, i])) as Record<string, number>

/** 1장: 허용 칸 여섯만. 신환 · 30 초진 → 초진, 재진 → 재진, 빈칸 → 모름 */
function readRxlog(grid: Grid): RxlogRow[] {
  return linesOf(grid, RX_HEAD_AT + 1).map((line): RxlogRow => {
    const mark = text(line, RX_AT['초재진구분'])
    if (mark !== null && mark !== VISIT_MARK.new && mark !== VISIT_MARK.first90 && mark !== VISIT_MARK.returning) throw bad(line)
    return {
      chart: needText(line, RX_AT['차트번호']),
      day: day(line, RX_AT['처방일자']),
      code: needText(line, RX_AT['처방코드']),
      name: text(line, RX_AT['처방명칭']),
      doctor: text(line, RX_AT['주치의']),
      first: mark === null ? null : mark !== VISIT_MARK.returning,
      room: null,
      patient: null,
    }
  })
}

/** 2장 한 줄 */
type Visit = { chart: string; day: Ymd; insurance: string | null; doctor: string | null; isNew: boolean; paid: PaidRow | null }

function readVisits(grid: Grid): Visit[] {
  return linesOf(grid, 1).map((line): Visit => {
    const chart = needText(line, 0)
    const visitDay = day(line, 1)
    const insurance = text(line, 2)
    const isNew = flag(line, 4)
    flag(line, 5) // 90일초진: 1장 초재진구분에서 다시 나온다
    const [total, covered, insurer, copay, noncovered, paid, cash, card, cashReceipt] = [6, 7, 8, 9, 10, 11, 12, 13, 14].map((at) => won(line, at))
    flag(line, 15) // 처방 기록 있음: 1장 줄에서 다시 나온다
    const money = [covered, insurer, copay, noncovered, paid, cash, card, cashReceipt]
    if (total === null && money.some((value) => value !== null)) throw bad(line)
    return {
      chart,
      day: visitDay,
      insurance,
      doctor: text(line, 3),
      isNew,
      paid: total === null ? null : { chart, day: visitDay, insurance, total, covered, insurer, copay, noncovered, paid, cash, card, cashReceipt },
    }
  })
}

type Person = Pick<PersonRow, 'birth' | 'sex' | 'area'>

/** 3장: 차트 → 사람 값(처음 온 날은 읽지 않는다 — 2장 신환에서 다시 나옴). 같은 차트가 또 나오면 앞 줄 */
function readPeople(grid: Grid): Map<string, Person> {
  const people = new Map<string, Person>()
  for (const line of linesOf(grid, 1)) {
    const chart = needText(line, 0)
    const birth = dayOrNull(line, 1)
    const sex = text(line, 2)
    if (sex !== null && sex !== 'M' && sex !== 'F') throw bad(line)
    const area = text(line, 3)
    if (!people.has(chart)) people.set(chart, { birth, sex, area: area === null ? null : toRegion(area) })
  }
  return people
}

/** 4장: 처방 목록 그대로(명칭 빈칸은 빈 글자) */
function readCodes(grid: Grid): CodeRow[] {
  return linesOf(grid, 1).map((line): CodeRow => ({
    code: needText(line, 0),
    claimCode: text(line, 1),
    name: text(line, 2) ?? '',
    type: text(line, 3),
    price: won(line, 4),
    payKind: text(line, 5),
  }))
}

/** 5장: 보험구분 '합계' 줄만. 날 합계가 덮은 날의 인원수 → 날 합계, 출처 '위쪽 표' → 매출 합계(맞춤 규칙 다시), '환자별 수납 합'은 2장으로 다시 만듦 */
function readDays(grid: Grid, daysumDays: ReadonlySet<Ymd>): { daysum: UisVisitDay[]; paysum: RevenueDayRow[] } {
  const daysum: UisVisitDay[] = []
  const paysum: RevenueDayRow[] = []
  for (const line of linesOf(grid, 1)) {
    if (text(line, 3) !== TOTAL) continue
    const date = day(line, 0)
    const patients = count(line, 1)
    const newPatients = count(line, 2)
    const [total, covered, insurer, paid, copay, noncovered, cash, card] = [4, 5, 6, 7, 8, 9, 10, 11].map((at) => won(line, at))
    won(line, 12) // 현금영수증: 매출 합계 줄에는 없다
    const source = text(line, 13)
    if (source !== null && source !== SOURCE.top && source !== SOURCE.paid) throw bad(line)
    if (daysumDays.has(date) && patients !== null) {
      if (newPatients === null) throw bad(line)
      daysum.push({ day: date, patients, newPatients })
    }
    if (source === SOURCE.top) paysum.push(uisRevenueRow(date, { total, covered, insurer, copay, noncovered, paid, cash, card }, patients))
  }
  return { daysum, paysum }
}

/** 6장: 합본 정보의 처방량 기간마다 그 기간 줄(코드 빈칸 · 처방명칭 '합계' 줄 = 총액). 기간이 표에 없는 줄은 E-UIS-ROW */
function readRxqty(grid: Grid, spans: readonly DateRange[]): RxPeriod[] {
  const bySpan = new Map<string, { rows: UisRxRow[]; total: number | null; first: Line | null }>(
    spans.map((span) => [keyOf(span.from, span.to), { rows: [], total: null, first: null }]),
  )
  for (const line of linesOf(grid, 1)) {
    const span = spanOf(line, 0, 1)
    const into = bySpan.get(keyOf(span.from, span.to))
    if (into === undefined) throw bad(line)
    into.first ??= line
    const code = text(line, 2)
    const name = text(line, 4)
    if (code === null) {
      const total = won(line, 6)
      if (name !== TOTAL || total === null || into.total !== null) throw bad(line)
      into.total = total
      continue
    }
    const qty = amount(line, 5)
    const sum = won(line, 6)
    if (name === null || qty === null || sum === null) throw bad(line)
    into.rows.push({ code, name, qty, amount: sum })
  }
  return spans.map(({ from, to }) => {
    const found = bySpan.get(keyOf(from, to)) as { rows: UisRxRow[]; total: number | null; first: Line | null }
    const payload = validateUisRxPayload({ v: 1, rows: found.rows, total: found.total })
    if (payload === null) throw new Refuse('E-UIS-ROW', found.first?.no)
    return { from, to, payload }
  })
}

// ── 환자 목록 덩어리 다시 만들기 ─────────────────────────

const inSpan = (d: Ymd, span: DateRange): boolean => d >= span.from && d <= span.to
const NO_PERSON: Person = { birth: null, sex: null, area: null }

/**
 * 덩어리마다: 기간 안 내원 → 날 정해진 줄(보험구분 · 진료실 = 진료의 · 신규 = 신환),
 * 여러 날 덩어리에는 차트마다 날 없는 줄 하나(사람 값 + 덩어리 밖 내원에서 본 날 없는 보험구분 · 진료실).
 * 날 없는 보험구분 = 덩어리 밖 · 수납 없는 내원의 보험구분, 날 없는 진료실 = 덩어리 밖 · 처방 기록 없는 내원의 진료의(만든 창의 '날 없는 줄' 값과 같다)
 */
function peopleChunks(spans: readonly DateRange[], visits: readonly Visit[], people: ReadonlyMap<string, Person>, rxDays: ReadonlySet<string>): UisPeopleSpan[] {
  const undated = new Map<string, { insurance: string | null; room: string | null }>()
  for (const visit of visits) {
    if (spans.some((span) => inSpan(visit.day, span))) continue
    const seen = undated.get(visit.chart) ?? { insurance: null, room: null }
    if (seen.insurance === null && visit.paid === null) seen.insurance = visit.insurance
    if (seen.room === null && !rxDays.has(keyOf(visit.chart, visit.day))) seen.room = visit.doctor
    undated.set(visit.chart, seen)
  }
  const charts = [...new Set([...people.keys(), ...undated.keys()])].sort(cmp)
  const loose: PersonRow[] = []
  for (const chart of charts) {
    const person = people.get(chart) ?? NO_PERSON
    const place = undated.get(chart) ?? { insurance: null, room: null }
    const row: PersonRow = { chart, day: null, ...person, ...place, isNew: false }
    if ([row.birth, row.sex, row.area, row.insurance, row.room].some((value) => value !== null)) loose.push(row)
  }
  const sorted = [...visits].sort((a, b) => cmp(a.chart, b.chart) || cmp(a.day, b.day))
  return spans.map((span): UisPeopleSpan => {
    const dated = sorted
      .filter((visit) => inSpan(visit.day, span))
      .map((visit): PersonRow => ({
        chart: visit.chart,
        day: visit.day,
        ...(people.get(visit.chart) ?? NO_PERSON),
        insurance: visit.insurance,
        room: visit.doctor,
        isNew: visit.isNew,
      }))
    const rows = span.from === span.to ? dated : [...dated, ...loose.map((row) => ({ ...row }))]
    return { span: { ...span }, rows }
  })
}

// ── 읽기 ──────────────────────────────────────────────

const refusedOf = (code: UisRefuseCode, span: DateRange | null, row?: number): HapbonFile =>
  row === undefined ? { status: 'refused', code, kind: 'hapbon', span } : { status: 'refused', code, kind: 'hapbon', span, row }

/**
 * 합본 바이트 → 합본 읽기 결과. 차례: 크기 · 열기 → 합본 정보 A1 → 판(E-UIS-HAP-VERSION) → 장 · 머리 칸(E-UIS-HAP-SHEET) →
 * 칸 값(E-UIS-ROW) → 합친 범위 끝이 오늘 뒤(E-UIS-FUTURE)
 */
export function readHapbon(bytes: Uint8Array, today: Ymd): HapbonFile {
  const opened = readSheets(bytes)
  if (!opened.ok) return refusedOf(opened.code === 'E-PARSE-TOO-BIG' ? 'E-UIS-TOO-BIG' : 'E-UIS-UNREADABLE', null)
  const { sheets } = opened
  let info: Info | null = null
  try {
    const infoGrid = checkInfo(sheets)
    const grids = {
      rxlog: sheetOf(sheets, HAPBON_SHEET.rxlog, RX_HEAD_AT),
      visits: sheetOf(sheets, HAPBON_SHEET.visits, 0),
      people: sheetOf(sheets, HAPBON_SHEET.people, 0),
      codes: sheetOf(sheets, HAPBON_SHEET.codes, 0),
      days: sheetOf(sheets, HAPBON_SHEET.days, 0),
      rxqty: sheetOf(sheets, HAPBON_SHEET.rxqty, 0),
    }
    const read = readInfo(infoGrid)
    info = read
    const rxlog = readRxlog(grids.rxlog)
    const visits = readVisits(grids.visits)
    const people = readPeople(grids.people)
    const codes = readCodes(grids.codes)
    const daysumDays = new Set(read.covered.daysum.flatMap((span) => eachDay(span)))
    const { daysum, paysum } = readDays(grids.days, daysumDays)
    const rxqty = readRxqty(grids.rxqty, read.rxqty)
    if (read.range.to > today) return refusedOf('E-UIS-FUTURE', read.range)

    const rxDays = new Set(rxlog.map((row) => keyOf(row.chart, row.day)))
    const covered = Object.fromEntries(DAY_KINDS.map((kind) => [kind, read.covered[kind].map((span) => ({ ...span }))])) as HapbonParts['covered']
    const parts: HapbonParts = {
      covered,
      rxlog,
      paid: visits.flatMap((visit) => (visit.paid === null ? [] : [visit.paid])),
      daysum,
      paysum,
      dayppl: peopleChunks(read.dayppl, visits, people, rxDays),
      rxqty,
      codes,
    }
    return { status: 'read', read: { kind: 'hapbon', made: read.made, covered: { ...read.range }, parts } }
  } catch (error) {
    if (error instanceof Refuse) return refusedOf(error.code, error.code === 'E-UIS-ROW' ? (info?.range ?? null) : null, error.row)
    throw error
  }
}

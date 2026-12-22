import { compareYmd, eachDay } from '@/lib/analytics/dates'
import { readGrid } from '@/lib/parsers/common'
import type { DateRange } from '@/types/dates'
import type { Cell, Grid } from '@/types/parse'
import type { RevenueDayRow } from '@/types/revenue'
import type { PaidRow, PersonRow, Ymd } from '@/types/uisMerge'
import type { UisRxPayload, UisSpan, UisVisitDay } from '@/types/uisarang'
import { isCount, numberOf, squash, textOf, won, type Sheet } from './cells'
import { readContacts, type Contact } from './contacts'
import { rsvDateOf } from './erp/rsvDate'
import { erpSheetOf } from './erp/sheet'
import { readIncome } from './income'
import { columnIndex, findMergeHeader, READ_COLUMNS, roleIndex, type MergeHit, type MergeKind } from './kind'
import { filtersOk, mergeSpanOf, readLabels } from './labels'
import { readPaid } from './paid'
import { readRx } from './rx'
import { PEOPLE_EXTRA_HEAD, readVisitPeopleMerge } from './visitPatients'
import { readVisits } from './visits'

// 도우미가 받아 준 의사랑 표 읽기(specs/uis-helper REQ-18108 · 18109) [환자 자료 구역]. 줄 읽기는 손으로 넣는 엑셀과 같은 함수를 쓰고,
// 다른 것은 기간뿐이다: 부탁한 기간을 알고 있으므로 하루 · 한 주 · 한 달 제한 없이 받되, 표에 적힌 기간이 부탁한 것과 다르면 안 읽은 것이다.
// 못 읽으면 까닭을 가리지 않고 null(부르는 쪽이 하루씩 받기 · 위 줄 누르기 · '못 받음'으로 이어 간다)

const TOTAL = '합계'

type Opened = { grid: Grid; hit: MergeHit; labels: ReadonlyMap<string, Cell> }

/** 종류와 기간이 부탁한 것인 표만 연다 */
function open(bytes: Uint8Array, kind: MergeKind, span: DateRange): Opened | null {
  const read = readGrid(bytes)
  if (!read.ok) return null
  const hit = findMergeHeader(read.value)
  if (hit === null || hit.kind !== kind) return null
  const labels = readLabels(read.value, hit.at)
  const shown = mergeSpanOf(labels)
  if (shown === 'bad' || (shown !== null && (shown.from !== span.from || shown.to !== span.to))) return null
  return { grid: read.value, hit, labels }
}

/** 지금 읽기 함수(readVisits · readIncome · readRx)는 기간의 처음 · 끝만 본다. unit은 쓰지 않는다 */
const spanFor = ({ from, to }: DateRange): UisSpan => ({ from, to, unit: 'day' })

/** 위쪽 표: 조건(외래/입원 등)이 전체이고 읽는 칸이 하나씩 있어야 한다 */
function openUpper(bytes: Uint8Array, kind: 'visits' | 'income' | 'rx', span: DateRange): Sheet | null {
  const opened = open(bytes, kind, span)
  if (opened === null || !filtersOk(opened.labels)) return null
  const { grid, hit } = opened
  const columns = columnIndex(hit.header, READ_COLUMNS[kind])
  return columns.ok ? { grid, at: hit.at, header: hit.header, col: columns.index } : null
}

/** 내원일별환자현황 위쪽: 날마다 인원 · 신규. 부탁한 날마다 하나씩이고, 표에 없는 날은 0명(쉰 날)이다 */
export function readPullVisits(bytes: Uint8Array, span: DateRange): UisVisitDay[] | null {
  const sheet = openUpper(bytes, 'visits', span)
  if (sheet === null) return null
  const body = readVisits(sheet, spanFor(span))
  if (!body.ok || body.value.kind !== 'visits') return null
  const days = new Map(body.value.days.map((row) => [row.day, row]))
  return eachDay(span).map((day) => days.get(day) ?? { day, patients: 0, newPatients: 0 })
}

/** 일일수입통계 위쪽 하루: 매출 한 날 줄과, 환자별 수납을 맞출 합계 총진료비(매출 줄이 '셀 수 없음'이어도 따로 준다) */
export function readPullIncome(bytes: Uint8Array, day: Ymd): { row: RevenueDayRow; total: number | null } | null {
  const sheet = openUpper(bytes, 'income', { from: day, to: day })
  if (sheet === null) return null
  const body = readIncome(sheet, spanFor({ from: day, to: day }))
  if (!body.ok || body.value.kind !== 'income') return null
  return { row: body.value.row, total: body.value.row.total ?? feeOf(sheet) }
}

// 합계 줄 총진료비(합친 칸이라 한 줄 아래에 있을 수 있다 — income.ts와 같다)
function feeOf({ grid, at, col }: Sheet): number | null {
  const row = grid.findIndex((cells, i) => i > at && squash(cells[col['보험구분']]) === TOTAL)
  if (row === -1) return null
  const fee = numberOf(grid[row][col['총진료비']]) ?? numberOf(grid[row + 1]?.[col['총진료비']])
  return fee === null || Number.isNaN(fee) ? null : won(fee)
}

/** 기간별처방통계 위쪽: 코드별 총투여량 · 총액 */
export function readPullRx(bytes: Uint8Array, span: DateRange): UisRxPayload | null {
  const sheet = openUpper(bytes, 'rx', span)
  if (sheet === null) return null
  const body = readRx(sheet, spanFor(span))
  return body.ok && body.value.kind === 'rx' ? body.value.payload : null
}

/** 내원일별환자현황 아래쪽 하루. 주민번호 · 주소는 여기서 생년월일 · 성별 · 동네로 바뀌고 버려진다. 환자 줄이 없으면 null */
export function readPullPeople(bytes: Uint8Array, day: Ymd): { rows: PersonRow[]; contacts: Contact[] } | null {
  const span = { from: day, to: day }
  const opened = open(bytes, 'visitPatients', span)
  if (opened === null) return null
  const { grid, hit } = opened
  const base = columnIndex(hit.header, READ_COLUMNS.visitPatients)
  const extra = roleIndex(hit.header, PEOPLE_EXTRA_HEAD.roles)
  if (!base.ok || !extra.ok) return null
  const body = readVisitPeopleMerge({ grid, at: hit.at, header: hit.header, col: { ...base.index, ...extra.index } }, span)
  return body.ok ? { rows: body.value.read.rows, contacts: readContacts(grid, hit.at) } : null
}

/** 일일수입통계 아래쪽 하루 */
export function readPullPaid(bytes: Uint8Array, day: Ymd): PaidRow[] | null {
  const span = { from: day, to: day }
  const opened = open(bytes, 'paid', span)
  if (opened === null) return null
  const body = readPaid(opened.grid, opened.hit.at, span, day)
  return body.ok ? body.value.rows : null
}

export type RsvDay = { day: Ymd; total: number; visited: number }
export type RsvRow = { day: Ymd; chart: string; visited: boolean }

/** 예약환자통계 위쪽: 날마다 예약 · 온 수. 부탁한 날마다 하나씩이고 표에 없는 날은 0건이다. 합계 줄이 있으면 맞아야 한다 */
export function readPullRsvDays(bytes: Uint8Array, span: DateRange): RsvDay[] | null {
  const opened = open(bytes, 'rsv', span)
  if (opened === null || !filtersOk(opened.labels)) return null
  const { rows, columns, cell } = erpSheetOf(opened.grid, { kind: 'rsv', at: opened.hit.at, header: opened.hit.header })
  if (columns.length > 0) return null
  const days = new Map<Ymd, RsvDay>()
  const sum = { total: 0, visited: 0 }
  for (const row of rows) {
    const total = numberOf(cell(row, '예약건수'))
    const visited = numberOf(cell(row, '이행건수')) ?? 0
    if (squash(cell(row, '예약일')) === TOTAL) {
      if ((total ?? 0) !== sum.total || visited !== sum.visited) return null
      continue
    }
    const day = rsvDateOf(cell(row, '예약일'), Number(span.from.slice(0, 4)))
    if (day === null && total === null) continue // 쪽 표시 같은 글 줄
    if (day === null || !inSpan(day, span) || days.has(day) || !isCount(total) || !isCount(visited)) return null
    days.set(day, { day, total, visited })
    sum.total += total
    sum.visited += visited
  }
  return eachDay(span).map((day) => days.get(day) ?? { day, total: 0, visited: 0 })
}

const inSpan = (day: Ymd, { from, to }: DateRange) => compareYmd(from, day) <= 0 && compareYmd(day, to) <= 0
const CHART = /^\d{1,12}$/

/**
 * 예약환자통계 아래쪽: 예약 줄(날 · 차트번호 · 왔나)과 연락처. 예약이 없으면 빈 줄. 날을 못 읽는 예약 줄이 있으면 null.
 * blank = 차트번호가 없는 예약 줄 수(처음 오는 분 등, 날마다) — 방문여부 칸이 방문 · 미방문인 줄만 예약이고, 합계 · 글 줄은 세지 않는다
 */
export function readPullRsvRows(bytes: Uint8Array, span: DateRange): { rows: RsvRow[]; blank: Record<Ymd, number>; contacts: Contact[] } | null {
  const opened = open(bytes, 'rsvPatients', span)
  if (opened === null) return null
  const { grid, hit } = opened
  const sheet = erpSheetOf(grid, { kind: 'rsvPatients', at: hit.at, header: hit.header })
  if (sheet.columns.length > 0) return null
  const rows: RsvRow[] = []
  const blank: Record<Ymd, number> = {}
  for (const row of sheet.rows) {
    const chart = textOf(sheet.cell(row, '차트번호'))
    const came = squash(sheet.cell(row, '방문여부'))
    const day = rsvDateOf(sheet.cell(row, '예약일'), Number(span.from.slice(0, 4)))
    if (!CHART.test(chart)) {
      if (!/[1-9]/.test(chart) && squash(chart) !== TOTAL && (came === '방문' || came === '미방문') && day !== null && inSpan(day, span)) blank[day] = (blank[day] ?? 0) + 1
      continue
    }
    if (day === null || !inSpan(day, span)) return null
    rows.push({ day, chart, visited: came === '방문' })
  }
  return { rows, blank, contacts: readContacts(grid, hit.at) }
}

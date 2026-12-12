import { compareYmd } from '@/lib/analytics/dates'
import { isUisRxText } from '@/lib/payload/uisarang'
import type { ErrorCode } from '@/types/errors'
import type { ErpUisFile, ErpUisRead } from '@/types/erp'
import type { Cell } from '@/types/parse'
import type { UisKind, UisRefuseCode } from '@/types/uisarang'
import { readGrid } from '../../common'
import { dayOf, isCount, numberOf, squash, textOf, won } from '../cells'
import { findHeader } from '../kind'
import { filtersOk, readLabels, spanOf, type Shown } from '../labels'
import { readErpRsvPatients, readErpVisitPatients, rsvSpanOf } from './patients'
import { addQty, rxCodeOf } from './rxCode'
import { erpSheetOf, type ErpColumn, type ErpSheet } from './sheet'

// 의사랑 엑셀 파일 하나 → ERP 마감에 쓸 하루 합계(specs/erp-tab design.md 4절, 본 의사랑판 C# UisIncome · UisRx · UisVisits) [환자 자료 구역].
// 차례: 종류 → 조회일(하루) → 조건 → 줄. 지금 대시보드 읽기의 도구를 불러만 쓴다. 오류는 번호만 — 칸 글자 · 예외 글을 싣지 않는다.
// 못 읽은 값은 0이 아니라 null이다(ERP 칸을 비워 두고 사람이 넣게)

type ReadOf<K extends ErpUisRead['kind']> = Extract<ErpUisRead, { kind: K }>

const TOTAL = '합계'

// readGrid 실패 번호 → 의사랑 번호(대시보드 읽기 readFile.ts와 같다)
const PARSE_CODE: Partial<Record<ErrorCode, UisRefuseCode>> = {
  'E-PARSE-TOO-BIG': 'E-UIS-TOO-BIG',
  'E-PARSE-UNREADABLE': 'E-UIS-UNREADABLE',
  'E-PARSE-EMPTY': 'E-UIS-KIND', // 읽은 줄이 없으면 머리 줄도 없다
}

const refused = (code: UisRefuseCode, kind: UisKind | null, span: Shown | null): ErpUisFile => ({ status: 'refused', code, kind, span })

/** 원 단위 정수(원 미만 버림). 빈칸 · 숫자 아닌 글자는 null */
function wonOf(cell: Cell): number | null {
  const n = numberOf(cell)
  return n === null || Number.isNaN(n) ? null : won(n)
}

/** 인원 · 건수 칸: 0 이상 정수만 */
function countOf(cell: Cell): number | null {
  const n = numberOf(cell)
  return isCount(n) ? n : null
}

const isTotal = (cell: Cell) => squash(cell) === TOTAL

// ── 일일수입통계 ──────────────────────────────────────────

/** 보험구분 줄은 더하지 않고 '합계' 줄 하나만 읽는다. 합계 줄이 없거나 둘이면 null(E-UIS-TOTAL) */
function readIncome({ rows, columns, cell }: ErpSheet, date: string): ReadOf<'income'> | null {
  const totals = rows.flatMap((row, i) => (isTotal(cell(row, '보험구분')) ? [i] : []))
  if (totals.length !== 1) return null
  const row = rows[totals[0]]
  const below = rows[totals[0] + 1] ?? []
  // 총진료비는 아래 줄과 합친 칸이라 합계 줄이 비어 나올 때가 있다 → 바로 아래 줄 같은 칸
  const fee = cell(row, '총진료비')
  const value = (name: ErpColumn) => wonOf(cell(row, name))
  return {
    kind: 'income',
    date,
    total: wonOf(textOf(fee) === '' ? cell(below, '총진료비') : fee),
    covered: value('급여총액'),
    insurer: value('청구액'),
    received: value('진료수납액'),
    noncovered: value('비급여'),
    first: value('초진수'),
    again: value('재진수'),
    heads: value('인원계'),
    cash: value('현금수납액'),
    card: value('카드수납액'),
    columns,
  }
}

// ── 기간별처방통계 ────────────────────────────────────────

/**
 * 코드마다 총투여량(소수 그대로) · 총액(줄마다 원 미만 버림)의 합. 빈칸 · 숫자 아닌 글자는 그 줄 몫만 더하지 않는다.
 * 코드 글자가 전화 · 주민번호 · 메일 모양이거나 100자를 넘으면 null(E-UIS-ROW) — 환자 글자가 코드로 실려 나가지 않게
 */
function readRx({ rows, columns, cell }: ErpSheet, date: string): ReadOf<'rx'> | null {
  const byCode = new Map<string, ReadOf<'rx'>['rows'][number]>()
  const sums: Array<number | null> = []
  for (const row of rows) {
    const amount = wonOf(cell(row, '총액'))
    if (isTotal(cell(row, '코드')) || isTotal(cell(row, '처방명칭'))) {
      sums.push(amount)
      continue
    }
    const code = rxCodeOf(cell(row, '코드'))
    if (code === '') continue // 이름이 이어진 줄
    if (!isUisRxText(code)) return null
    const line = byCode.get(code) ?? { code, name: null, qty: 0, amount: 0 }
    const name = textOf(cell(row, '처방명칭'))
    if (line.name === null && isUisRxText(name)) line.name = name
    const qty = numberOf(cell(row, '총투여량'))
    if (qty !== null && !Number.isNaN(qty)) line.qty = addQty(line.qty, qty)
    line.amount += amount ?? 0
    byCode.set(code, line)
  }
  return { kind: 'rx', date, rows: [...byCode.values()], sum: sums.length === 1 ? sums[0] : null, columns }
}

// ── 위쪽 표 둘 ────────────────────────────────────────────

/** 날짜 칸이 '합계'인 줄, 없으면 그날 줄. 꼭 하나가 아니면 null */
function totalRowOf({ rows, cell }: ErpSheet, dayColumn: '내원일' | '예약일', date: string): Cell[] | null {
  const totals = rows.filter((row) => isTotal(cell(row, dayColumn)))
  const found = totals.length > 0 ? totals : rows.filter((row) => dayOf(cell(row, dayColumn)) === date)
  return found.length === 1 ? found[0] : null
}

/** 위쪽 표의 두 수. 합계 줄을 못 정하면 둘 다 null이고 columns에 '합계' */
function readTop(sheet: ErpSheet, date: string, dayColumn: '내원일' | '예약일', names: readonly [ErpColumn, ErpColumn]) {
  const row = totalRowOf(sheet, dayColumn, date)
  if (row === null) return { first: null, second: null, columns: [...sheet.columns, TOTAL] }
  return { first: countOf(sheet.cell(row, names[0])), second: countOf(sheet.cell(row, names[1])), columns: sheet.columns }
}

// ── 파일 하나 ─────────────────────────────────────────────

function readBody(kind: UisKind, sheet: ErpSheet, date: string): ErpUisRead | UisRefuseCode {
  switch (kind) {
    case 'income':
      return readIncome(sheet, date) ?? 'E-UIS-TOTAL'
    case 'rx':
      return readRx(sheet, date) ?? 'E-UIS-ROW'
    case 'visits': {
      const { first, second, columns } = readTop(sheet, date, '내원일', ['인원수', '신규환자'])
      return { kind, date, people: first, fresh: second, columns }
    }
    case 'visitPatients':
      return readErpVisitPatients(sheet, date)
    case 'rsv': {
      const { first, second, columns } = readTop(sheet, date, '예약일', ['예약건수', '이행건수'])
      return { kind, date, total: first, visited: second, columns }
    }
    case 'rsvPatients':
      return readErpRsvPatients(sheet, date)
  }
}

/** 엑셀 하나 읽기. 조회일이 하루가 아닌 · 없는 · 오늘 뒤인 · 조건이 전체가 아닌 엑셀은 그 파일만 받지 않는다 */
export function readErpFile(bytes: Uint8Array, today: string): ErpUisFile {
  const grid = readGrid(bytes)
  if (!grid.ok) return refused(PARSE_CODE[grid.code] ?? 'E-UIS-UNREADABLE', null, null)
  const hit = findHeader(grid.value)
  if (hit === null) return refused('E-UIS-KIND', null, null)
  const { kind } = hit
  const sheet = erpSheetOf(grid.value, hit)
  const labels = readLabels(grid.value, hit.at)
  const shown = spanOf(labels)
  // 예약 아래쪽 표만 날짜를 예약일 칸에서 먼저 찾는다(조회일을 기간으로 두고 하루치만 저장하는 일이 있다)
  const span = kind === 'rsvPatients' ? (rsvSpanOf(sheet, Number((shown?.from ?? today).slice(0, 4))) ?? shown) : shown
  if (span === null) return refused('E-UIS-DATE', kind, null)
  if (span.from !== span.to) return refused('E-UIS-ONE-DAY', kind, span)
  if (compareYmd(span.to, today) > 0) return refused('E-UIS-FUTURE', kind, span)
  if (!filtersOk(labels)) return refused('E-UIS-FILTER', kind, span)
  const read = readBody(kind, sheet, span.from)
  return typeof read === 'string' ? refused(read, kind, span) : { status: 'read', read }
}

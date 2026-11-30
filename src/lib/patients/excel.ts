import * as XLSX from 'xlsx'
import { isYmd } from '@/lib/analytics/dates'
import type { ExcelTool, FollowupRow, LapsedRow, RecallRow, ReservationRow } from '@/types/patients'
import { REVISIT_COLUMNS, phoneDigits } from './revisit'

// 환자 탭 엑셀 파일(spec patients-excel REQ-9602·REQ-9606) [환자 자료 구역]. Worker 안에서 만들어 바이트만 화면에 넘기고,
// 화면이 그 PC에 내려받는다. 서버로 보내지 않는다(청구 lib/precheck/excel.ts와 같은 길).
// 글자 칸은 { t: 's', z: '@' }로 직접 넣는다: 앞자리 0이 남고 =·+로 시작하는 글도 수식이 되지 않으며, 엑셀에서 고쳐도 숫자로 바뀌지 않는다.
// 숫자 칸(장기 미방문 안 오신 날·내원 횟수)만 t: 'n'. 빈 값은 칸을 두지 않는다. 파일 이름에는 날짜만 넣는다(환자 값 없음, AC-9602.6)

export type Cell = string | number
export type ListExcelTool = Extract<ExcelTool, 'followup' | 'recall' | 'reservations' | 'lapsed'>

const DONE = '○'

const SHEET_NAMES: Record<ListExcelTool, string> = {
  followup: 'F-U 명단',
  reservations: '예약 문자 명단',
  recall: '정기 주사 문자 명단',
  lapsed: '장기 미방문 명단',
}
const FILE_PREFIX: Record<ListExcelTool, string> = {
  followup: 'F-U명단',
  reservations: '예약문자명단',
  recall: '정기주사명단',
  lapsed: '장기미방문명단',
}

const mark = (on: boolean) => (on ? DONE : '')

// ── 네 도구 시트 줄(AC-9602.2~9602.5) ──────────────────────

export function followupSheet(rows: readonly FollowupRow[]): Cell[][] {
  return [
    ['연락함', '이름', '차트번호', '전화', '마지막 진료', '다음 날짜', '구분', '근거 문구'],
    ...rows.map((row) => [mark(row.contacted), row.name, row.chart, row.phone, row.lastVisit, row.next, row.visitKind, row.evidence]),
  ]
}

/** 종류는 표 글 그대로('연골주사 6개월마다') */
export function recallSheet(rows: readonly RecallRow[]): Cell[][] {
  return [
    ['연락함', '종류', '이름', '차트번호', '전화', '마지막 주사', '다음 예정일', '상태', '근거 문구'],
    ...rows.map((row) => [mark(row.contacted), `${row.label} ${row.months}개월마다`, row.name, row.chart, row.phone, row.last, row.due, row.status, row.evidence]),
  ]
}

/** 차트번호는 화면 줄에 없어 Worker가 읽은 명단에서 줄 열쇠로 찾아 넘긴다(chartOf, AC-2802.7) */
export function reservationSheet(rows: readonly ReservationRow[], chartOf: (key: string) => string): Cell[][] {
  return [['보냄', '예약 시각', '이름', '차트번호', '전화'], ...rows.map((row) => [mark(row.sent), row.time, row.name, chartOf(row.key), row.phone])]
}

/** 마지막 진료는 묶음 이름(없으면 처방 이름 두 개까지)을 ' · '로 이은 글(표 LapsedRows와 같다) */
export function lapsedSheet(rows: readonly LapsedRow[], chartOf: (key: string) => string): Cell[][] {
  return [
    ['연락함', '이름', '차트번호', '전화', '마지막 내원', '안 오신 날', '마지막 진료', '내원 횟수', '비고'],
    ...rows.map((row) => [
      mark(row.contacted),
      row.name,
      chartOf(row.key),
      row.phone,
      row.last,
      row.daysAgo,
      (row.groups.length ? row.groups : row.rxNames).join(' · '),
      row.visits,
      row.reserved ? '예약 있음' : '',
    ]),
  ]
}

// ── 바이트 ───────────────────────────────────────────────

const textCell = (v: string): XLSX.CellObject => ({ t: 's', v, z: '@' })

/** 칸 폭: 가장 긴 글(한글은 두 칸) + 2, 8~50 */
function widths(rows: readonly (readonly Cell[])[], width: number): XLSX.ColInfo[] {
  const shown = (value: Cell | undefined) => [...String(value ?? '')].reduce((sum, ch) => sum + (ch.charCodeAt(0) > 0xff ? 2 : 1), 0)
  return Array.from({ length: width }, (_, c) => ({ wch: Math.min(50, Math.max(8, ...rows.map((row) => shown(row[c]) + 2))) }))
}

function sheetOf(rows: readonly (readonly Cell[])[], cellOf: (value: Cell, column: number) => XLSX.CellObject | null): XLSX.WorkSheet {
  const width = Math.max(1, ...rows.map((row) => row.length))
  const sheet: XLSX.WorkSheet = {}
  rows.forEach((row, r) =>
    row.forEach((value, c) => {
      const cell = cellOf(value, c)
      if (cell) sheet[XLSX.utils.encode_cell({ r, c })] = cell
    }),
  )
  sheet['!ref'] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: Math.max(0, rows.length - 1), c: width - 1 } })
  sheet['!cols'] = widths(rows, width)
  return sheet
}

function write(name: string, sheet: XLSX.WorkSheet): ArrayBuffer {
  const book = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(book, sheet, name)
  return XLSX.write(book, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer
}

/** 네 도구 파일: 시트 하나, 첫 줄은 칸 이름. 숫자는 숫자 칸, 나머지는 글자 칸(@) */
export function buildListExcel(tool: ListExcelTool, sheet: Cell[][]): ArrayBuffer {
  const ws = sheetOf(sheet, (value) => (typeof value === 'number' ? { t: 'n', v: value } : value === '' ? null : textCell(value)))
  return write(SHEET_NAMES[tool], ws)
}

/** 파일 이름: 날짜(YYYY-MM-DD)만 붙인다. 날짜가 아닌 글은 넣지 않는다 */
const fileName = (prefix: string, days: readonly string[]) => [prefix, ...days.filter((day) => isYmd(day))].join('_') + '.xlsx'

/** F-U명단_{시작}_{끝} · 예약문자명단_{고른 날} · 정기주사명단_{시작}_{끝} · 장기미방문명단_{시작}_{끝} */
export function listExcelName(tool: ListExcelTool, span: { from: string; to: string } | string): string {
  return fileName(FILE_PREFIX[tool], typeof span === 'string' ? [span] : [span.from, span.to])
}

// ── 리비짓 양식 파일(AC-9606.1·9606.2) ─────────────────────

const PHONE_COLUMN = REVISIT_COLUMNS.indexOf('전화번호')

/**
 * 시트 Receptions 하나, 첫 줄 10칸(REVISIT_COLUMNS 차례), 줄마다 10칸 글. 값은 앞뒤 빈칸을 빼고 전화번호는 줄표·빈칸을 뺀다.
 * 모든 값은 글자 칸(@), 빈 값은 칸을 두지 않는다(예약시간 빈칸 = 리비짓 '시간 미정'). 줄이 10칸 글이 아니면 던진다
 */
export function buildRevisitExcel(rows: readonly (readonly string[])[]): ArrayBuffer {
  for (const row of rows) {
    if (row.length !== REVISIT_COLUMNS.length || !row.every((value) => typeof value === 'string')) throw new RangeError('리비짓 줄은 10칸 글이어야 한다')
  }
  const ws = sheetOf([REVISIT_COLUMNS, ...rows], (value, c) => {
    const text = String(value).trim()
    const clean = c === PHONE_COLUMN ? phoneDigits(text) : text
    return clean === '' ? null : textCell(clean)
  })
  return write('Receptions', ws)
}

/** 리비짓캘린더_FU_{오늘}.xlsx · 리비짓캘린더_정기주사_{오늘}.xlsx */
export function revisitExcelName(tool: 'followup' | 'recall', today: string): string {
  return fileName(`리비짓캘린더_${tool === 'followup' ? 'FU' : '정기주사'}`, [today])
}

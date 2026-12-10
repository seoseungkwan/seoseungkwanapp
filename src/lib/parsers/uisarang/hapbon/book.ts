import * as XLSX from 'xlsx'
import { MAX_BYTES, MAX_ROWS, sniffFormat } from '@/lib/parsers/common'
import type { Cell, Grid } from '@/types/parse'

// 여러 장 xlsx 읽기 · 쓰기(specs/uis-merge design.md §7) [환자 자료 구역]. readGrid는 첫 장만 읽어 합본은 여기서 장마다 읽는다.
// 한도는 readGrid와 같다(50MB · 장마다 100만 줄). 합본은 늘 xlsx다. 칸 정리(빈 칸 → null · 줄 끝 빈 칸 떼기 · 빈 줄 빼기)도 readGrid와 같다.
// 쓰기: 글자 칸은 { t: 's', z: '@' }(앞 0 · = 시작 글이 그대로 남음), 숫자 칸은 { t: 'n' }, 빈 값은 칸을 두지 않는다(lib/patients/excel.ts와 같은 길)

/** 쓸 칸 값: 글자 · 숫자 · 빈칸(null — 빈 글자도 빈칸) */
export type BookValue = string | number | null
export type BookSheet = readonly [name: string, rows: ReadonlyArray<readonly BookValue[]>]

export type SheetsOutcome = { ok: true; sheets: Map<string, Grid> } | { ok: false; code: 'E-PARSE-TOO-BIG' | 'E-PARSE-UNREADABLE' }

const TOO_BIG = { ok: false, code: 'E-PARSE-TOO-BIG' } as const
const UNREADABLE = { ok: false, code: 'E-PARSE-UNREADABLE' } as const

const isBlank = (value: unknown) => value === null || value === undefined || value === ''

function toCell(value: unknown): Cell {
  if (typeof value === 'number' || typeof value === 'string') return value === '' ? null : value
  return isBlank(value) ? null : String(value)
}

function tidy(rows: unknown[][]): Grid {
  const grid: Grid = []
  for (const row of rows) {
    let end = row.length
    while (end > 0 && isBlank(row[end - 1])) end--
    if (end === 0) continue
    const cells: Cell[] = []
    for (let c = 0; c < end; c++) cells.push(toCell(row[c]))
    grid.push(cells)
  }
  return grid
}

/** xlsx의 장 이름들(장 내용은 읽지 않음). xlsx가 아니거나 못 열면 null */
export function sheetNames(bytes: Uint8Array): string[] | null {
  if (bytes.byteLength > MAX_BYTES || sniffFormat(bytes) !== 'xlsx') return null
  try {
    return XLSX.read(bytes, { type: 'array', bookSheets: true }).SheetNames
  } catch {
    return null
  }
}

/** xlsx 장 이름 → 칸 격자(빈 줄은 뺌). 예외 글에 파일 내용이 섞일 수 있어 번호만 돌려준다 */
export function readSheets(bytes: Uint8Array): SheetsOutcome {
  if (bytes.byteLength > MAX_BYTES) return TOO_BIG
  if (sniffFormat(bytes) !== 'xlsx') return UNREADABLE
  let book: XLSX.WorkBook
  try {
    book = XLSX.read(bytes, { type: 'array', sheetRows: MAX_ROWS + 1, cellDates: false })
  } catch {
    return UNREADABLE
  }
  const sheets = new Map<string, Grid>()
  for (const name of book.SheetNames) {
    const sheet = book.Sheets[name]
    if (sheet === undefined) continue
    // 잘렸으면 SheetJS가 원래 범위를 !fullref에 남긴다
    if (sheet['!fullref'] !== undefined) return TOO_BIG
    const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, raw: true, defval: null, blankrows: false })
    if (rows.length > MAX_ROWS) return TOO_BIG
    sheets.set(name, tidy(rows))
  }
  return { ok: true, sheets }
}

const textCell = (v: string): XLSX.CellObject => ({ t: 's', v, z: '@' })

function cellOf(value: BookValue): XLSX.CellObject | undefined {
  if (value === null || value === '') return undefined
  return typeof value === 'number' ? { t: 'n', v: value } : textCell(value)
}

/** 장들(차례 그대로) → xlsx 바이트 */
export function writeBook(sheets: readonly BookSheet[]): ArrayBuffer {
  const book = XLSX.utils.book_new()
  for (const [name, rows] of sheets) {
    const sheet = XLSX.utils.aoa_to_sheet(rows.map((row) => row.map(cellOf)))
    XLSX.utils.book_append_sheet(book, sheet, name)
  }
  return XLSX.write(book, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer
}

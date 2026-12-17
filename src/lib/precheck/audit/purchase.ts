import { utils } from 'xlsx'
import { compareYmd, monthRange, parseDateCell } from '@/lib/analytics/dates'
import type { AuditDrugClass, PurchaseColumn, PurchasePick, PurchaseResult } from '@/types/audit'
import type { Tables } from '@/types/precheck'
import { openBook } from '../sheet'
import { drugOf } from './drugs'

// 산 주사약(심평원 '의약품 입고 조회' 엑셀) 읽기와 파일 겹침(REQ-15305) [환자 자료 구역].
// 칸 이름을 모르는 파일이 있어 머리글에서 찾고, 못 찾으면 사람이 고른다

/** cls가 null이면 이름으로도 갈래를 모르는 줄(청구한 약의 이름과 같을 때만 쓴다) */
export type PurchaseLine = { key: string; name: string; cls: AuditDrugClass | null; known: boolean; qty: number; day: string }
/** from ~ to = 이 파일이 맡은 날짜. whole = 날짜 칸이 없어 사람이 달을 고른 파일 */
export type PurchaseFile = { name: string; from: string; to: string; whole: boolean; lines: PurchaseLine[] }
type Read = { state: 'ok'; count: number; unread: number } & Omit<PurchaseFile, 'name'>
type Cols = PurchasePick['cols']

const HEADS: [PurchaseColumn, RegExp, RegExp?][] = [
  ['code', /(?:제품|약품|표준|보험|EDI)코드/i],
  ['name', /제품명|약품명|^품명/],
  ['qty', /(?:입고|공급|구입)수량|^수량$/, /금액|단가/],
  ['date', /(?:입고|공급|거래|구입)(?:일자|일시|날짜|일$)/],
]
const SCAN_ROWS = 40

const text = (value: unknown) => String(value ?? '').trim()

function findCols(row: readonly unknown[]): Cols {
  const cols: Cols = {}
  row.forEach((cell, index) => {
    const head = text(cell).replace(/[\s()[\]·./_-]/g, '')
    const hit = HEADS.find(([name, yes, no]) => cols[name] === undefined && yes.test(head) && !no?.test(head))
    if (hit) cols[hit[0]] = index
  })
  return cols
}

const ready = (cols: Cols, month?: string) => (cols.code !== undefined || cols.name !== undefined) && cols.qty !== undefined && (cols.date !== undefined || month !== undefined)

/** 수 뒤에 붙은 단위('5 앰플' · '3EA')는 뗀다. 그 밖의 글('2 x 10')은 모르는 수량이다 */
function qtyOf(value: unknown): number | null {
  const digits = /^([-+]?\d*\.?\d+)[a-z가-힣]*$/i.exec(text(value).replace(/[,\s]/g, ''))
  return digits ? Number(digits[1]) : null
}
/** '2026년 10월 2일' · '26-10-05'처럼 적은 날짜도 읽는다 */
const dayOf = (value: unknown) =>
  parseDateCell(
    text(value)
      .replace(/^(\d{2,4})년\s*(\d{1,2})월\s*(\d{1,2})일/, '$1-$2-$3')
      .replace(/^(\d{4})\.\s*(\d{1,2})\.\s*(\d{1,2})\.?$/, '$1-$2-$3')
      .replace(/^(\d{2})(?=([-./])\d{1,2}\2\d{1,2}(?!\d))/, '20$1'),
  )
/** 이름 칸에 적힌 합계 줄 */
const TOTAL = /^(?:합|소|총|총합|누)계/
/** 숫자 칸으로 저장돼 앞의 0이 빠진 9자리 코드를 되살린다 */
const codeOf = (value: unknown) => text(value).replace(/\D/g, '').replace(/^\d{8}$/, '0$&')

/** 엑셀로 열 수 없거나 빈 파일이면 null. 칸을 못 찾았거나 읽은 줄이 없으면 사람이 칸을 고르게 한다 */
export function readPurchase(bytes: Uint8Array, pick: PurchasePick | null, tables: Tables): Read | Extract<PurchaseResult, { state: 'pick' }> | null {
  const book = openBook(bytes)
  // 13자리 코드는 보이는 글자(8.8E+12)가 아니라 값으로 읽는다
  const sheets = (book?.SheetNames ?? []).map((name) => utils.sheet_to_json<unknown[]>(book!.Sheets[name], { header: 1, raw: true, defval: '' }))
  let place: { sheet: number; header: number; cols: Cols } | null = pick
  if (!place) {
    let best = 0
    for (const [sheet, rows] of sheets.entries()) {
      for (const [header, row] of rows.slice(0, SCAN_ROWS).entries()) {
        const cols = findCols(row)
        const score = ready(cols) ? Infinity : Object.keys(cols).length * 1000 + row.filter((cell) => text(cell)).length
        if (score <= best) continue
        best = score
        place = { sheet, header, cols }
      }
    }
    if (!place) return null
  }

  const { sheet, header, cols } = place
  const rows = sheets[sheet] ?? []
  const heads = (rows[header] ?? []).map(text)
  const lines: PurchaseLine[] = []
  const days: string[] = []
  let unread = 0
  if (ready(cols, pick?.month)) {
    for (const row of rows.slice(header + 1)) {
      const at = (column: PurchaseColumn) => (cols[column] === undefined ? '' : row[cols[column]])
      const code = codeOf(at('code'))
      const name = text(at('name'))
      const qty = qtyOf(at('qty'))
      const day = cols.date === undefined ? monthRange(pick!.month!).from : dayOf(at('date'))
      if (!code && !name) continue
      if (qty === null || !day) {
        // 코드 칸이 있는 파일은 코드가 있는 줄만 약이다
        if (cols.code === undefined ? !TOTAL.test(name.replace(/\s/g, '')) : code) unread++
        continue
      }
      days.push(day)
      const drug = drugOf(code, name, tables)
      if (drug.cls || !drug.known) lines.push({ key: drug.key, name: name || code, cls: drug.cls, known: drug.known, qty, day })
    }
  }
  if (!days.length) return { state: 'pick', unread, sheet, header, heads, found: cols }
  days.sort(compareYmd)
  const whole = cols.date === undefined
  const range = whole ? monthRange(pick!.month!) : { from: days[0], to: days[days.length - 1] }
  return { state: 'ok', count: days.length, unread, ...range, whole, lines }
}

/**
 * 새 파일을 얹는다. 겹친 날짜는 새 파일만 쓴다(앞 파일의 줄이 빠진다).
 * 달을 고른 앞 파일은 줄마다 날짜를 몰라, 일부만 겹치면 가를 수 없다(clash: 새 파일을 받지 않는다)
 */
export function addPurchase(files: readonly PurchaseFile[], next: PurchaseFile): { files: PurchaseFile[]; overlap: boolean } | { clash: PurchaseFile } {
  const within = (day: string) => compareYmd(next.from, day) <= 0 && compareYmd(day, next.to) <= 0
  const covered = (file: PurchaseFile) => within(file.from) && within(file.to)
  const touched = files.filter((file) => compareYmd(file.from, next.to) <= 0 && compareYmd(next.from, file.to) <= 0)
  const clash = touched.find((file) => file.whole && !covered(file))
  if (clash) return { clash }
  const kept = files.filter((file) => !covered(file)).map((file) => ({ ...file, lines: file.lines.filter((line) => !within(line.day)) }))
  return { files: [...kept, next], overlap: touched.length > 0 }
}

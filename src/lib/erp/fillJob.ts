// ERP에 채울 숫자 쪽지 (spec erp-tab REQ-11415, design.md 5-1). 날짜별 집계 숫자와 병원 이름뿐이고 환자 정보는 없다.
// 웹이 만들어 도우미에 넘기고(erp.open), 도우미가 ERP 화면 프로그램(erp-fill)에 그대로 싣는다. 세 곳이 저마다 다시 본다:
// 웹 · erp-fill은 이 readFillJob, 도우미는 C# FillJobCheck(같은 규칙, 같은 보기 파일 fillJob.cases.test.json으로 시험).
// 이 파일은 아무것도 불러오지 않는다(erp-fill이 한 파일로 묶을 때 앱 코드가 딸려 가지 않게)

/** ERP 칸 자리: 업무일지 1 구역 > 줄 · 업무일지 2 묶음 > 줄 × 열 · 업무일지 2 낱칸. 글자는 ERP 화면 글자 그대로 */
export type Where =
  | { j: 1; box: string; row: string }
  | { j: 2; card: string; row: string; col: string }
  | { j: 2; field: string }

export type FillDay = {
  /** 'YYYY-MM-DD' */
  date: string
  /** 진료 0건: ERP에서 열지 않고 건너뛴다 */
  zero: boolean
  /** cells와 같은 차례. 쉼표 없는 정수 글자, 넣지 않을 칸은 null */
  values: (string | null)[]
}

export type FillJob = {
  v: 1
  id: string
  /** ERP 화면에서 사람이 같은 병원인지 보는 이름 */
  hospital: string
  source: 'bit' | 'uisarang'
  /** 목록을 쪽지로 만든 때(ms) */
  madeAt: number
  cells: Where[]
  /** 날짜 차례, 서로 다른 날 */
  days: FillDay[]
}

/** 도우미가 여는 ERP 화면 하나 */
export const ERP_URL = 'https://erp.minesolution.com/h/closing'

export const MAX_FILL_CELLS = 300
export const MAX_FILL_DAYS = 366
const MAX_ID = 64
const MAX_HOSPITAL = 60
const MAX_NAME = 40
const VALUE = /^-?[0-9]{1,15}$/
const DATE = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/
/** 제어 글자(줄 바꿈 · 탭 포함) */
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/

type Rec = Record<string, unknown>

function isRec(v: unknown): v is Rec {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

/** 열쇠가 정해 둔 것과 꼭 같은가(모자라도 더 있어도 거짓) */
function hasOnly(v: Rec, keys: readonly string[]): boolean {
  const own = Object.keys(v)
  return own.length === keys.length && keys.every((key) => Object.prototype.hasOwnProperty.call(v, key))
}

function isText(v: unknown, max: number): v is string {
  return typeof v === 'string' && v.length <= max && v.trim() !== '' && !CONTROL.test(v)
}

/** 달력에 있는 날 */
function isDate(v: unknown): v is string {
  if (typeof v !== 'string' || v.length !== 10 || !DATE.test(v)) return false
  const [y, m, d] = v.split('-').map(Number)
  if (y < 1900 || m < 1 || m > 12 || d < 1) return false
  const leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0
  return d <= [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1]
}

function isValue(v: unknown): v is string | null {
  return v === null || (typeof v === 'string' && v.length <= 16 && VALUE.test(v) && !CONTROL.test(v))
}

function readWhere(v: unknown): Where | null {
  if (!isRec(v)) return null
  if (v.j === 1 && hasOnly(v, ['j', 'box', 'row'])) {
    return isText(v.box, MAX_NAME) && isText(v.row, MAX_NAME) ? { j: 1, box: v.box, row: v.row } : null
  }
  if (v.j === 2 && hasOnly(v, ['j', 'card', 'row', 'col'])) {
    return isText(v.card, MAX_NAME) && isText(v.row, MAX_NAME) && isText(v.col, MAX_NAME)
      ? { j: 2, card: v.card, row: v.row, col: v.col }
      : null
  }
  if (v.j === 2 && hasOnly(v, ['j', 'field'])) return isText(v.field, MAX_NAME) ? { j: 2, field: v.field } : null
  return null
}

/** 칸 자리마다 하나뿐인 글자 열쇠 */
export function whereKey(where: Where): string {
  if (where.j === 1) return JSON.stringify([1, where.box, where.row])
  return JSON.stringify('field' in where ? [2, where.field] : [2, where.card, where.row, where.col])
}

export function sameWhere(a: Where, b: Where): boolean {
  return whereKey(a) === whereKey(b)
}

/** 쪽지 검사: 모양 · 개수 · 글자를 모두 보고 새 물건으로 돌려준다. 하나라도 틀리거나 모르는 칸이 있으면 null */
export function readFillJob(raw: unknown): FillJob | null {
  if (!isRec(raw) || !hasOnly(raw, ['v', 'id', 'hospital', 'source', 'madeAt', 'cells', 'days'])) return null
  const { v, id, hospital, source, madeAt } = raw
  if (v !== 1 || !isText(id, MAX_ID) || !isText(hospital, MAX_HOSPITAL)) return null
  if (source !== 'bit' && source !== 'uisarang') return null
  if (typeof madeAt !== 'number' || !Number.isSafeInteger(madeAt) || madeAt < 0) return null

  if (!Array.isArray(raw.cells) || raw.cells.length < 1 || raw.cells.length > MAX_FILL_CELLS) return null
  const cells: Where[] = []
  const seen = new Set<string>()
  for (const item of raw.cells) {
    const where = readWhere(item)
    if (where === null || seen.has(whereKey(where))) return null
    seen.add(whereKey(where))
    cells.push(where)
  }

  if (!Array.isArray(raw.days) || raw.days.length < 1 || raw.days.length > MAX_FILL_DAYS) return null
  const days: FillDay[] = []
  for (const item of raw.days) {
    if (!isRec(item) || !hasOnly(item, ['date', 'zero', 'values'])) return null
    const { date, zero, values } = item
    if (!isDate(date) || typeof zero !== 'boolean') return null
    if (days.length > 0 && date <= days[days.length - 1].date) return null
    if (!Array.isArray(values) || values.length !== cells.length || !values.every(isValue)) return null
    days.push({ date, zero, values: [...values] })
  }
  return { v: 1, id, hospital, source, madeAt, cells, days }
}

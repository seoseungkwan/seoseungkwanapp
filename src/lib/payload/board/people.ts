import type { PeopleTotals } from '@/lib/analytics/board'

// 원장님·치료사 탭 합계 몸 검사(spec stats-board AC-10007.2 · REQ-10015, 환자 자료 구역). 공통 검사(index.ts — 차트번호 모양 글 ·
// 날짜 줄 · 유한한 수 · 12겹)를 지난 뒤 부른다. 정해 둔 열쇠 · 칸 모양만 받고 하나라도 다르면 거짓(저장본 board 줄을 통째로 버림)

type Rec = Record<string, unknown>
const MONTH = /^\d{4}-\d{2}$/
const DAY = /^\d{4}-\d{2}-\d{2}$/
const HOURS = 10

const isRec = (value: unknown): value is Rec => typeof value === 'object' && value !== null && !Array.isArray(value)
const isInt = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value)
const isCount = (value: unknown) => isInt(value) && value >= 0
const isAmount = (value: unknown) => value === null || isInt(value)
const isName = (value: unknown) => typeof value === 'string'
/** 열쇠가 꼭 이것들뿐(빠짐 · 더함 없음) */
const keysAre = (value: Rec, keys: readonly string[]) => Object.keys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key))
const listOf = (value: unknown, check: (item: unknown) => boolean) => Array.isArray(value) && value.every(check)
const recordOf = (value: unknown, check: (item: unknown) => boolean) => isRec(value) && Object.values(value).every(check)

const isDoc = (v: unknown) =>
  isRec(v) &&
  keysAre(v, ['name', 'patients', 'newPatients', 'visits', 'days', 'amount', 'nonPay']) &&
  isName(v.name) &&
  isCount(v.patients) &&
  isCount(v.newPatients) &&
  isCount(v.visits) &&
  isCount(v.days) &&
  isAmount(v.amount) &&
  isAmount(v.nonPay)
const isRxDoc = (v: unknown) =>
  isRec(v) &&
  keysAre(v, ['name', 'patients', 'newPatients', 'visits', 'amount']) &&
  isName(v.name) &&
  isCount(v.patients) &&
  isCount(v.newPatients) &&
  isCount(v.visits) &&
  isAmount(v.amount)
const isHourRow = (v: unknown) =>
  isRec(v) && keysAre(v, ['name', 'days', 'cells']) && isName(v.name) && isCount(v.days) && Array.isArray(v.cells) && v.cells.length === HOURS && v.cells.every(isCount)
const isLong = (v: unknown) =>
  v === null ||
  (isRec(v) && keysAre(v, ['n', 'docs']) && isCount(v.n) && listOf(v.docs, (d) => isRec(d) && keysAre(d, ['name', 'n']) && isName(d.name) && isCount(d.n)))
const isOnceMonth = (v: unknown) =>
  isRec(v) &&
  keysAre(v, ['month', 'settled', 'docs']) &&
  typeof v.month === 'string' &&
  MONTH.test(v.month) &&
  typeof v.settled === 'boolean' &&
  listOf(v.docs, (d) => isRec(d) && keysAre(d, ['name', 'newPatients', 'once']) && isName(d.name) && isCount(d.newPatients) && isCount(d.once))

const CELL_KEYS = ['days', 'fresh', 'freshInj', 'again', 'againInj', 'amount'] as const
const isCell = (v: unknown) =>
  isRec(v) &&
  Object.keys(v).every((key) => (CELL_KEYS as readonly string[]).includes(key) || key === 'once') &&
  CELL_KEYS.every((key) => (key === 'amount' ? isInt(v[key]) : isCount(v[key]))) &&
  (v.once === undefined || isCount(v.once))
const isDay = (v: unknown) => typeof v === 'string' && DAY.test(v)
const isInjMonth = (v: unknown) =>
  isRec(v) &&
  keysAre(v, ['month', 'from', 'to', 'last', 'weeks', 'doctors', 'total']) &&
  typeof v.month === 'string' &&
  MONTH.test(v.month) &&
  isDay(v.from) &&
  isDay(v.to) &&
  isDay(v.last) &&
  listOf(v.weeks, (w) => isRec(w) && keysAre(w, ['from', 'to', 'loaded']) && isDay(w.from) && isDay(w.to) && typeof w.loaded === 'boolean') &&
  listOf(v.doctors, (d) => isRec(d) && keysAre(d, ['name', 'weeks', 'total']) && isName(d.name) && listOf(d.weeks, (c) => c === null || isCell(c)) && isCell(d.total)) &&
  isCell(v.total)
const isInj = (v: unknown) => isRec(v) && keysAre(v, ['group', 'sum', 'weeks']) && isName(v.group) && isInjMonth(v.sum) && listOf(v.weeks, isInjMonth)
const isStaff = (v: unknown) =>
  isRec(v) && keysAre(v, ['staff', 'n', 'amount', 'groups']) && isName(v.staff) && isCount(v.n) && isAmount(v.amount) && recordOf(v.groups, isCount)

const TOP = ['docs', 'rx', 'long', 'hours', 'once', 'inj', 'staff'] as const

export function checkPeopleTotals(value: unknown): value is PeopleTotals | null {
  if (value === null) return true
  if (!isRec(value) || !keysAre(value, TOP)) return false
  const { hours, once } = value
  return (
    listOf(value.docs, isDoc) &&
    recordOf(value.rx, (rows) => listOf(rows, isRxDoc)) &&
    isLong(value.long) &&
    isRec(hours) &&
    keysAre(hours, ['docs', 'rx']) &&
    listOf(hours.docs, isHourRow) &&
    recordOf(hours.rx, (rows) => listOf(rows, isHourRow)) &&
    isRec(once) &&
    keysAre(once, ['all', 'rx']) &&
    listOf(once.all, isOnceMonth) &&
    recordOf(once.rx, (rows) => listOf(rows, isOnceMonth)) &&
    listOf(value.inj, isInj) &&
    listOf(value.staff, isStaff)
  )
}

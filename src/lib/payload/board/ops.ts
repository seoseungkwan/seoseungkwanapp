import { isDocKey } from '@/lib/analytics/board/docKey'
import { OPS_BINS, OPS_FIRST_HOUR, OPS_LAST_HOUR, type OpsTotals } from '@/lib/analytics/board/ops'
import { isMonth } from '@/lib/analytics/dates'
import { checkStayTotals } from './stays'

// 운영·예약 탭 board 합계 모양 검사(spec stats-board AC-10007.2 · REQ-10016, 환자 자료 구역). 공통 검사(차트번호 모양 글 · 날짜 줄 ·
// 유한한 수)는 index.ts가 먼저 했다. 여기서는 정해 둔 열쇠 · 칸 수 · 범위 · 원장님 칸 열쇠('d:' + 코드, AC-10026.1)만 본다 — 하나라도 틀리면 거짓(몸 전체를 버린다).
// 의사랑 예약으로 센 줄에만 uisRsv 칸(달 합 · 다음 예약 수)이 하나 더 있다(specs/uis-helper REQ-18119).
// 열쇠는 옛 줄의 넷이거나 새 판의 넷 + stays · prevStays(환자가 머문 시간, new-stay AC-10906.1 — 둘 다 있어야 함, 값은 null 또는 payload/board/stays.ts 검사)

type Obj = Record<string, unknown>
const isObj = (value: unknown): value is Obj => typeof value === 'object' && value !== null && !Array.isArray(value)
const isCount = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value >= 0
const keysAre = (value: Obj, keys: readonly string[]) => Object.keys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key))
const isWeek = (value: unknown) => Array.isArray(value) && value.length === 7 && value.every(isCount)
const isKey = (key: string) => key.length >= 1 && key.length <= 80

/** [요일 1~7, 칸 lo~hi, 건 1 이상] 목록 */
const isCells = (value: unknown, lo: number, hi: number) =>
  Array.isArray(value) &&
  value.every(
    (cell) =>
      Array.isArray(cell) &&
      cell.length === 3 &&
      isCount(cell[0]) &&
      cell[0] >= 1 &&
      cell[0] <= 7 &&
      isCount(cell[1]) &&
      cell[1] >= lo &&
      cell[1] <= hi &&
      isCount(cell[2]) &&
      cell[2] >= 1,
  )

const isMinCount = (value: unknown) => isObj(value) && keysAre(value, ['n', 'wd', 'mn']) && isCount(value.n) && isWeek(value.wd) && isCells(value.mn, 0, OPS_BINS - 1)
const isHourCount = (value: unknown) =>
  isObj(value) && keysAre(value, ['n', 'wd', 'hr']) && isCount(value.n) && isWeek(value.wd) && isCells(value.hr, OPS_FIRST_HOUR, OPS_LAST_HOUR)
const isMap = (value: unknown, item: (x: unknown) => boolean) => isObj(value) && Object.entries(value).every(([key, x]) => isKey(key) && item(x))
const isDocMap = (value: unknown, item: (x: unknown) => boolean) => isMap(value, item) && Object.keys(value as Obj).every(isDocKey)

const VISIT_KEYS = ['open', 'all', 'byDoc', 'byRx', 'byDocRx'] as const

function isVisits(value: unknown): boolean {
  if (value === null) return true
  return (
    isObj(value) &&
    keysAre(value, VISIT_KEYS) &&
    isWeek(value.open) &&
    isMinCount(value.all) &&
    isDocMap(value.byDoc, isMinCount) &&
    isMap(value.byRx, isHourCount) &&
    isDocMap(value.byDocRx, (inner) => isMap(inner, isHourCount))
  )
}

function isPrevVisits(value: unknown): boolean {
  if (value === null) return true
  return (
    isObj(value) &&
    keysAre(value, VISIT_KEYS) &&
    isWeek(value.open) &&
    isMinCount(value.all) &&
    isDocMap(value.byDoc, isMinCount) &&
    isMap(value.byRx, isCount) &&
    isDocMap(value.byDocRx, (inner) => isMap(inner, isCount))
  )
}

function isAppts(value: unknown): boolean {
  if (value === null) return true
  return (
    isObj(value) &&
    keysAre(value, ['visits', 'booked', 'noshow', 'lost', 'lead']) &&
    isCount(value.visits) &&
    isCount(value.booked) &&
    value.booked <= value.visits &&
    isCount(value.noshow) &&
    (value.lost === null || isCount(value.lost)) &&
    Array.isArray(value.lead) &&
    value.lead.length === 5 &&
    value.lead.every(isCount)
  )
}

const OPS_KEYS = ['arrivals', 'prevArrivals', 'appts', 'prevAppts'] as const
const isStays = (value: unknown) => value === null || checkStayTotals(value)

const RSV_MONTHS = 12
const isPart = (part: unknown, whole: unknown) => isCount(part) && isCount(whole) && part <= whole
function isUisRsv(value: unknown): boolean {
  if (!isObj(value) || !keysAre(value, ['months', 'next']) || !isObj(value.months)) return false
  const { months, next } = value
  const list = Object.entries(months)
  return (
    list.length <= RSV_MONTHS &&
    list.every(([month, sums]) => isMonth(month) && Array.isArray(sums) && sums.length === 2 && isPart(sums[1], sums[0])) &&
    (next === null || (isObj(next) && keysAre(next, ['fresh', 'booked']) && isPart(next.booked, next.fresh)))
  )
}

export function checkOpsTotals(whole: unknown): whole is OpsTotals | null {
  if (whole === null) return true
  if (!isObj(whole)) return false
  const { uisRsv, ...value } = whole
  return (
    (!Object.hasOwn(whole, 'uisRsv') || isUisRsv(uisRsv)) &&
    (keysAre(value, OPS_KEYS) || (keysAre(value, [...OPS_KEYS, 'stays', 'prevStays']) && isStays(value.stays) && isStays(value.prevStays))) &&
    isVisits(value.arrivals) &&
    isPrevVisits(value.prevArrivals) &&
    isAppts(value.appts) &&
    isAppts(value.prevAppts)
  )
}

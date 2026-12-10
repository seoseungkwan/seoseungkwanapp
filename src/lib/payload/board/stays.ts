import { STAY_FIRST_HOUR, STAY_KINDS, STAY_LAST_HOUR, STAY_MAX_MINUTES, type StayTotals } from '@/lib/analytics/board/stays'

// 환자가 머문 시간 합계 모양 검사(spec new-stay AC-10906.2, 환자 자료 구역). 운영 합계 ops.stays · prevStays 칸 하나를 본다.
// 공통 검사(차트번호 모양 글 · 날짜 줄 · 유한한 수)는 index.ts가 먼저 했다. 여기서는 열쇠 · 칸 수 · 숫자 규칙만 본다 — 하나라도 틀리면 거짓
// - 종류 넷 · 요일 일곱 · 시간 열 칸, 건수 · 합은 0 이상 정수, 가운데값은 0건이면 null · 아니면 0~1439
// - 1시간 넘게 ≤ 건수, 요일 칸 · 시간 칸 건수 합 ≤ 그 종류 건수, all = 전체 건수 + noPay + noView + withSkip

type Obj = Record<string, unknown>
const isObj = (value: unknown): value is Obj => typeof value === 'object' && value !== null && !Array.isArray(value)
const isCount = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value >= 0
const keysAre = (value: Obj, keys: readonly string[]) => Object.keys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key))
const isMedian = (med: unknown, n: number) => (n === 0 ? med === null : typeof med === 'number' && Number.isFinite(med) && med >= 0 && med <= STAY_MAX_MINUTES)

const isType = (value: unknown): value is Obj & { n: number } =>
  isObj(value) &&
  keysAre(value, ['n', 'med', 'sum', 'over']) &&
  isCount(value.n) &&
  isCount(value.sum) &&
  isCount(value.over) &&
  value.over <= value.n &&
  isMedian(value.med, value.n)

const isBar = (value: unknown): value is Obj & { n: number } => isObj(value) && keysAre(value, ['n', 'med']) && isCount(value.n) && isMedian(value.med, value.n)

/** [종류 4][칸 width] 막대이고 종류마다 칸 건수 합이 그 종류 건수 이하 */
function isGrid(value: unknown, width: number, types: readonly { n: number }[]): boolean {
  return (
    Array.isArray(value) &&
    value.length === STAY_KINDS &&
    value.every(
      (cells: unknown, kind) =>
        Array.isArray(cells) &&
        cells.length === width &&
        cells.every(isBar) &&
        (cells as { n: number }[]).reduce((sum, cell) => sum + cell.n, 0) <= types[kind]!.n,
    )
  )
}

export function checkStayTotals(value: unknown): value is StayTotals {
  if (!isObj(value) || !keysAre(value, ['all', 'noPay', 'noView', 'withSkip', 'types', 'days', 'hours'])) return false
  const { all, noPay, noView, withSkip, types } = value
  if (!isCount(all) || !isCount(noPay) || !isCount(noView) || !isCount(withSkip)) return false
  if (!Array.isArray(types) || types.length !== STAY_KINDS || !types.every(isType)) return false
  return isGrid(value.days, 7, types) && isGrid(value.hours, STAY_LAST_HOUR - STAY_FIRST_HOUR + 1, types) && all === types[0]!.n + noPay + noView + withSkip
}

import { isDocKey } from '@/lib/analytics/board/docKey'
import type { InsuranceKind, PatientsTotals } from '@/lib/analytics/board/patients'

// 환자 탭 board 합계 모양 검사(spec stats-board AC-10007.2, 환자 자료 구역). 공통 검사(열쇠 · 차트번호 모양 글 · 날짜 줄)는 index.ts가 먼저 한다.
// null = 그 탭을 세지 못함(늘 받는다). 그 밖에는 lib/analytics/board/patients.ts PatientsTotals 모양만 받는다(열쇠가 꼭 맞고, 수는 정수,
// 사람 · 건 수는 0 이상, 금액은 음수도 됨(환불), 원장님 칸 열쇠는 'd:' + 코드(AC-10026.1)). 셈 파일을 불러오지 않으려 보험 종류 이름을 여기 다시 적는다(타입으로 맞춘다)

const INSURANCE: ReadonlySet<string> = new Set<InsuranceKind>(['건강보험', '자동차보험', '산재', '의료급여', '그 밖'])
const BUCKETS: ReadonlySet<string> = new Set<PatientsTotals['bucket']>(['day', 'week', 'month'])
const YMD = /^\d{4}-\d{2}-\d{2}$/
const HEAT_ROWS = 6
const HEAT_COLS = 9
const TIERS = 4

type Check = (x: unknown) => boolean
type Fields = Record<string, unknown>

const isFields = (x: unknown): x is Fields => typeof x === 'object' && x !== null && !Array.isArray(x)
const hasKeys = (x: unknown, keys: readonly string[]): x is Fields =>
  isFields(x) && Object.keys(x).length === keys.length && keys.every((key) => Object.hasOwn(x, key))
const isCount: Check = (x) => Number.isSafeInteger(x) && (x as number) >= 0
const isAmount: Check = (x) => Number.isSafeInteger(x)
const orNull = (check: Check): Check => (x) => x === null || check(x)
const isText: Check = (x) => typeof x === 'string'
const isYmd: Check = (x) => typeof x === 'string' && YMD.test(x)
const tuple = (...checks: Check[]): Check => (x) => Array.isArray(x) && x.length === checks.length && checks.every((check, i) => check(x[i]))
const listOf = (check: Check, length?: number): Check => (x) => Array.isArray(x) && (length === undefined || x.length === length) && x.every(check)
const recordOf = (check: Check): Check => (x) => isFields(x) && Object.values(x).every(check)
const docRecordOf = (check: Check): Check => (x) => isFields(x) && Object.entries(x).every(([key, item]) => isDocKey(key) && check(item))

const isCountTuple = (n: number) => listOf(isCount, n)
const isMixLite: Check = (x) =>
  hasKeys(x, ['people', 'age', 'insurance', 'town']) &&
  isCount(x.people) &&
  [x.age, x.insurance, x.town].every(listOf(tuple(isText, isCount)))
const isMixPair: Check = (x) => hasKeys(x, ['all', 'new']) && isMixLite(x.all) && isMixLite(x.new)
const isSexPair: Check = (x) => hasKeys(x, ['all', 'new']) && isCountTuple(3)(x.all) && isCountTuple(3)(x.new)
const isSplitLine = tuple((x) => typeof x === 'string' && x.startsWith('code:') && x.length > 5, orNull(isText), isCount, isCount)

function isCut(x: unknown, buckets: number): boolean {
  return (
    hasKeys(x, ['now', 'prev', 'value', 'series', 'heat', 'heatUnknown', 'sex', 'mix', 'split']) &&
    isCountTuple(4)(x.now) &&
    orNull(isCountTuple(4))(x.prev) &&
    orNull(tuple(isCount, isAmount, isCount))(x.value) &&
    listOf(isCountTuple(3), buckets)(x.series) &&
    listOf(isCountTuple(HEAT_COLS), HEAT_ROWS)(x.heat) &&
    isCount(x.heatUnknown) &&
    orNull(isSexPair)(x.sex) &&
    orNull(isMixPair)(x.mix) &&
    orNull(listOf(isSplitLine))(x.split)
  )
}

const isBandRow = tuple(isText, isCount, isCount, isCount, orNull(isAmount))
const isAgeRxRow = tuple(isText, isCount, isCount, recordOf(isCount))
const isInsRow = tuple((x) => typeof x === 'string' && INSURANCE.has(x), isCount, isCount, orNull(isAmount))
const isRevisit: Check = (x) => hasKeys(x, ['from', 'to', 'age', 'town']) && isYmd(x.from) && isYmd(x.to) && listOf(isBandRow)(x.age) && listOf(isBandRow)(x.town)
const isTiers: Check = (x) =>
  hasKeys(x, ['from', 'to', 'people', 'amount', 'cells']) &&
  isYmd(x.from) &&
  isYmd(x.to) &&
  isCount(x.people) &&
  orNull(isAmount)(x.amount) &&
  listOf(tuple(isCount, orNull(isAmount)), TIERS)(x.cells)
const isDoc: Check = (x) =>
  hasKeys(x, ['revisit', 'ageRx', 'insurance', 'auto', 'tiers']) &&
  isRevisit(x.revisit) &&
  listOf(isAgeRxRow)(x.ageRx) &&
  listOf(isInsRow)(x.insurance) &&
  tuple(isCount, isCount, orNull(isAmount), orNull(isAmount))(x.auto) &&
  isTiers(x.tiers)

export function checkPatientsTotals(value: unknown): value is PatientsTotals | null {
  if (value === null) return true
  if (!hasKeys(value, ['v', 'range', 'bucket', 'buckets', 'sexKnown', 'paysKnown', 'all', 'byRx', 'byDoc', 'byDocRx', 'doc'])) return false
  if (value.v !== 1 || typeof value.bucket !== 'string' || !BUCKETS.has(value.bucket)) return false
  if (!hasKeys(value.range, ['from', 'to']) || !isYmd(value.range.from) || !isYmd(value.range.to)) return false
  if (!listOf(isText)(value.buckets) || typeof value.sexKnown !== 'boolean' || typeof value.paysKnown !== 'boolean') return false
  const buckets = (value.buckets as unknown[]).length
  const cut: Check = (x) => isCut(x, buckets)
  return (
    cut(value.all) &&
    recordOf(cut)(value.byRx) &&
    docRecordOf(cut)(value.byDoc) &&
    docRecordOf(recordOf(cut))(value.byDocRx) &&
    hasKeys(value.doc, ['all', 'byDoc']) &&
    isDoc(value.doc.all) &&
    docRecordOf(isDoc)(value.doc.byDoc)
  )
}

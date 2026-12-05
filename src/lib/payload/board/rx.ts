import { isYmd } from '@/lib/analytics/dates'
import { BODY_PARTS } from '@/lib/analytics/board/bodyParts'
import { isDocKey } from '@/lib/analytics/board/docKey'
import { DX_MIN_PATIENTS, DX_TOP, type RxTotals } from '@/lib/analytics/board/rx'

// 진료·처방 탭 board 합계 모양 검사(spec stats-board AC-10007.2 · AC-10024.1, 환자 자료 구역). 공통 검사(index.ts)가 먼저 지난 값만 온다.
// 열쇠는 정해 둔 것만, 수는 0 이상 정수(매출 금액만 음수 정수 가능), 줄 열쇠는 묶음 열쇠 · 'code:' 코드, 원장님 열쇠는 'd:' + 코드(docKey, AC-10026.1),
// 상병 부위는 아홉 칸이 표 차례 그대로, 기타 코드는 환자 5명 이상만 10개까지다

type Fields = Record<string, unknown>

const GROUP_KEY = /^t[0-9a-f]{16}$/
const CODE_KEY = /^code:[^\s]{1,40}$/
const MAX_LINES = 2000
const MAX_DOCTORS = 50

const isFields = (x: unknown): x is Fields => typeof x === 'object' && x !== null && !Array.isArray(x)
const hasKeys = (x: Fields, keys: readonly string[]) => {
  const own = Object.keys(x)
  return own.length === keys.length && keys.every((key) => Object.hasOwn(x, key))
}
const count = (x: unknown) => Number.isSafeInteger(x) && (x as number) >= 0
const won = (x: unknown) => Number.isSafeInteger(x)
const isPairKey = (key: string) => {
  const [a, b, ...rest] = key.split('>')
  return rest.length === 0 && a !== undefined && b !== undefined && GROUP_KEY.test(a) && GROUP_KEY.test(b) && a !== b
}

function countRecord(x: unknown, keyOk: (key: string) => boolean): boolean {
  if (!isFields(x)) return false
  const entries = Object.entries(x)
  return entries.length <= MAX_LINES && entries.every(([key, value]) => keyOk(key) && count(value))
}

const LINE_KEYS = ['patients', 'newPatients', 'visits', 'returning', 'prevVisits', 'cohort', 'back7', 'back14', 'back30', 'once'] as const

function checkLine(x: unknown): boolean {
  if (!isFields(x) || !hasKeys(x, LINE_KEYS)) return false
  return LINE_KEYS.every((key) => (key === 'prevVisits' ? x[key] === null || count(x[key]) : count(x[key])))
}

function checkPairs(x: unknown): boolean {
  return isFields(x) && hasKeys(x, ['base', 'pairs']) && countRecord(x.base, (key) => GROUP_KEY.test(key)) && countRecord(x.pairs, isPairKey)
}

function checkPart(x: unknown, id: string): boolean {
  if (!isFields(x) || !hasKeys(x, ['part', 'patients', 'amount', 'visits', 'groups'])) return false
  return x.part === id && count(x.patients) && won(x.amount) && count(x.visits) && countRecord(x.groups, (key) => GROUP_KEY.test(key))
}

function checkOtherCode(x: unknown): boolean {
  if (!isFields(x) || !hasKeys(x, ['code', 'patients'])) return false
  return typeof x.code === 'string' && x.code.length >= 1 && x.code.length <= 40 && count(x.patients) && (x.patients as number) >= DX_MIN_PATIENTS
}

function checkDx(x: unknown): boolean {
  if (x === null) return true
  if (!isFields(x) || !hasKeys(x, ['parts', 'other'])) return false
  const { parts, other } = x
  if (!Array.isArray(parts) || parts.length !== BODY_PARTS.length) return false
  if (!parts.every((part, i) => checkPart(part, BODY_PARTS[i]!.id))) return false
  if (!isFields(other) || !hasKeys(other, ['codes', 'restCodes', 'restPatients'])) return false
  return Array.isArray(other.codes) && other.codes.length <= DX_TOP && other.codes.every(checkOtherCode) && count(other.restCodes) && count(other.restPatients)
}

function checkSet(x: unknown): boolean {
  if (!isFields(x) || !hasKeys(x, ['lines', 'plain', 'together', 'flow', 'dx'])) return false
  const { lines, plain } = x
  if (!isFields(lines)) return false
  const entries = Object.entries(lines)
  if (entries.length > MAX_LINES || !entries.every(([key, line]) => (GROUP_KEY.test(key) || CODE_KEY.test(key)) && checkLine(line))) return false
  if (!isFields(plain) || !hasKeys(plain, ['visits', 'plain']) || !count(plain.visits) || !count(plain.plain)) return false
  return checkPairs(x.together) && checkPairs(x.flow) && checkDx(x.dx)
}

function checkCohort(x: unknown): boolean {
  if (x === null) return true
  return isFields(x) && hasKeys(x, ['from', 'to']) && typeof x.from === 'string' && typeof x.to === 'string' && isYmd(x.from) && isYmd(x.to)
}

export function checkRxTotals(value: unknown): value is RxTotals | null {
  if (value === null) return true
  if (!isFields(value) || !hasKeys(value, ['cohort', 'all', 'byDoc'])) return false
  if (!checkCohort(value.cohort) || !checkSet(value.all)) return false
  const { byDoc } = value
  if (!isFields(byDoc)) return false
  const doctors = Object.entries(byDoc)
  return doctors.length <= MAX_DOCTORS && doctors.every(([key, set]) => isDocKey(key) && checkSet(set))
}

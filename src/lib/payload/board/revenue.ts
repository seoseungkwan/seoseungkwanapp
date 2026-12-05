import { isDocKey } from '@/lib/analytics/board/docKey'
import type { RevenueTotals } from '@/lib/analytics/board/revenue'

// 매출 탭 board 합계 모양 검사(spec stats-board AC-10007.2, 환자 자료 구역). 공통 검사(열쇠 · 차트번호 모양 글 · 날짜 줄)는 index.ts가 먼저 한다.
// null = 그 탭을 세지 못함(늘 받는다). 그 밖에는 lib/analytics/board/revenue.ts의 RevenueTotals 모양만 받는다:
// 정해 둔 열쇠만, 건수 · 날 수는 0 이상 정수, 금액은 정수(돌려준 돈이 있으면 음수일 수 있다), 요일 7칸 · 시 24칸 · 구간 4칸 · 쏠림 3칸,
// 추이 칸 수 = 칸 이름 수, 칸 이름은 하루 · 주면 'M/D', 달이면 'YYYY-MM', 원장님 칸 열쇠는 'd:' + 코드(AC-10026.1)

type Obj = Record<string, unknown>

const DAY_LABEL = /^\d{1,2}\/\d{1,2}$/
const MONTH_LABEL = /^\d{4}-\d{2}$/
const MAX_SLOTS = 400
const SCOPE_KEYS = ['rev', 'visits', 'days', 'wdDays', 'wdRev', 'wdVisits', 'hourRev', 'trend', 'prev'] as const
const MAIN_KEYS = [...SCOPE_KEYS, 'bands', 'nonPay', 'mix', 'prevMix'] as const

const isObj = (value: unknown): value is Obj => typeof value === 'object' && value !== null && !Array.isArray(value)
const hasKeys = (value: Obj, keys: readonly string[]) => Object.keys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key))
const isMoney = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value)
const isCount = (value: unknown) => isMoney(value) && value >= 0
const moneyList = (value: unknown, length: number) => Array.isArray(value) && value.length === length && value.every(isMoney)
const countList = (value: unknown, length: number) => Array.isArray(value) && value.length === length && value.every(isCount)

function prevOk(value: unknown): boolean {
  if (value === null) return true
  return isObj(value) && hasKeys(value, ['rev', 'visits', 'days', 'wdDays']) && isMoney(value.rev) && isCount(value.visits) && isCount(value.days) && countList(value.wdDays, 7)
}

function scopeFields(value: Obj, slots: number): boolean {
  return (
    isMoney(value.rev) &&
    isCount(value.visits) &&
    isCount(value.days) &&
    countList(value.wdDays, 7) &&
    moneyList(value.wdRev, 7) &&
    countList(value.wdVisits, 7) &&
    moneyList(value.hourRev, 24) &&
    moneyList(value.trend, slots) &&
    prevOk(value.prev)
  )
}

const scopeOk = (value: unknown, slots: number) => isObj(value) && hasKeys(value, SCOPE_KEYS) && scopeFields(value, slots)

function mixOk(value: unknown): boolean {
  return isObj(value) && Object.values(value).every((cell) => Array.isArray(cell) && cell.length === 2 && isCount(cell[0]) && isMoney(cell[1]))
}

function mainOk(value: unknown, slots: number): boolean {
  if (!isObj(value) || !hasKeys(value, MAIN_KEYS) || !scopeFields(value, slots)) return false
  const { bands } = value
  return (
    isObj(bands) &&
    hasKeys(bands, ['counts', 'amounts']) &&
    countList(bands.counts, 4) &&
    moneyList(bands.amounts, 4) &&
    (value.nonPay === null || isMoney(value.nonPay)) &&
    mixOk(value.mix) &&
    (value.prevMix === null || mixOk(value.prevMix))
  )
}

const mapOf = (value: unknown, ok: (item: unknown) => boolean) => isObj(value) && Object.values(value).every(ok)
const docMap = (value: unknown, ok: (item: unknown) => boolean) => isObj(value) && Object.entries(value).every(([key, item]) => isDocKey(key) && ok(item))

function spreadOk(value: unknown): boolean {
  if (value === null) return true
  return isObj(value) && hasKeys(value, ['patients', 'total', 'top']) && isCount(value.patients) && isMoney(value.total) && moneyList(value.top, 3)
}

export function checkRevenueTotals(value: unknown): value is RevenueTotals | null {
  if (value === null) return true
  if (!isObj(value) || !hasKeys(value, ['unit', 'labels', 'all', 'byRx', 'byDoc', 'byDocRx', 'spread'])) return false
  const { unit, labels } = value
  if (unit !== 'day' && unit !== 'week' && unit !== 'month') return false
  const label = unit === 'month' ? MONTH_LABEL : DAY_LABEL
  if (!Array.isArray(labels) || labels.length === 0 || labels.length > MAX_SLOTS) return false
  if (!labels.every((item) => typeof item === 'string' && label.test(item))) return false
  const slots = labels.length
  return (
    mainOk(value.all, slots) &&
    mapOf(value.byRx, (item) => scopeOk(item, slots)) &&
    docMap(value.byDoc, (item) => mainOk(item, slots)) &&
    docMap(value.byDocRx, (byKey) => mapOf(byKey, (item) => scopeOk(item, slots))) &&
    spreadOk(value.spread)
  )
}

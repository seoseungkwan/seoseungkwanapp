import { isDocKey } from '@/lib/analytics/board/docKey'
import type { RetentionTotals } from '@/lib/analytics/board/retention'

// 재방문·이탈 탭 board 합계 모양 검사(spec stats-board AC-10007.2, 환자 자료 구역). 공통 검사(열쇠 · 차트번호 모양 글 · 날짜 줄 · 유한한 수)는
// index.ts가 먼저 했다. 여기서는 정해 둔 열쇠가 다 있고 모르는 열쇠가 없는지, 수는 0 이상인지, 달 열쇠는 'YYYY-MM'인지,
// 원장님 칸 열쇠는 'd:' + 코드인지(AC-10026.1)만 본다

type Check = (value: unknown) => boolean

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const count: Check = (value) => typeof value === 'number' && Number.isFinite(value) && value >= 0
const countOrNull: Check = (value) => value === null || count(value)
const flag: Check = (value) => typeof value === 'boolean'
const text: Check = (value) => typeof value === 'string'
const orNull = (check: Check): Check => (value) => value === null || check(value)
const list = (check: Check, length?: number): Check => (value) =>
  Array.isArray(value) && (length === undefined || value.length === length) && value.every(check)
const record = (check: Check, key: (name: string) => boolean = () => true): Check => (value) =>
  isObject(value) && Object.entries(value).every(([name, item]) => key(name) && check(item))
function shape(fields: Record<string, Check>): Check {
  const names = Object.keys(fields)
  return (value) =>
    isObject(value) && Object.keys(value).length === names.length && names.every((name) => Object.hasOwn(value, name) && fields[name]!(value[name]))
}
const month = (name: string) => MONTH.test(name)

const split = (check: Check) => shape({ all: check, byRx: record(check), byDoc: record(check, isDocKey), byDocRx: record(record(check), isDocKey) })
const byRx = (check: Check) => shape({ all: record(check), byDoc: record(record(check), isDocKey) })
const curPrev = (check: Check) => shape({ cur: check, prev: orNull(check) })

const fresh = shape({ n: count, d7: count, d14: count, d30: count, later: count })
const again = shape({ n: count, d7: count, d14: count, d30: count, once: count })
const gap = shape({ n: count, steps: list(countOrNull, 4), median: countOrNull, gaps: count })
const dropLine = shape({ group: text, n: count, atLeast: list(count, 6), ten: count, once: count, average: count, drop: count })
const follow = shape({ fresh: count, back: count, visits: count, span: count, switched: count, partial: flag })
const fate = shape({ name: text, cohort: count, same: count, other: count, none: count, waiting: count })
const fates = shape({ all: list(fate), byRx: record(list(fate)) })
const flow = shape({ active: count, fresh: count, back: count, stay: count, lost: count, partial: flag })
const cohort = shape({ n: count, after: list(countOrNull, 4) })
const keepCounts = shape({ n: count, kept: count })
const keep = shape({ all: keepCounts, byDoc: record(keepCounts, isDocKey), byGrp: record(keepCounts) })
const comeBack = shape({ n7: count, k7: count, n14: count, k14: count, n30: count, k30: count })

const weekday = (name: string) => /^[1-7]$/.test(name)
// 28 처음 온 요일별(fresh-weekday AC-16601.2): 요일 열쇠 '1' ~ '7', 원장님 열쇠 'd:' + 코드
const byWeekday = shape({ all: record(fresh, weekday), byDoc: record(record(fresh, weekday), isDocKey) })

const FIELDS = {
  fresh: curPrev(split(fresh)),
  again: curPrev(byRx(again)),
  gaps: byRx(gap),
  dropoff: shape({ all: list(dropLine), byDoc: record(list(dropLine), isDocKey) }),
  follow: record(split(follow), month),
  fates: curPrev(fates),
  flow: record(flow, month),
  cohort: record(cohort, month),
  lost: shape({ all: record(count), byDoc: record(record(count), isDocKey) }),
  keep: curPrev(keep),
  comeBack: curPrev(comeBack),
}
// 옛 저장본(열쇠 11개) 또는 + freshWd
const OLD_TOTALS = shape(FIELDS)
const TOTALS = shape({ ...FIELDS, freshWd: curPrev(byWeekday) })

export function checkRetentionTotals(value: unknown): value is RetentionTotals | null {
  return value === null || TOTALS(value) || OLD_TOTALS(value)
}

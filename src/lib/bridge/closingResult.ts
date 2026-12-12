// ERP 마감 명령 답 검사(spec erp-tab design.md 2-4, AC-11402.2·AC-11401.6) [환자 자료 구역]. closing.day 검사는 ERP 확장(feat-erp-pick extension-erp/src/main.ts readDay)에서
// 옮겼다. 도우미가 새것 하나뿐이라 overlap·overlap.shared는 꼭 있어야 하고, 통로의 다른 답 검사처럼 정해 둔 칸 밖의 칸(차트번호·이름 등)이 하나라도 있으면
// 거부해 화면에 닿지 않게 한다. 숫자는 정수만 본다(금액은 확정하지 못한 날 음수일 수 있다). 칸 이름은 types/closing.ts · 도우미 Precheck.Core/Closing 모델과 같다
import { isYmd } from '@/lib/analytics/dates'
import type { ResultOf } from '@/types/bridge'
import { GROUP_KEYS, type AgeBand, type ClosingCodes, type ClosingDay, type FoundCodes, type MoneyKey } from '@/types/closing'

type Rec = Record<string, unknown>

const THREE = ['new', 'first90', 'return'] as const
const BANDS: readonly AgeBand[] = ['0', '10', '20', '30', '40', '50', '60', '70', '80', '90']
const MONEY: readonly MoneyKey[] = [
  'total',
  'insurer',
  'receivableIn',
  'unpaidNew',
  'noncovered',
  'discount',
  'disabledFund',
  'received',
  'card',
  'cash',
  'transfer',
  'refund',
]
const KEYS: readonly string[] = GROUP_KEYS
/** closing.codes 코드 2,000개까지(도우미 ClosingCodes.MaxCodes) · closing.findCodes 30개까지(MaxFound) */
const MAX_CODES = 2000
const MAX_FOUND = 30

const isRecord = (x: unknown): x is Rec => typeof x === 'object' && x !== null && !Array.isArray(x)
const isWhole = (x: unknown): x is number => Number.isSafeInteger(x)
const isWholeOrNull = (x: unknown): boolean => x === null || isWhole(x)
/** 0 이상 정수(건수 · 원 단위 금액) */
const isCount = (x: unknown): boolean => isWhole(x) && x >= 0
const isBool = (x: unknown): boolean => typeof x === 'boolean'
const isText = (x: unknown): boolean => typeof x === 'string'
/** 처방 코드: 빈 글자가 아님. 설정에 넣을 수 있는 꼴(CODE_PATTERN)인지는 고르는 화면이 본다 */
const isCode = (x: unknown): boolean => typeof x === 'string' && x !== ''
const isName = (x: unknown): boolean => x === null || typeof x === 'string'

/** 칸이 정해 둔 것과 꼭 같고(빠짐·더함 없음) 칸마다 제 검사를 지난다 */
const shaped = (x: unknown, checks: Record<string, (value: unknown) => boolean>): boolean =>
  isRecord(x) &&
  Object.keys(x).length === Object.keys(checks).length &&
  Object.entries(checks).every(([key, check]) => Object.hasOwn(x, key) && check(x[key]))
/** 배열이고 줄이 max개까지이며 줄마다 모양이 맞다 */
const rows = (x: unknown, max: number, row: (value: unknown, index: number) => boolean): boolean =>
  Array.isArray(x) && x.length <= max && x.every(row)
/** 이름마다 같은 검사 */
const each = <K extends string>(keys: readonly K[], check: (value: unknown) => boolean) =>
  Object.fromEntries(keys.map((key) => [key, check])) as Record<K, (value: unknown) => boolean>

const three = each(THREE, isWhole)

/** closing.day 답인가. date를 주면 그 날짜의 답만 맞다(부른 쪽이 다른 날 답을 E-BRIDGE-BAD-REPLY로 보는 데 쓴다) */
export function isClosingDay(x: unknown, date?: string): x is ClosingDay {
  return shaped(x, {
    date: (v) => typeof v === 'string' && isYmd(v) && (date === undefined || v === date),
    patients: (v) => shaped(v, { ...three, ptVisit: isWholeOrNull, noExamFee: isWhole, total: isWhole }),
    groups: (v) =>
      rows(v, KEYS.length, (g) =>
        shaped(g, { key: (k) => typeof k === 'string' && KEYS.includes(k), patients: isWhole, total: isWhole, unpaidVisits: isWhole, ...three }),
      ),
    // 늘 10줄, 어린 나이부터
    ages: (v) => rows(v, BANDS.length, (a, i) => shaped(a, { band: (b) => b === BANDS[i], ...three })) && (v as unknown[]).length === BANDS.length,
    money: (v) => shaped(v, each(MONEY, isWholeOrNull)),
    inpatientVisits: isWhole,
    reservations: (v) =>
      shaped(v, {
        kinds: (k) => rows(k, Infinity, (r) => shaped(r, { kind: isText, ...each(['total', 'visited', 'changed', 'canceled'], isWhole) })),
        patients: isWhole,
      }),
    injection: (v) => v === null || shaped(v, { firstTime: isWholeOrNull, newPatients: isWhole, newLines: isWhole }),
    overlap: (v) => v === null || shaped(v, { visits: isWhole, carm: isWhole, sono: isWhole, shared: isCount }),
    warnings: (v) =>
      shaped(v, { moneyUnconfirmed: isBool, splitUnconfirmed: isBool, unpaidVisits: isWhole, unknownAge: isWhole, noHistory: isBool }),
  })
}

/** closing.codes 답인가(지난 1년 처방 코드 · 예약 메모 번호) */
export function isClosingCodes(x: unknown): x is ClosingCodes {
  return shaped(x, {
    codes: (v) => rows(v, MAX_CODES, (c) => shaped(c, { code: isCode, name: isName, visits: isCount })),
    kinds: (v) => rows(v, Infinity, (k) => shaped(k, { kind: isCode, name: isName })),
  })
}

/** closing.findCodes 답인가(비트에 등록된 코드 가운데 맞는 것) */
export function isFoundCodes(x: unknown): x is FoundCodes {
  return shaped(x, { codes: (v) => rows(v, MAX_FOUND, (c) => shaped(c, { code: isCode, name: isName })) })
}

/** erp.open 답인가: 도우미가 ERP 화면을 연 브라우저 하나 */
export function isErpOpened(x: unknown): x is ResultOf<'erp.open'> {
  return shaped(x, { v: (v) => v === 1, opened: (v) => v === true, browser: (v) => v === 'chrome' || v === 'edge' })
}

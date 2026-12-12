import { GROUP_NAMES, RSV_NAMES, RSV_ROWS, type AgeBand, type ClosingDay, type EtcKey, type GroupKey, type MoneyKey, type Three } from '@/types/closing'
import type { BitErpSettings, PlannedCell } from '@/types/erp'
import type { Where } from './fillJob'
import { oneLine } from './text'

// 비트 하루치(closing.day 답) + 코드 설정 → ERP 마감일지 131칸(specs/erp-tab design.md 5절, 본 확장 extension-erp cells.ts).
// 칸 자리 글자 · 차례는 ERP 화면 글자라 바꾸지 않는다(의사랑 칸 계획 uisCells와 같다). 값은 쉼표 없는 정수 글자,
// 코드를 고르지 않은 줄(이름이 빈 기타 줄 포함)은 unpicked, 비트가 모르는 값은 unknown. 순수 함수, 합계 숫자만 다룬다

// ── 줄 이름(ERP 화면 글자 그대로) ──────────────────────────

const PATIENT_ROWS: ReadonlyArray<[string, keyof ClosingDay['patients']]> = [
  ['신환', 'new'],
  ['90일초진', 'first90'],
  ['재진', 'return'],
  ['물리치료내원', 'ptVisit'],
  ['진찰료 산정안함', 'noExamFee'],
  ['합계', 'total'],
]
const CARE_ROWS: ReadonlyArray<[string, GroupKey]> = [
  ['씨암', 'carm'],
  ['SONO', 'sono'],
  ['도수상담', 'manualConsult'],
  ['도수치료', 'manual'],
  ['충격파(체충)', 'eswt'],
  ['관절조영술', 'arthro'],
  ['리푸스', 'lipus'],
  ['손발톱케어', 'nail'],
  ['CT', 'ct'],
  ['수술', 'surgery'],
]
const MONEY_ROWS: ReadonlyArray<[string, MoneyKey]> = [
  ['외래 총매출', 'total'],
  ['청구액(-)', 'insurer'],
  ['미수입금(+)', 'receivableIn'],
  ['미수발생(-)', 'unpaidNew'],
  ['비급여', 'noncovered'],
  ['감액', 'discount'],
  ['장애인기금(-)', 'disabledFund'],
  ['진료수납액', 'received'],
  ['카드수납액(-)', 'card'],
  ['현금수납액(-)', 'cash'],
  ['계좌이체액(-)', 'transfer'],
  ['현불/환불(-)', 'refund'],
]
const INPATIENT_ROWS = ['청구', '비급여', '본인부담금', '수납액']
const RSV_COLS: ReadonlyArray<[string, 'total' | 'visited' | 'changed' | 'canceled']> = [
  ['총갯수', 'total'],
  ['내원', 'visited'],
  ['변경', 'changed'],
  ['취소', 'canceled'],
]
const THREE_COLS: ReadonlyArray<[string, keyof Three]> = [
  ['신환', 'new'],
  ['90일초진', 'first90'],
  ['재진', 'return'],
]
const ETC_KEYS: readonly EtcKey[] = ['etc1', 'etc2', 'etc3', 'etc4']
const COUNT_ROWS: ReadonlyArray<[string, GroupKey]> = [
  ['씨암(주사)', 'carm'],
  ['SONO(주사)', 'sono'],
  ['관절조영', 'arthro'],
  ['도수', 'manual'],
  ['충격파', 'eswt'],
]
const AGE_ROWS: ReadonlyArray<[string, AgeBand]> = [
  ['10대미만', '0'],
  ['10대', '10'],
  ['20대', '20'],
  ['30대', '30'],
  ['40대', '40'],
  ['50대', '50'],
  ['60대', '60'],
  ['70대', '70'],
  ['80대', '80'],
  ['90대', '90'],
]
const SALES_ROWS: ReadonlyArray<[string, GroupKey]> = [
  ['씨암', 'carm'],
  ['SONO', 'sono'],
  ['관절조영', 'arthro'],
  ['도수', 'manual'],
  ['충격파', 'eswt'],
  ['물리치료', 'pt'],
]

/** 업무일지 2 치료별 건수 · 치료별 매출의 고정 줄 이름. 기타 이름이 이것과 같으면 그 고정 줄에 값이 들어가므로 [저장]이 막는다(AC-11404.3) */
export const ETC_CLASH_ROWS: readonly string[] = [...new Set([...COUNT_ROWS, ...SALES_ROWS].map(([row]) => row))]

// ── 값 ───────────────────────────────────────────────────

/** 채울 쪽지가 받는 값은 열다섯 자리까지다(fillJob.ts) */
const TOO_BIG = 1e15

/** 쉼표 없는 정수 글자. 원 미만은 버린다(반올림 없음). 쓸 수 없는 수는 null */
function digits(n: number | null | undefined): string | null {
  if (typeof n !== 'number' || !Number.isFinite(n)) return null
  const whole = Math.trunc(n) || 0
  return Math.abs(whole) < TOO_BIG ? String(whole) : null
}

/** 씨암 · SONO를 같이 받은 진료의 금액을 두 번 센 날인가. 이 날만 코드 설정의 고르기(씨암에만 · SONO에만)를 따른다 */
export const overlapAsks = (overlap: ClosingDay['overlap']): boolean => overlap !== null && overlap.visits > 0 && overlap.shared > 0

/** 하루치 칸 계획. 칸 수 · 차례는 설정과 상관없이 늘 131칸이다 */
export function bitCells(day: ClosingDay, s: BitErpSettings): PlannedCell[] {
  const plan: PlannedCell[] = []
  const picked = (key: GroupKey) => (s.picks[key] ?? []).length > 0
  const group = (key: GroupKey) => day.groups.find((g) => g.key === key)

  const put = (where: Where, value: number | null | undefined, isPicked = true) => {
    if (!isPicked) return plan.push({ where, value: null, why: 'unpicked' })
    const text = digits(value)
    return plan.push(text === null ? { where, value: null, why: 'unknown' } : { where, value: text })
  }
  /** 기타 줄: 이름이 비면 ERP의 어느 줄인지 모르므로 코드를 골랐어도 넣지 않는다 */
  const etcRows = ETC_KEYS.map((key) => {
    const name = oneLine(s.etcNames[key], Infinity)
    return { key, row: name || GROUP_NAMES[key], ok: name !== '' && picked(key) }
  })
  const fixed = (rows: ReadonlyArray<[string, GroupKey]>) => rows.map(([row, key]) => ({ key, row, ok: picked(key) }))

  // 업무일지 1
  for (const [row, key] of PATIENT_ROWS) put({ j: 1, box: '환자현황', row }, day.patients[key], key !== 'ptVisit' || picked('ptVisit'))
  for (const [row, key] of CARE_ROWS) put({ j: 1, box: '진료 · 치료현황', row }, group(key)?.patients, picked(key))
  for (const [row, key] of MONEY_ROWS) put({ j: 1, box: '외래 수입', row }, day.money[key])
  for (const row of INPATIENT_ROWS) put({ j: 1, box: '입원수입', row }, day.inpatientVisits === 0 ? 0 : null)

  // 업무일지 2 예약: 줄마다 고른 메모 번호들의 합
  for (const rsv of RSV_ROWS) {
    const memos = new Set((s.reservations[rsv] ?? []).map((memo) => oneLine(memo, Infinity)))
    const mine = day.reservations.kinds.filter(({ kind }) => memos.has(oneLine(kind, Infinity)))
    for (const [col, field] of RSV_COLS) {
      put({ j: 2, card: '예약', row: RSV_NAMES[rsv], col }, mine.reduce((sum, kind) => sum + kind[field], 0), memos.size > 0)
    }
  }
  put({ j: 2, card: '예약', row: '실예약환자수', col: '총갯수' }, day.reservations.patients)

  // 업무일지 2 치료별 건수 · 연령별
  for (const { key, row, ok } of [...fixed(COUNT_ROWS), ...etcRows]) {
    for (const [col, field] of THREE_COLS) put({ j: 2, card: '치료별 신환/90일초진/재진 건수', row, col }, group(key)?.[field], ok)
  }
  for (const [row, band] of AGE_ROWS) {
    const age = day.ages.find((a) => a.band === band)
    for (const [col, field] of THREE_COLS) put({ j: 2, card: '연령별 신환/90일초진/재진', row, col }, age?.[field])
  }

  // 업무일지 2 운영 지표 낱칸
  put({ j: 2, field: '도수 총금액' }, group('manual')?.total, picked('manual'))
  put({ j: 2, field: '충격파 총금액' }, group('eswt')?.total, picked('eswt'))
  put({ j: 2, field: 'ESWT Standard' }, group('eswtStd')?.patients, picked('eswtStd'))
  put({ j: 2, field: 'ESWT Radial' }, group('eswtRadial')?.patients, picked('eswtRadial'))
  put({ j: 2, field: '주사1회환자' }, day.injection?.firstTime, picked('injection'))
  put({ j: 2, field: '신환주사환자' }, day.injection?.newPatients, picked('injection'))
  put({ j: 2, field: '신환주사건수' }, day.injection?.newLines, picked('injection'))

  // 업무일지 2 치료별 매출: 씨암에만이면 SONO에서, SONO에만이면 씨암에서 같이 받은 진료의 금액을 뺀다
  const choice = overlapAsks(day.overlap) ? s.overlap : 'both'
  const minus = (key: GroupKey): number => {
    if (key === 'carm' && choice === 'sono') return day.overlap?.carm ?? 0
    if (key === 'sono' && choice === 'carm') return day.overlap?.sono ?? 0
    return 0
  }
  for (const { key, row, ok } of [...fixed(SALES_ROWS), ...etcRows]) {
    const total = group(key)?.total
    put({ j: 2, card: '치료별 매출', row, col: '금액(원)' }, typeof total === 'number' ? total - minus(key) : null, ok)
  }
  return plan
}

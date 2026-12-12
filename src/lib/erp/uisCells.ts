import { addQty, rxCodeOf } from '@/lib/parsers/uisarang/erp/rxCode'
import { GROUP_NAMES, RSV_NAMES, RSV_ROWS, type EtcKey } from '@/types/closing'
import { UIS_COUNT_KEYS, type ErpUisRead, type PlannedCell, type UisCountKey, type UisDay, type UisErpSettings, type UisSalesKey } from '@/types/erp'
import type { UisKind } from '@/types/uisarang'
import type { Where } from './fillJob'
import { UIS_CHECK_TEXT, UIS_REPORT_NAMES, UIS_UNREAD_TEXT, uisAbsentText, uisNoAgeText } from './uisText'

// 의사랑 하루치 + 코드 설정 → ERP 마감일지 131칸과 '확인할 것'(specs/erp-tab design.md 5절, 본 의사랑판 extension-erp uisCells.ts · C# UisDay).
// 칸 자리 글자 · 차례는 비트 칸 계획(planCells)과 같다 — ERP 화면 글자라 바꾸지 않는다. 의사랑에 없는 75칸은 none.
// 재진 = 재진수 − 물리치료내원 · 산정안함 = 환자 합계 − (초진수 + 재진수) · 건수 = 고른 코드 총투여량 합(환자 수가 아님) · 0보다 작거나 소수면 비운다

// ── 줄 이름(ERP 화면 글자 그대로) ──────────────────────────

const CARE_ROWS: ReadonlyArray<[string, UisCountKey]> = [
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
type MoneyKey = 'total' | 'insurer' | 'noncovered' | 'received' | 'card' | 'cash'
/** null = 의사랑에 없는 줄 */
const MONEY_ROWS: ReadonlyArray<[string, MoneyKey | null]> = [
  ['외래 총매출', 'total'],
  ['청구액(-)', 'insurer'],
  ['미수입금(+)', null],
  ['미수발생(-)', null],
  ['비급여', 'noncovered'],
  ['감액', null],
  ['장애인기금(-)', null],
  ['진료수납액', 'received'],
  ['카드수납액(-)', 'card'],
  ['현금수납액(-)', 'cash'],
  ['계좌이체액(-)', null],
  ['현불/환불(-)', null],
]
const INPATIENT_ROWS = ['청구', '비급여', '본인부담금', '수납액']
const RSV_COLS = ['총갯수', '내원', '변경', '취소']
const THREE_COLS = ['신환', '90일초진', '재진']
const COUNT_ROWS = ['씨암(주사)', 'SONO(주사)', '관절조영', '도수', '충격파']
const ETC_KEYS: readonly EtcKey[] = ['etc1', 'etc2', 'etc3', 'etc4']
const AGE_ROWS = ['10대미만', '10대', '20대', '30대', '40대', '50대', '60대', '70대', '80대', '90대']
const SALES_ROWS: ReadonlyArray<[string, UisSalesKey]> = [
  ['씨암', 'carm'],
  ['SONO', 'sono'],
  ['관절조영', 'arthro'],
  ['도수', 'manual'],
  ['충격파', 'eswt'],
  ['물리치료', 'pt'],
]
const NO_INJECTION = ['주사1회환자', '신환주사환자', '신환주사건수']

// ── 하루치에서 값 하나 ────────────────────────────────────

/** 그 칸들을 엑셀에서 찾았나. 환자별 표는 못 찾은 칸도 수가 0으로 오므로 꼭 이것으로 가린다 */
const found = (read: ErpUisRead | undefined, ...names: string[]): boolean => read !== undefined && !names.some((name) => read.columns.includes(name))

/** ERP에 넣을 수 있는 수(0 이상). 음수 · 모름은 null */
const usable = (n: number | null | undefined): number | null => (typeof n === 'number' && Number.isSafeInteger(n) && n >= 0 ? n : null)

/** 신환 · 환자 합계: 위쪽 표가 있으면 그 값(못 읽었어도 아래쪽 표로 바꾸지 않는다), 없으면 아래쪽 표 줄 수 */
function visitsOf({ reads: { visits, visitPatients } }: UisDay): { people: number | null; fresh: number | null } {
  if (visits !== undefined) return { people: visits.people, fresh: visits.fresh }
  return {
    people: visitPatients !== undefined && found(visitPatients, '차트번호') ? visitPatients.rows : null,
    fresh: visitPatients !== undefined && found(visitPatients, '차트번호', '신규환자') ? visitPatients.fresh : null,
  }
}

/** 그날 내원 환자 합계. 0이면 진료 0건인 날, 모르면 null */
export const uisPeople = (day: UisDay): number | null => usable(visitsOf(day).people)

// ── 131칸 ────────────────────────────────────────────────

/** 칸 하나. absent = 없는 엑셀(비움) · unread = 엑셀은 있는데 못 읽음(그 보고서). 화면에는 둘 다 missing(못 읽음)이다 */
type Cell = { where: Where; value: string | null; why: 'none' | 'unpicked' | null; absent?: UisKind; unread?: UisKind }
type Source = { picked?: boolean; absent: UisKind | null; report: UisKind }
/** fractions = 고른 코드 총투여량 합이 소수인 묶음(묶음 차례) */
type Plan = { cells: Cell[]; fractions: UisCountKey[]; negativeAgain: boolean; negativeNoFee: boolean }

function planOf(day: UisDay, s: UisErpSettings): Plan {
  const { income, rx, visits, visitPatients, rsvPatients } = day.reads
  const cells: Cell[] = []
  const fractions = new Set<UisCountKey>()

  const none = (where: Where) => cells.push({ where, value: null, why: 'none' })
  const put = (where: Where, value: number | null, { picked = true, absent, report }: Source) => {
    if (!picked) cells.push({ where, value: null, why: 'unpicked' })
    else if (absent !== null) cells.push({ where, value: null, why: null, absent })
    else if (usable(value) === null) cells.push({ where, value: null, why: null, unread: report })
    else cells.push({ where, value: String(value), why: null })
  }
  const need = (kind: UisKind): UisKind | null => (day.reads[kind] === undefined ? kind : null)

  // 고른 코드의 합. 같은 코드를 두 번 골라도 한 번만, 그날 없는 코드는 0
  const lines = new Map((rx?.rows ?? []).map((row) => [row.code, row]))
  const codesOf = (codes: readonly string[] | undefined) => [...new Set((codes ?? []).map(rxCodeOf))]
  const counted = (key: UisCountKey) => codesOf(s.counts[key]).length > 0
  const sold = (key: UisSalesKey) => codesOf(s.sales[key]).length > 0
  const countOf = (key: UisCountKey): number | null => {
    if (!found(rx, '코드', '총투여량')) return null
    const sum = codesOf(s.counts[key]).reduce((total, code) => addQty(total, lines.get(code)?.qty ?? 0), 0)
    if (!Number.isInteger(sum)) fractions.add(key)
    return usable(sum)
  }
  const salesOf = (key: UisSalesKey): number | null =>
    found(rx, '코드', '총액') ? codesOf(s.sales[key]).reduce((total, code) => total + (lines.get(code)?.amount ?? 0), 0) : null

  // 업무일지 1 환자현황
  const box = '환자현황'
  const { people, fresh } = visitsOf(day)
  const visitSide: Source = { absent: visits === undefined ? need('visitPatients') : null, report: visits === undefined ? 'visitPatients' : 'visits' }
  const ptPicked = counted('ptVisit')
  const ptVisit = ptPicked ? countOf('ptVisit') : 0
  const again = income?.again ?? null
  const rest = again === null || ptVisit === null ? null : again - ptVisit
  const first = income?.first ?? null
  const noFee = people === null || first === null || again === null ? null : people - (first + again)
  put({ j: 1, box, row: '신환' }, fresh, visitSide)
  none({ j: 1, box, row: '90일초진' })
  put({ j: 1, box, row: '재진' }, rest, { absent: need('income') ?? (ptPicked ? need('rx') : null), report: 'income' })
  put({ j: 1, box, row: '물리치료내원' }, ptVisit, { picked: ptPicked, absent: need('rx'), report: 'rx' })
  put({ j: 1, box, row: '진찰료 산정안함' }, noFee, { absent: need('income') ?? visitSide.absent, report: 'income' })
  put({ j: 1, box, row: '합계' }, people, visitSide)

  // 업무일지 1 진료 · 치료현황 · 외래 수입 · 입원수입
  const countCell = (where: Where, key: UisCountKey) =>
    put(where, counted(key) ? countOf(key) : null, { picked: counted(key), absent: need('rx'), report: 'rx' })
  for (const [row, key] of CARE_ROWS) countCell({ j: 1, box: '진료 · 치료현황', row }, key)
  for (const [row, key] of MONEY_ROWS) {
    const where: Where = { j: 1, box: '외래 수입', row }
    if (key === null) none(where)
    else put(where, income?.[key] ?? null, { absent: need('income'), report: 'income' })
  }
  for (const row of INPATIENT_ROWS) none({ j: 1, box: '입원수입', row })

  // 업무일지 2 예약: 종류별 줄은 의사랑에 없고 실예약환자수만
  for (const rsv of RSV_ROWS) for (const col of RSV_COLS) none({ j: 2, card: '예약', row: RSV_NAMES[rsv], col })
  put({ j: 2, card: '예약', row: '실예약환자수', col: '총갯수' }, found(rsvPatients, '차트번호') ? (rsvPatients?.people ?? null) : null, {
    absent: need('rsvPatients'),
    report: 'rsvPatients',
  })

  // 업무일지 2 치료별 건수: 의사랑 합계로는 신환 · 재진을 나눌 수 없다
  const named = (key: EtcKey) => s.etcNames[key].replace(/\s+/g, ' ').trim()
  const etcRow = (key: EtcKey) => named(key) || GROUP_NAMES[key]
  for (const row of [...COUNT_ROWS, ...ETC_KEYS.map(etcRow)]) {
    for (const col of THREE_COLS) none({ j: 2, card: '치료별 신환/90일초진/재진 건수', row, col })
  }

  // 업무일지 2 연령별: 아래쪽 표 나이 띠마다 신규 / 그 밖
  const bands = found(visitPatients, '차트번호', '주민등록번호', '신규환자') ? visitPatients?.bands : undefined
  AGE_ROWS.forEach((row, i) => {
    const card = '연령별 신환/90일초진/재진'
    const source: Source = { absent: need('visitPatients'), report: 'visitPatients' }
    put({ j: 2, card, row, col: '신환' }, bands?.[i].fresh ?? null, source)
    none({ j: 2, card, row, col: '90일초진' })
    put({ j: 2, card, row, col: '재진' }, bands?.[i].rest ?? null, source)
  })

  // 업무일지 2 운영 지표 · 치료별 매출. 이름이 빈 기타 줄은 ERP에 그 줄이 없어 코드를 안 고른 것으로 둔다(비트와 같음)
  const salesCell = (where: Where, key: UisSalesKey, picked = sold(key)) => put(where, salesOf(key), { picked, absent: need('rx'), report: 'rx' })
  salesCell({ j: 2, field: '도수 총금액' }, 'manual')
  salesCell({ j: 2, field: '충격파 총금액' }, 'eswt')
  countCell({ j: 2, field: 'ESWT Standard' }, 'eswtStd')
  countCell({ j: 2, field: 'ESWT Radial' }, 'eswtRadial')
  for (const field of NO_INJECTION) none({ j: 2, field })
  for (const [row, key] of SALES_ROWS) salesCell({ j: 2, card: '치료별 매출', row, col: '금액(원)' }, key)
  for (const key of ETC_KEYS) salesCell({ j: 2, card: '치료별 매출', row: etcRow(key), col: '금액(원)' }, key, sold(key) && named(key) !== '')

  return { cells, fractions: UIS_COUNT_KEYS.filter((key) => fractions.has(key)), negativeAgain: rest !== null && rest < 0, negativeNoFee: noFee !== null && noFee < 0 }
}

/** 하루치 + 설정 → 131칸(차례 = 비트 칸 계획). 까닭을 보는 차례: 의사랑에 없음 → 코드 안 고름 → 그날 엑셀 없음 · 못 읽음(missing) → 값 */
export function uisCells(day: UisDay, s: UisErpSettings): PlannedCell[] {
  return planOf(day, s).cells.map(({ where, value, why }) => (value !== null ? { where, value } : { where, value, why: why ?? 'missing' }))
}

// ── 확인할 것 ─────────────────────────────────────────────

/** 빠진 엑셀 글에서 칸을 부르는 이름: 환자현황은 줄 이름, 나머지는 묶음 이름 */
function blankName(w: Where): string {
  if (w.j === 1) return w.box === '환자현황' ? w.row : w.box === '진료 · 치료현황' ? '치료현황' : w.box
  if ('field' in w) return '운영 지표'
  if (w.card === '예약') return w.row
  return w.card === '연령별 신환/90일초진/재진' ? '연령별 표' : w.card
}

/** 합계 맞춰 보기. 어느 한쪽이라도 모르거나 0보다 작으면 견주지 않는다 */
function checkLines({ reads: { income, rx, visits, visitPatients, rsv, rsvPatients } }: UisDay): string[] {
  const lines: string[] = []
  const pair = (left: number | null, right: number | null, text: (left: number, right: number) => string) => {
    const [a, b] = [usable(left), usable(right)]
    if (a !== null && b !== null && a !== b) lines.push(text(a, b))
  }
  const sum = (a: number | null, b: number | null) => (a === null || b === null ? null : a + b)
  if (income !== undefined) {
    pair(income.total, sum(income.covered, income.noncovered), UIS_CHECK_TEXT.totalFee)
    pair(income.received, sum(income.cash, income.card), UIS_CHECK_TEXT.received)
    pair(income.heads, sum(income.first, income.again), UIS_CHECK_TEXT.heads)
  }
  if (rx !== undefined && found(rx, '코드', '총액')) pair(rx.rows.reduce((total, row) => total + row.amount, 0), rx.sum, UIS_CHECK_TEXT.rxSum)
  if (visits !== undefined && visitPatients !== undefined) {
    if (found(visitPatients, '차트번호')) pair(visitPatients.rows, visits.people, UIS_CHECK_TEXT.visitRows)
    if (found(visitPatients, '차트번호', '신규환자')) pair(visitPatients.fresh, visits.fresh, UIS_CHECK_TEXT.visitFresh)
  }
  if (rsv !== undefined && rsvPatients !== undefined) {
    if (found(rsvPatients, '차트번호')) pair(rsvPatients.rows, rsv.total, UIS_CHECK_TEXT.rsvRows)
    if (found(rsvPatients, '차트번호', '방문여부')) pair(rsvPatients.visited, rsv.visited, UIS_CHECK_TEXT.rsvVisited)
  }
  if (visitPatients !== undefined && visitPatients.noAge > 0 && found(visitPatients, '주민등록번호')) lines.push(uisNoAgeText(visitPatients.noAge))
  return lines
}

/** 그날 확인할 것: 빠진 엑셀 → 못 읽은 칸(못 찾은 칸 · 소수 총투여량 · 0보다 작은 값) → 서로 맞지 않는 합계 · 나이 못 셈 */
export function uisWarnings(day: UisDay, s: UisErpSettings): string[] {
  const { cells, fractions, negativeAgain, negativeNoFee } = planOf(day, s)
  const kinds = Object.keys(UIS_REPORT_NAMES) as UisKind[]
  const lines: string[] = []
  for (const kind of kinds) {
    const blanks = new Set(cells.filter((c) => c.absent === kind).map((c) => blankName(c.where)))
    if (blanks.size > 0) lines.push(uisAbsentText(UIS_REPORT_NAMES[kind], [...blanks]))
  }
  for (const kind of kinds) {
    const columns = day.reads[kind]?.columns ?? []
    // 맞춰 보기에만 쓰는 칸이 없는 것은 말하지 않는다 — 그 보고서에서 비운 칸이 있을 때만
    if (columns.length > 0 && cells.some((c) => c.unread === kind)) lines.push(UIS_UNREAD_TEXT.column(UIS_REPORT_NAMES[kind], columns))
  }
  for (const key of fractions) lines.push(UIS_UNREAD_TEXT.fraction(GROUP_NAMES[key]))
  if (negativeAgain) lines.push(UIS_UNREAD_TEXT.negativeAgain)
  if (negativeNoFee) lines.push(UIS_UNREAD_TEXT.negativeNoFee)
  return [...lines, ...checkLines(day)]
}

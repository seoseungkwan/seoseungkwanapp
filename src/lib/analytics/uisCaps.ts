import { addDays, compareYmd, eachDay, isYmd, monthOf, monthRange } from '@/lib/analytics/dates'
import { sumRxCodes, tileRx, type UisCodeSum, type UisKnown } from '@/lib/analytics/uisarang'
import type { DateRange } from '@/types/dates'
import type { RevenueCodeTotal, RevenueMonthCode } from '@/types/revenue'
import type { UisPeriodRow, UisRxPayload } from '@/types/uisarang'
import type { FileKey, RxPeriod, UisCaps, UisCoverage, UisCoverKind, Ymd } from '@/types/uisMerge'

// 의사랑 합친 자료의 caps · 넣을 파일 표 상태 · 기간 줄 상태 · 처방 금액 입력 셈(specs/uis-merge design.md §5-1 · §5-2).
// 순수 셈이다 — 환자 자료 구역(lib/analytics) 규칙 안. 날짜 셈은 lib/analytics/dates, 처방량 덮음 · 금액은 지금 tileRx · sumRxCodes 그대로.
// 화면 글은 넣지 않고 종류 열쇠 · 숫자만 돌려준다(글은 화면 uismerge/texts.ts · 보드 models/uisCaps.ts가 붙임).
// 예외: caps.payNote(기간 이름이 든 보드 글)와 caps.rxMonths(`{M}월`)는 design.md §5-1 그대로 글이다

/** 넣을 파일 표 한 줄의 점: ok 초록 · part 노랑 · none 회색 */
export type UisRowTone = 'ok' | 'part' | 'none'
/**
 * 넣을 파일 표 한 줄 상태(design.md §6-1, 글은 화면이 붙임).
 * days: 셀 날 n일 가운데 덮은 m일(m = n > 0 ok · m = 0 none · 그 밖 part) · codes: 처방 목록 코드 수 · byPaid: 매출 합계를 환자별 수납 합으로 채움
 */
export type UisRowStatus =
  | { kind: 'days'; tone: UisRowTone; n: number; m: number }
  | { kind: 'codes'; tone: 'ok' | 'none'; count: number }
  | { kind: 'byPaid'; tone: 'ok' }
/** 기간 줄 · 칸 접기 상태: none 아직 넣지 않았어요 · part 일부만 있어요 · ok 이 창에 합쳤어요 */
export type UisMergeState = 'none' | 'part' | 'ok'
/** missing = 모자란 종류(시안 차례: 처방 기록 · 환자별 수납 · 환자 목록 · 처방 목록 · 날 합계 · 처방량, 매출 합계 없음) */
export type UisCapsView = { state: UisMergeState; rows: Record<FileKey, UisRowStatus>; missing: FileKey[]; caps: UisCaps }

const MISSING_ORDER = ['rxlog', 'paid', 'dayppl', 'codes', 'daysum', 'rxqty'] as const satisfies readonly FileKey[]
const NO_RX: UisRxPayload = { v: 1, rows: [], total: null }

const within = (day: Ymd, range: DateRange) => compareYmd(range.from, day) <= 0 && compareYmd(day, range.to) <= 0
const isIn = (day: Ymd, ranges: readonly DateRange[]) => ranges.some((range) => within(day, range))
const earlier = (a: Ymd, b: Ymd) => (compareYmd(a, b) <= 0 ? a : b)
const codeKey = (code: string) => code.trim().toUpperCase()

// 통계 Worker boardJob의 isInside와 같은 규칙 — 보는 범위가 합친 범위 안에 다 들 때만 Worker 보드가 답한다
function isInside(outer: DateRange, { from, to }: DateRange): boolean {
  if (!isYmd(from) || !isYmd(to)) return false
  return compareYmd(from, to) <= 0 && compareYmd(from, outer.from) >= 0 && compareYmd(to, outer.to) <= 0
}

// 처방량 기간 → 지금 tileRx 줄 꼴. 창 메모리는 기간마다 주인이 하나라 같은 기간이 둘일 일이 없다(있으면 tileRx가 앞 것을 씀)
function rxRowsOf(periods: readonly (DateRange & { payload?: UisRxPayload })[]): UisPeriodRow<UisRxPayload>[] {
  return periods.map(({ from, to, payload }) => ({ kind: 'rx', from, to, payload: payload ?? NO_RX, updatedAt: '' }))
}

/** 아는 날 덩어리: 자료 불러오기로 받은 것이 있으면 받은 날들(coverage.known), 손으로 넣은 엑셀뿐이면 합친 범위 하나 */
const heldOf = ({ known, range }: UisCoverage): readonly DateRange[] => known ?? (range === null ? [] : [range])

// 아는 날 가운데 진료하지 않은 날은 쉬는 날, 그 밖은 모르는 날(tileRx의 빈 날)
function knownOf(coverage: UisCoverage): UisKnown {
  return { covered: [...heldOf(coverage)], worked: new Set(coverage.worked) }
}

const FIRST90_DAYS = 90

/**
 * 자료 불러오기로 받은 것에만 있는 칸(specs/uis-helper REQ-18119). 받은 것이 없으면 빈 칸이라 표는 지금 모양 그대로다.
 * 90일초진은 앞 90일에 온 분을 다 알아야 센다 — 그날 환자 목록이 있거나 환자가 0명인 날만 아는 날
 */
function pulledCaps({ kinds, worked, dose, came: byCame = [], rsv, next }: UisCoverage, cells: readonly Ymd[]): Pick<UisCaps, 'dose' | 'nextRsv'> & Partial<UisCaps> {
  const lack = (held: readonly DateRange[]) => cells.filter((day) => !isIn(day, held)).length
  const doseGap = dose === undefined ? null : lack(dose)
  const pulled = cells.filter((day) => (dose !== undefined && isIn(day, dose)) || isIn(day, byCame))
  const came = new Set(worked)
  const knows = (day: Ymd) => isIn(day, kinds.dayppl) || (isIn(day, kinds.daysum) && !came.has(day))
  return {
    dose: doseGap === 0,
    nextRsv: next !== undefined && cells.some((day) => compareYmd(day, next) >= 0 && isIn(day, kinds.dayppl)),
    ...(doseGap === null ? {} : { doseGap }),
    ...(rsv === undefined ? {} : { rsvGap: lack(rsv) }),
    ...(next === undefined ? {} : { nextFrom: next }),
    ...(pulled.length === 0 ? {} : { f90Gap: eachDay({ from: addDays(pulled[0], -FIRST90_DAYS), to: pulled[pulled.length - 1] }).filter((day) => !knows(day)).length }),
  }
}

/**
 * 보는 범위(보드가 묻는 BoardPeriod.range)의 caps · 표 상태 · 기간 줄 상태(design.md §5-1, AC-11101.6 · 7 · AC-11109.4 · AC-11110.3 · 4 · AC-11111.2~4).
 * 셀 날 = 그 범위의 lastDay까지 날 가운데 합친 범위 안이면 진료한 날, 합친 범위 밖이면 모든 날. 종류마다 덮은 날 ∩ 셀 날 = m(합친 범위 밖은 늘 0).
 * 자료 불러오기로 받은 것이 있으면 '합친 범위' 대신 받은 날들이다(specs/uis-helper AC-18113.2: 사이에 안 받은 날은 쉰 날이 아니라 셀 날).
 * 처방량은 tileRx(오늘 = lastDay 다음 날)로 덮음을 보고 m = n − 빈 날 수.
 * state: 겹치는 합친 범위 없음 → none · 보는 범위가 합친 범위 안에 다 들고(Worker 보드가 답함) 다섯 종류 m = n > 0 · 처방 목록 있음 → ok · 그 밖 part
 */
export function uisCapsOf({ coverage, range, lastDay, periodName }: { coverage: UisCoverage; range: DateRange; lastDay: Ymd; periodName: string }): UisCapsView {
  const held = heldOf(coverage)
  const worked = new Set(coverage.worked)
  const inMerged = (day: Ymd) => isIn(day, held)
  const cells = eachDay({ from: range.from, to: earlier(range.to, lastDay) }).filter((day) => !inMerged(day) || worked.has(day))
  const cellSet = new Set(cells)
  const n = cells.length
  const daysRow = (m: number): UisRowStatus => ({ kind: 'days', tone: m === 0 ? 'none' : m === n ? 'ok' : 'part', n, m })
  const coveredRow = (kind: UisCoverKind) => daysRow(cells.filter((day) => inMerged(day) && isIn(day, coverage.kinds[kind])).length)

  const tile = tileRx(range, rxRowsOf(coverage.rxPeriods), knownOf(coverage), addDays(lastDay, 1))
  const gap = tile.ok ? [] : tile.gap.filter((day) => cellSet.has(day))
  const paid = coveredRow('paid')
  const rows: Record<FileKey, UisRowStatus> = {
    rxlog: coveredRow('rxlog'),
    paid,
    dayppl: coveredRow('dayppl'),
    codes: coverage.codes > 0 ? { kind: 'codes', tone: 'ok', count: coverage.codes } : { kind: 'codes', tone: 'none', count: 0 },
    daysum: coveredRow('daysum'),
    rxqty: daysRow(n - gap.length),
    paysum: paid.tone === 'ok' ? { kind: 'byPaid', tone: 'ok' } : coveredRow('paysum'),
  }
  const missing = MISSING_ORDER.filter((key) => rows[key].tone !== 'ok')
  const overlaps = held.some((span) => compareYmd(span.from, range.to) <= 0 && compareYmd(range.from, span.to) <= 0)
  const state: UisMergeState = !overlaps ? 'none' : held.some((span) => isInside(span, range)) && missing.length === 0 ? 'ok' : 'part'
  return {
    state,
    rows,
    missing,
    caps: {
      time: false,
      dx: false,
      stay: false,
      receivable: false,
      ...pulledCaps(coverage, cells),
      pay: paid.tone === 'ok',
      rxAmount: tile.ok,
      payNote: `${periodName} 일일수입통계 아래쪽 표가 없어요.`,
      rxMonths: [...new Set(gap.map((day) => `${Number(monthOf(day).slice(5))}월`))],
    },
  }
}

/** 기간의 처방 코드별 처방량 · 총액(uisCapsOf와 같은 부름, 겹친 기간은 한 번만). 빈 날이 있으면 null */
export function uisRxSums(rxPeriods: readonly RxPeriod[], range: DateRange, coverage: UisCoverage, today: string): UisCodeSum[] | null {
  const tile = tileRx(range, rxRowsOf(rxPeriods), knownOf(coverage), today)
  return tile.ok ? sumRxCodes(tile.used) : null
}

/**
 * 합친 때 매출 쪽 처방 금액 입력(RevenueInput.codes · monthCodes, design.md §5-2, AC-11110.6).
 * codes: 보는 범위에 tileRx(uisCapsOf와 같은 부름)가 ok면 고른 처방량 기간들을 sumRxCodes로 더한 코드별 총액(한 달 줄과 그 안 하루 줄을 겹쳐 더하지 않음)
 * · count = 처방 기록 (날, 코드)별 건수의 범위 합(코드는 앞뒤 빈칸 · 대소문자를 맞춤) · missing false. ok가 아니면 빈 배열.
 * monthCodes: months('YYYY-MM')마다 tileRx(그 달)이 ok인 달만 그 달 코드별 총액 + 그 달 건수.
 * today는 uisCapsOf와 같은 셈이 되게 마지막 끝난 날의 다음 날을 준다
 */
export function uisRevenueCodes({
  rxPeriods,
  codeDays,
  range,
  months,
  coverage,
  today,
}: {
  rxPeriods: readonly RxPeriod[]
  codeDays: ReadonlyArray<readonly [day: Ymd, code: string, count: number]>
  range: DateRange
  months: readonly string[]
  coverage: UisCoverage
  today: Ymd
}): { codes: RevenueCodeTotal[]; monthCodes: RevenueMonthCode[] } {
  const rows = rxRowsOf(rxPeriods)
  const known = knownOf(coverage)
  const sumsIn = (span: DateRange) => {
    const tile = tileRx(span, rows, known, today)
    return tile.ok ? sumRxCodes(tile.used) : null
  }
  const countsIn = (span: DateRange) => {
    const counts = new Map<string, number>()
    for (const [day, code, count] of codeDays) {
      if (within(day, span)) counts.set(codeKey(code), (counts.get(codeKey(code)) ?? 0) + count)
    }
    return counts
  }

  const viewSums = sumsIn(range)
  const viewCounts = countsIn(range)
  const codes = (viewSums ?? []).map(({ code, amount }) => ({ code, count: viewCounts.get(codeKey(code)) ?? 0, amount, missing: false }))
  const monthCodes = months.flatMap((month) => {
    const span = monthRange(month)
    const sums = sumsIn(span)
    if (sums === null) return []
    const counts = countsIn(span)
    return sums.map(({ code, name, amount }) => ({ month, code, name, count: counts.get(codeKey(code)) ?? 0, amount }))
  })
  return { codes, monthCodes }
}

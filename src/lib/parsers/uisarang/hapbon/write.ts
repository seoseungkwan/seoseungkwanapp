import { addDays } from '@/lib/analytics/dates'
import { toRegion } from '@/lib/parsers/region'
import type { DateRange } from '@/types/dates'
import type { RevenueDayRow } from '@/types/revenue'
import type { CodeRow, PaidRow, UisMergedSnapshot, Ymd } from '@/types/uisMerge'
import { derivePatientDays, peopleOf, type UisPatientDay } from '../merge/toStatsRows'
import { paidMoney, type UisMoney } from '../money'
import { writeBook, type BookValue } from './book'
import {
  HAPBON_BIT_HEADER,
  HAPBON_HEADERS,
  HAPBON_MARK,
  HAPBON_SHEET,
  HAPBON_VERSION,
  INFO_LABEL,
  OUTPATIENT,
  SOURCE,
  TOTAL,
  UNIT_LABEL,
  UNIT_ORDER,
  VISIT_MARK,
  hapbonFileName,
  periodLine,
} from './format'

// 창 메모리 snapshot → 의사랑 합본 xlsx(specs/uis-merge design.md §7 · §7-1, AC-11113.3~5 · AC-11115.1) [환자 자료 구역].
// (차트, 날) 값 · 사람 값 · newMark는 toStatsRows와 같은 셈(peopleOf · derivePatientDays)을 그대로 쓰고, 수납 합은 money.ts paidMoney로 낸다.
// 주민번호 · 전화 · 휴대폰 · 이메일 · 우편번호는 어느 장에도 쓰지 않는다(첫 장 그 칸은 늘 빈칸). 동네는 쓰는 자리에서 toRegion을 한 번 더 거친다.
// 성명(처방 기록 수진자명)은 첫 장 '성명' 칸에만 쓴다. 다시 읽은 줄은 성명이 없어 그 줄을 다시 쓰면 빈칸이다(design.md §12)

export type HapbonWriteOptions = {
  /** 합본 정보 '만든 때' — 'YYYY-MM-DD HH:MM' */
  made: string
  /** 덮은 날이 하나도 없을 때(처방 목록만) 기간으로 쓸 오늘 */
  today: Ymd
}
export type HapbonBytes = { bytes: ArrayBuffer; fileName: string }

type Row = BookValue[]

const cmp = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0)
const keyOf = (chart: string, day: Ymd): string => `${chart}|${day}`
const given = (text: string | null): string | null => (text === null || text === '' ? null : text)
const regionOf = (area: string | null): string | null => (area === null ? null : toRegion(area))
const flag = (on: boolean): number => (on ? 1 : 0)

/** 합친 범위: 날 종류 열쇠 · 환자 목록 덩어리 · 처방량 기간의 처음 ~ 끝(toStatsRows의 from · to와 같은 범위). 없으면 null */
export function hapbonRange(snapshot: UisMergedSnapshot): DateRange | null {
  const ends: Ymd[] = []
  for (const days of Object.values(snapshot.days)) ends.push(...Object.keys(days))
  for (const { span } of snapshot.dayppl) ends.push(span.from, span.to)
  for (const { from, to } of snapshot.rxqty) ends.push(from, to)
  if (ends.length === 0) return null
  ends.sort(cmp)
  return { from: ends[0], to: ends[ends.length - 1] }
}

/** 날들 → 이어진 덩어리(날 차례) */
function rangesOf(days: readonly Ymd[]): DateRange[] {
  const ranges: DateRange[] = []
  for (const day of [...days].sort(cmp)) {
    const last = ranges[ranges.length - 1]
    if (last !== undefined && addDays(last.to, 1) === day) last.to = day
    else ranges.push({ from: day, to: day })
  }
  return ranges
}

/** 금액 칸 + 현금영수증 */
type Money = UisMoney & { cashReceipt: number | null }

const NO_MONEY: Money = { total: null, covered: null, insurer: null, copay: null, noncovered: null, paid: null, cash: null, card: null, cashReceipt: null }

/** (차트, 날) 또는 한 날 환자별 수납 줄들의 칸 합(paidMoney) + 현금영수증 합(모두 빈칸이면 null) */
function paidSum(rows: readonly PaidRow[]): Money {
  let cashReceipt: number | null = null
  for (const row of rows) if (row.cashReceipt !== null) cashReceipt = (cashReceipt ?? 0) + row.cashReceipt
  return { ...paidMoney(rows), cashReceipt }
}

const sumOf = (a: number | null, b: number | null): number | null => (a === null || b === null ? null : a + b)

/**
 * 매출 합계 줄 → 맞춤 규칙(uisRevenueRow)에 다시 넣으면 같은 줄이 되는 금액 칸.
 * 급여총액 = 청구 + 본인부담(나눔이 맞은 줄만 둘 다 있음), 진료수납액 = 현금 + 카드. 셀 수 없던 줄은 금액이 모두 빈칸
 */
function revenueMoney(row: RevenueDayRow): Money {
  return {
    total: row.total,
    covered: sumOf(row.insurer, row.copay),
    insurer: row.insurer,
    copay: row.copay,
    noncovered: row.noncovered,
    paid: sumOf(row.cash, row.card),
    cash: row.cash,
    card: row.card,
    cashReceipt: null,
  }
}

/** 처방 목록: 코드 → 첫 줄 · 비지 않은 첫 명칭(toStatsRows codes와 같은 고름) */
function codeIndex(codes: readonly CodeRow[]): { rowOf: Map<string, CodeRow>; nameOf: Map<string, string> } {
  const rowOf = new Map<string, CodeRow>()
  const nameOf = new Map<string, string>()
  for (const row of codes) {
    if (!rowOf.has(row.code)) rowOf.set(row.code, row)
    if (!nameOf.has(row.code) && row.name !== '') nameOf.set(row.code, row.name)
  }
  return { rowOf, nameOf }
}

type Shared = {
  snapshot: UisMergedSnapshot
  range: DateRange
  lines: UisPatientDay[]
  lineOf: Map<string, UisPatientDay>
  people: ReturnType<typeof peopleOf>
  codes: ReturnType<typeof codeIndex>
  paidBy: Map<string, PaidRow[]>
}

// ── 장마다 줄 ───────────────────────────────────────────

/** 1장 환자별 소모 통계: (차트, 날, 코드)마다 한 줄, 차트 · 날 · 코드 차례 */
function rxlogSheet({ snapshot, range, lineOf, people, codes }: Shared): Row[] {
  type Line = { chart: string; day: Ymd; code: string; name: string | null; patient: string | null }
  const seen = new Map<string, Line>()
  for (const rows of Object.values(snapshot.days.rxlog)) {
    for (const row of rows) {
      const key = `${keyOf(row.chart, row.day)}|${row.code}`
      const name = given(row.name)
      const patient = given(row.patient)
      const old = seen.get(key)
      if (old === undefined) {
        seen.set(key, { chart: row.chart, day: row.day, code: row.code, name, patient })
        continue
      }
      // 같은 열쇠가 둘이면 처방명은 글자 차례 첫째(차례와 상관없게) · 성명은 먼저 나온 것
      if (name !== null && (old.name === null || name < old.name)) old.name = name
      if (old.patient === null) old.patient = patient
    }
  }
  const lines = [...seen.values()].sort((a, b) => cmp(a.chart, b.chart) || cmp(a.day, b.day) || cmp(a.code, b.code))
  const at = (name: string) => HAPBON_BIT_HEADER.indexOf(name)
  const body = lines.map((line) => {
    const visit = lineOf.get(keyOf(line.chart, line.day))
    const listed = codes.rowOf.get(line.code)
    const row: Row = new Array<BookValue>(HAPBON_BIT_HEADER.length).fill(null)
    row[at('처방코드')] = line.code
    row[at('처방명칭')] = codes.nameOf.get(line.code) ?? line.name
    row[at('유형')] = listed?.type ?? null
    row[at('차트번호')] = line.chart
    row[at('성명')] = line.patient
    row[at('단가')] = listed?.price ?? null
    row[at('급/비')] = listed?.payKind ?? null
    row[at('처방일자')] = line.day
    row[at('외래/입원')] = OUTPATIENT
    row[at('주소')] = regionOf(people.persons.get(line.chart)?.area ?? null)
    row[at('주치의')] = visit?.doctor ?? null
    row[at('초재진구분')] = visit?.newMark ? VISIT_MARK.new : visit?.first90 ? VISIT_MARK.first90 : VISIT_MARK.returning
    return row
  })
  return [[HAPBON_SHEET.rxlog], [periodLine(range)], [], [...HAPBON_BIT_HEADER], ...body]
}

const visitMoney = (m: Money): Row => [m.total, m.covered, m.insurer, m.copay, m.noncovered, m.paid, m.cash, m.card, m.cashReceipt]

/** 2장 내원: (차트, 날)마다 한 줄, 차트 · 날 차례. 수납이 없던 (차트, 날)은 돈 칸이 빈칸 */
function visitsSheet({ snapshot, lines, paidBy }: Shared): Row[] {
  const rxDays = new Set<string>()
  for (const rows of Object.values(snapshot.days.rxlog)) for (const row of rows) rxDays.add(keyOf(row.chart, row.day))
  const body = [...lines]
    .sort((a, b) => cmp(a.chart, b.chart) || cmp(a.day, b.day))
    .map((line): Row => {
      const key = keyOf(line.chart, line.day)
      const paid = paidBy.get(key)
      return [
        line.chart,
        line.day,
        line.insurance,
        line.doctor,
        flag(line.newMark),
        flag(line.first90),
        ...visitMoney(paid === undefined ? NO_MONEY : paidSum(paid)),
        flag(rxDays.has(key)),
      ]
    })
  return [[...HAPBON_HEADERS[HAPBON_SHEET.visits]], ...body]
}

/** 3장 환자: 내원이 있는 환자마다 생년월일 · 성별 · 동네 · 처음 온 날(first, 사람이 보는 칸) */
function peopleSheet({ lines, people }: Shared): Row[] {
  const charts = [...new Set(lines.map((line) => line.chart))].sort(cmp)
  const body = charts.map((chart): Row => {
    const found = people.persons.get(chart)
    return [chart, found?.birth ?? null, found?.sex ?? null, regionOf(found?.area ?? null), people.first.get(chart) ?? null]
  })
  return [[...HAPBON_HEADERS[HAPBON_SHEET.people]], ...body]
}

/** 4장 처방 목록: 처방 목록 그대로 */
function codesSheet({ snapshot }: Shared): Row[] {
  const body = snapshot.codes.map((row): Row => [row.code, row.claimCode, row.name, row.type, row.price, row.payKind])
  return [[...HAPBON_HEADERS[HAPBON_SHEET.codes]], ...body]
}

/**
 * 5장 날 합계: 날마다 보험구분 '합계' 한 줄. 인원수 · 신규 = 날 합계(날 합계가 덮은 날은 그 줄 — 0줄이면 빈칸),
 * 날 합계가 덮지 않은 날은 매출 합계 인원계, 그것도 없으면 빈칸. 돈 = 매출 합계(출처 위쪽 표) → 환자별 수납 합(출처 환자별 수납 합) → 빈칸
 */
function daysSheet({ snapshot }: Shared): Row[] {
  const { daysum, paysum, paid } = snapshot.days
  const days = new Set<Ymd>([
    ...Object.keys(daysum).filter((day) => daysum[day].length > 0),
    ...Object.keys(paysum).filter((day) => paysum[day].length > 0),
    ...Object.keys(paid),
  ])
  const body = [...days].sort(cmp).map((day): Row => {
    const top = paysum[day]?.[0]
    const visit = daysum[day]
    const counts: [number | null, number | null] =
      visit !== undefined ? [visit[0]?.patients ?? null, visit[0]?.newPatients ?? null] : top !== undefined ? [top.visits, top.newPatients] : [null, null]
    const [money, source] =
      top !== undefined ? [revenueMoney(top), SOURCE.top] : paid[day] !== undefined ? [paidSum(paid[day]), SOURCE.paid] : [NO_MONEY, null]
    return [
      day,
      ...counts,
      TOTAL,
      money.total,
      money.covered,
      money.insurer,
      money.paid,
      money.copay,
      money.noncovered,
      money.cash,
      money.card,
      money.cashReceipt,
      source,
    ]
  })
  return [[...HAPBON_HEADERS[HAPBON_SHEET.days]], ...body]
}

/** 6장 처방량: 기간마다 코드 줄, 끝에 합계 줄(총액이 있을 때만) */
function rxqtySheet({ snapshot, codes }: Shared): Row[] {
  const body: Row[] = []
  for (const { from, to, payload } of snapshot.rxqty) {
    for (const row of payload.rows) body.push([from, to, row.code, codes.rowOf.get(row.code)?.claimCode ?? null, row.name, row.qty, row.amount])
    if (payload.total !== null) body.push([from, to, null, null, TOTAL, null, payload.total])
  }
  return [[...HAPBON_HEADERS[HAPBON_SHEET.rxqty]], ...body]
}

/** 7장 합본 정보: 판 · 기간 · 만든 때 · 종류별 덮은 날(날 종류는 이어진 덩어리, 환자 목록 · 처방량은 기간 덩어리마다) */
function infoSheet({ snapshot, range }: Shared, made: string): Row[] {
  const units: Row[] = []
  for (const kind of UNIT_ORDER) {
    const label = UNIT_LABEL[kind]
    const spans =
      kind === 'dayppl' ? snapshot.dayppl.map(({ span }) => span) : kind === 'rxqty' ? snapshot.rxqty : rangesOf(Object.keys(snapshot.days[kind]))
    for (const { from, to } of spans) units.push([label, from, to])
  }
  return [
    [HAPBON_MARK],
    [INFO_LABEL.version, HAPBON_VERSION],
    [INFO_LABEL.range, range.from, range.to],
    [INFO_LABEL.made, made],
    [],
    [...HAPBON_HEADERS[HAPBON_SHEET.info]],
    ...units,
  ]
}

/** 창 메모리 전체 → 합본 바이트와 파일 이름(의사랑합본_{시작}-{끝}.xlsx). 덮은 날이 없으면 기간은 오늘 하루 */
export function writeHapbon(snapshot: UisMergedSnapshot, { made, today }: HapbonWriteOptions): HapbonBytes {
  const range = hapbonRange(snapshot) ?? { from: today, to: today }
  const lines = derivePatientDays(snapshot)
  const paidBy = new Map<string, PaidRow[]>()
  for (const rows of Object.values(snapshot.days.paid)) {
    for (const row of rows) {
      const key = keyOf(row.chart, row.day)
      const list = paidBy.get(key)
      if (list === undefined) paidBy.set(key, [row])
      else list.push(row)
    }
  }
  const shared: Shared = {
    snapshot,
    range,
    lines,
    lineOf: new Map(lines.map((line) => [keyOf(line.chart, line.day), line])),
    people: peopleOf(snapshot),
    codes: codeIndex(snapshot.codes),
    paidBy,
  }
  const bytes = writeBook([
    [HAPBON_SHEET.rxlog, rxlogSheet(shared)],
    [HAPBON_SHEET.visits, visitsSheet(shared)],
    [HAPBON_SHEET.people, peopleSheet(shared)],
    [HAPBON_SHEET.codes, codesSheet(shared)],
    [HAPBON_SHEET.days, daysSheet(shared)],
    [HAPBON_SHEET.rxqty, rxqtySheet(shared)],
    [HAPBON_SHEET.info, infoSheet(shared, made)],
  ])
  return { bytes, fileName: hapbonFileName(range) }
}

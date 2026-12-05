import type { RevenueInput } from '@/components/stats/revenueView'
import { groupKey } from '@/components/stats/treatmentView'
import { statsRange } from '@/components/stats/view'
import type { BoardTotals } from '@/lib/analytics/board'
import { BODY_PARTS } from '@/lib/analytics/board/bodyParts'
import type { DxTotals, RxLineTotals, RxSet, RxTotals } from '@/lib/analytics/board/rx'
import { addMonths, eachDay, weekdayOf } from '@/lib/analytics/dates'
import type { DayPayload } from '@/types/payload'
import type { StatsRxGroup } from '@/types/rxGroups'
import type { BoardPeriod } from '@/types/statsBoard'
import { blankSources, type BoardData, type BoardRxGroup, type BoardSlices, type BoardSources } from '../collect'
import { collectRx } from '../collect/rx'

// 진료·처방 탭 시험 자료(stats-board TASK-15). 병원 · 원장님 · 처방 이름 · 코드 · 숫자는 모두 지어낸 값이다.
// 환자 줄은 없다 — 합계(board 칸) · 저장된 날 숫자 · 매출 코드 합만 있다

export const RX_TODAY = '2026-12-05'

export const RX_PERIOD: BoardPeriod = {
  key: 'q30d',
  name: '최근 30일',
  range: { from: '2026-11-05', to: '2026-12-04' },
  prev: { from: '2026-10-06', to: '2026-11-04' },
  prevName: '지난 30일',
  yoy: null,
  partial: false,
  savedAt: null,
  today: RX_TODAY,
}
export const RX_PERIOD_LAST: BoardPeriod = {
  key: 'last',
  name: '11월',
  range: { from: '2026-11-01', to: '2026-11-30' },
  prev: { from: '2026-10-01', to: '2026-10-31' },
  prevName: '10월',
  yoy: { from: '2025-11-01', to: '2025-11-30' },
  partial: false,
  savedAt: '2026-12-05T08:55:00+09:00',
  today: RX_TODAY,
}
export const RX_PERIOD_THIS: BoardPeriod = {
  key: 'this',
  name: '12월',
  range: { from: '2026-12-01', to: '2026-12-04' },
  prev: { from: '2026-11-01', to: '2026-11-04' },
  prevName: '11월 같은 날',
  yoy: null,
  partial: true,
  savedAt: null,
  today: RX_TODAY,
}
export const RX_PERIODS: readonly BoardPeriod[] = [RX_PERIOD, RX_PERIOD_LAST, RX_PERIOD_THIS]

// 처방 묶음 여덟(통계 처방별 추세 묶음 모양)
export const RX_GROUPS: StatsRxGroup[] = [
  { id: 'g1', name: '물리치료', codes: ['PT01', 'PT02'], sortOrder: 0 },
  { id: 'g2', name: '도수치료', codes: ['DS030', 'DS060'], sortOrder: 1 },
  { id: 'g3', name: '주사', codes: ['IJ201', 'IJ301'], sortOrder: 2 },
  { id: 'g4', name: '체외충격파', codes: ['SW100', 'SW200'], sortOrder: 3 },
  { id: 'g5', name: '초음파', codes: ['US01'], sortOrder: 4 },
  { id: 'g6', name: '냉동치료', codes: ['CR01'], sortOrder: 5 },
  { id: 'g7', name: '테이핑', codes: ['TP01'], sortOrder: 6 },
  { id: 'g8', name: '견인', codes: ['TR01'], sortOrder: 7 },
]
export const RX_BOARD_GROUPS: BoardRxGroup[] = RX_GROUPS.map((group) => ({ key: groupKey(group.codes, group), name: group.name, codes: [...group.codes] }))
export const RX_KEYS: string[] = RX_BOARD_GROUPS.map((group) => group.key)
export const RX_CODE_NAMES: Record<string, string> = {
  PT01: '물리치료 기본',
  PT02: '물리치료 심층',
  DS030: '도수치료 30분',
  DS060: '도수치료 60분',
  IJ201: '관절강 주사',
  IJ301: '신경 차단술',
  SW100: '체외충격파 저강도',
  SW200: '체외충격파 고강도',
  US01: '초음파 치료',
  CR01: '냉동치료',
  TP01: '키네시오 테이핑',
  TR01: '경추 견인',
}
export const RX_DOCTORS = [
  { code: '01', name: '원장 A' },
  { code: '02', name: '원장 B' },
]

// ── board 합계(Worker 'board' 답의 진료·처방 칸) ──

const n = (x: number) => Math.floor(x)

function lineOf(i: number, scale: number, prevNull: boolean): RxLineTotals {
  const visits = n((300 - i * 30) * scale)
  const newPatients = n((24 - i * 2) * scale)
  const cohort = n((18 - i * 2) * scale)
  return {
    patients: n((120 - i * 12) * scale),
    newPatients,
    visits,
    returning: visits - newPatients,
    prevVisits: prevNull ? null : n(visits * (i % 2 === 0 ? 0.9 : 1.1)),
    cohort,
    back7: n(cohort * 0.3),
    back14: n(cohort * 0.5),
    back30: n(cohort * 0.7),
    once: n(cohort * 0.2),
  }
}

const PART_PATIENTS: Record<string, number> = { neck: 196, shoulder: 241, elbow: 30, hand: 88, back: 412, hip: 0, knee: 298, foot: 74, other: 60 }

function dxOf(scale: number): DxTotals {
  const parts = BODY_PARTS.map((part, p) => {
    const patients = n(PART_PATIENTS[part.id]! * scale)
    const visits = patients * 3
    const groups: Record<string, number> = {}
    if (visits > 0) RX_KEYS.slice(0, 5).forEach((key, g) => (groups[key] = n(visits * (0.1 + ((p + g) % 5) * 0.12))))
    return { part: part.id, patients, amount: patients * 85000, visits, groups }
  })
  // 5명 미만 코드는 그 밖으로(도우미 셈과 같은 규칙)
  const raw = [
    { code: 'M7966', patients: n(12 * scale) },
    { code: 'R51', patients: n(8 * scale) },
  ]
  const codes = raw.filter((c) => c.patients >= 5)
  const rest = raw.filter((c) => c.patients < 5)
  return { parts, other: { codes, restCodes: 4 + rest.length, restPatients: n(9 * scale) + rest.reduce((s, c) => s + c.patients, 0) } }
}

const FLOW: [number, number, number][] = [
  [2, 1, 0.18],
  [0, 1, 0.12],
  [0, 2, 0.1],
  [2, 3, 0.08],
  [1, 3, 0.06],
  [4, 2, 0.05],
  [5, 0, 0.04],
]

export function rxSetOf(scale: number, plain = { visits: n(1000 * scale), plain: n(186 * scale) }): RxSet {
  const lines: Record<string, RxLineTotals> = {}
  RX_BOARD_GROUPS.forEach((group, i) => {
    lines[group.key] = lineOf(i, scale, i === 7)
    group.codes.forEach((code, j) => (lines[`code:${code}`] = lineOf(i, scale * (j === 0 ? 0.6 : 0.4), i === 7)))
  })
  const together = { base: {} as Record<string, number>, pairs: {} as Record<string, number> }
  RX_KEYS.forEach((key) => (together.base[key] = lines[key]!.visits))
  for (let a = 0; a < 5; a += 1) {
    for (let b = 0; b < 5; b += 1) if (a !== b) together.pairs[`${RX_KEYS[a]}>${RX_KEYS[b]}`] = n(together.base[RX_KEYS[a]!]! * (0.05 + ((a + b) % 5) * 0.12))
  }
  const flow = { base: {} as Record<string, number>, pairs: {} as Record<string, number> }
  RX_KEYS.forEach((key) => (flow.base[key] = lines[key]!.newPatients))
  for (const [a, b, share] of FLOW) flow.pairs[`${RX_KEYS[a]}>${RX_KEYS[b]}`] = Math.max(1, n(flow.base[RX_KEYS[a]!]! * share))
  return { lines, plain, together, flow, dx: dxOf(scale) }
}

export const RX_TOTALS: RxTotals = {
  cohort: { from: '2026-10-06', to: '2026-11-04' },
  all: rxSetOf(1),
  byDoc: { 'doc:01': rxSetOf(0.6), 'doc:02': rxSetOf(0.4) },
}

export function boardTotalsOf(rx: RxTotals | null): BoardTotals {
  return { v: 1, summary: null, revenue: null, patients: null, retention: null, rx, people: null, ops: null }
}

// 달마다 저장된 board(46 진료만 온 비율 12달). 2026-03은 저장본이 없다
export function rxMonths(): Partial<Record<string, BoardTotals>> {
  const months: Partial<Record<string, BoardTotals>> = {}
  for (let m = 0; m < 12; m += 1) {
    const month = addMonths('2026-01', m)
    if (month === '2026-03') continue
    const plain = { visits: 2000 + m * 10, plain: 400 - m * 7 }
    const doc = { visits: 1200 + m * 6, plain: 250 - m * 5 }
    months[month] = boardTotalsOf({ cohort: null, all: rxSetOf(1, plain), byDoc: { 'doc:01': rxSetOf(0.6, doc) } })
  }
  return months
}

// ── 저장된 날 숫자(지금 stats_days, 42 · 45 · 43이 읽는다) ──

type DayLine = { code: string; patients: number; newPatients: number; returning: number }

function dayLines(i: number): DayLine[] {
  const lines: DayLine[] = [
    { code: 'PT01', patients: 20 + (i % 3), newPatients: 1, returning: 19 + (i % 3) },
    { code: 'PT02', patients: 6, newPatients: 0, returning: 6 },
    { code: 'DS060', patients: 5 + (i % 2), newPatients: 1, returning: 4 + (i % 2) },
    { code: 'DS030', patients: 2, newPatients: 0, returning: 2 },
    { code: 'IJ201', patients: 4, newPatients: 0, returning: 4 },
  ]
  if (i % 2 === 0) lines.push({ code: 'SW100', patients: 2, newPatients: 1, returning: 1 })
  if (i > 40) lines.push({ code: 'ZZ900', patients: 1, newPatients: 0, returning: 1 }) // 묶음 밖 처방(골라 보기 목록에만)
  return lines
}

export function rxDays(from = '2026-10-01', to = '2026-12-04'): DayPayload[] {
  return eachDay({ from, to })
    .filter((day) => weekdayOf(day) !== 7)
    .map((day, i): DayPayload => {
      const lines = dayLines(i)
      const groups = RX_BOARD_GROUPS.map((group) => {
        const mine = lines.filter((line) => group.codes.includes(line.code))
        const sum = (of: (line: DayLine) => number) => mine.reduce((s, line) => s + of(line), 0)
        return { id: group.key, patients: sum((l) => l.patients), newPatients: sum((l) => l.newPatients), returning: sum((l) => l.returning) }
      })
      return {
        schemaVersion: 2,
        quality: 'valid',
        day,
        partial: false,
        totals: { patients: 45 + (i % 3), newPatients: 3, returning: 42 + (i % 3), unknown: 0 },
        rx: lines.map((line) => ({ ...line, name: RX_CODE_NAMES[line.code] ?? '그 밖 처방', type: '' })),
        groups: groups.sort((a, b) => (a.id < b.id ? -1 : 1)),
        revisit: { cohort: 0, within7: null, within14: null },
      }
    })
}

// ── 매출 코드 합(지금 sales_code_totals, cRX 매출 칸) ──

export function rxRevenue(): RevenueInput {
  return {
    range: statsRange(RX_TODAY, '30d'),
    lastDay: '2026-12-04',
    days: [],
    codes: [
      { code: 'PT01', count: 600, amount: 9_000_000, missing: false },
      { code: 'PT02', count: 150, amount: 3_000_000, missing: false },
      { code: 'DS060', count: 150, amount: 15_000_000, missing: false },
      { code: 'ds030', count: 60, amount: 3_000_000, missing: false },
      { code: 'IJ201', count: 120, amount: 6_000_000, missing: false },
      { code: 'ZZ900', count: 5, amount: 50_000, missing: false },
    ],
    monthCodes: [],
    groups: [],
    noDayCodes: false,
  }
}

export function rxSources(over: Partial<BoardSources> = {}): BoardSources {
  return {
    ...blankSources(RX_PERIOD),
    clinic: { name: '샘플정형외과의원', emr: 'bit', hours: null },
    doctors: RX_DOCTORS,
    rxGroups: RX_GROUPS,
    totals: boardTotalsOf(RX_TOTALS),
    months: rxMonths(),
    days: rxDays(),
    revenue: rxRevenue(),
    helper: { version: '0.18.0', board: true },
    ...over,
  }
}

/** 진료·처방 칸만 채운 BoardData(다른 탭 slice는 이 시험과 상관없어 비워 둔다) */
export function rxData(src: BoardSources = rxSources()): BoardData {
  return {
    period: src.period,
    clinic: {
      name: src.clinic.name,
      doctors: src.doctors.map((d) => ({ ...d })),
      groups: [...src.rxGroups].sort((a, b) => a.sortOrder - b.sortOrder).map((group) => ({ key: groupKey(group.codes, group), name: group.name, codes: [...group.codes] })),
    },
    slices: { rx: collectRx(src) } as unknown as BoardSlices,
    notes: { helperOld: src.helper.version !== null && !src.helper.board, uisarang: src.clinic.emr === 'uisarang' },
  }
}

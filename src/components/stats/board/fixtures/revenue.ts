import { pickRange } from '@/components/stats/periodPick'
import type { RevenueInput } from '@/components/stats/revenueView'
import { groupDefs } from '@/components/stats/treatmentView'
import { statsRange, type StatsRange } from '@/components/stats/view'
import { computeRevenue } from '@/lib/analytics/board/revenue'
import type { BoardTotals } from '@/lib/analytics/board'
import { addMonths, compareYmd, eachDay, monthOf, monthRange, weekdayOf } from '@/lib/analytics/dates'
import { DEFAULT_HOURS } from '@/types/clinicProfile'
import type { InvItem } from '@/types/inventory'
import type { RevenueDayRow } from '@/types/revenue'
import type { StatsRxGroup } from '@/types/rxGroups'
import type { BoardPeriod } from '@/types/statsBoard'
import type { StatsRowsData, StatsRowsExtra } from '@/workers/stats/helperData'
import { blankSources, type BoardSources, type StaffMonth } from '../collect'

// 매출 탭 시험 자료(spec stats-board TASK-12). 병원 · 원장님 · 묶음 · 코드 · 차트번호 · 금액은 모두 지어낸 값이다. 오늘은 2026-12-05 (토).
// 기간 셋(최근 30일 · 11월 · 최근 12달)마다 매출 날 줄(RevenueInput) · 도우미 답(StatsRowsData → computeRevenue) · 급여 · 재고 · 진료시간을 같이 만든다

export const REVENUE_TODAY = '2026-12-05'
const LAST_DAY = '2026-12-04'
export type RevenueFixtureKey = 'q30d' | 'last' | 'q12m'
export const REVENUE_FIXTURE_KEYS: readonly RevenueFixtureKey[] = ['q30d', 'last', 'q12m']

export const FIXTURE_GROUPS: StatsRxGroup[] = [
  { id: 'g1', name: '도수치료', codes: ['MT01'], sortOrder: 0 },
  { id: 'g2', name: '주사', codes: ['IJ01', '641900010'], sortOrder: 1 },
  { id: 'g3', name: '물리치료', codes: ['PT01'], sortOrder: 2 },
  { id: 'g4', name: '체외충격파', codes: ['SW01'], sortOrder: 3 },
]
export const FIXTURE_DOCTORS = [
  { code: 'D1', name: '원장 A' },
  { code: 'D2', name: '원장 B' },
]
/** 지어낸 차트번호 모양(7자리 숫자 1000000~1000399). 자료 훑기 시험이 이것이 slice에 없는지 본다 */
export const FIXTURE_CHART = /\b1000[0-3]\d\d\b/

// 코드마다 진료한 날 하루 건수 · 1건 금액(달마다 조금씩 오른다)
const CODE_DAY: readonly { code: string; name: string; count: number; price: number; step: number }[] = [
  { code: 'MT01', name: '도수치료 60분', count: 4, price: 40_000, step: 500 },
  { code: 'IJ01', name: '관절강 주사', count: 3, price: 25_000, step: 0 },
  { code: '641900010', name: '주사약', count: 3, price: 8_000, step: 100 },
  { code: 'PT01', name: '물리치료', count: 12, price: 4_000, step: 20 },
  { code: 'SW01', name: '체외충격파', count: 2, price: 60_000, step: -300 },
  { code: 'AA157', name: '진찰료', count: 20, price: 12_000, step: 0 },
]

const isSunday = (date: string) => weekdayOf(date) === 7
const dayNo = (date: string) => Number(date.replaceAll('-', '')) % 97

// 매출 날 줄 하루: 일요일은 쉼, 11/18은 확인 필요로 저장된 옛 날(그날 비트 총진료비만), 나머지는 나눔이 있는 보통 날
function fakeDay(date: string): RevenueDayRow & { dayCodes: boolean } {
  const n = dayNo(date)
  const base = { date, newPatients: 3, returnVisits: 70, unconfirmed: false, splitUnconfirmed: false, dayCodes: true }
  if (isSunday(date)) {
    return { ...base, visits: 0, newPatients: 0, returnVisits: 0, total: 0, insurer: 0, noncovered: 0, copay: 0, otherTotal: 0, cash: 0, card: 0, transfer: 0, receivableIn: 0 }
  }
  const visits = 70 + (n % 9) * 3
  const total = 4_000_000 + (n % 7) * 150_000 + (n % 3) * 7
  if (date === '2026-11-18') {
    const money = { total: null, insurer: null, noncovered: null, copay: null, otherTotal: null, cash: null, card: null, transfer: null, receivableIn: null }
    return { ...base, visits, ...money, unconfirmed: true, roughTotal: total }
  }
  const insurer = Math.floor(total * 0.45)
  const copay = Math.floor(total * 0.18)
  const noncovered = Math.floor(total * (0.32 + (n % 5) * 0.01))
  const card = Math.floor(total * 0.7)
  const transfer = Math.floor(total * 0.2)
  return {
    ...base,
    visits,
    total,
    insurer,
    copay,
    noncovered,
    otherTotal: total - insurer - copay - noncovered,
    card,
    transfer,
    cash: total - card - transfer,
    receivableIn: weekdayOf(date) === 1 ? 50_000 + n * 100 : 0,
  }
}

const ALL_DAYS = eachDay({ from: '2024-11-01', to: LAST_DAY }).map(fakeDay)

const RANGES: Record<RevenueFixtureKey, () => StatsRange> = {
  q30d: () => statsRange(REVENUE_TODAY, '30d'),
  last: () => pickRange(REVENUE_TODAY, { kind: 'month', unit: 'day', month: '2026-11' }, false),
  q12m: () => statsRange(REVENUE_TODAY, '12m'),
}

export function revenueRange(key: RevenueFixtureKey): StatsRange {
  return RANGES[key]()
}

const PERIOD_KEY: Record<RevenueFixtureKey, BoardPeriod['key']> = { q30d: 'q30d', last: 'last', q12m: 'q12m' }

export function revenuePeriod(key: RevenueFixtureKey): BoardPeriod {
  const range = revenueRange(key)
  return {
    key: PERIOD_KEY[key],
    name: key === 'last' ? '11월' : range.name,
    range: { from: range.current.from, to: range.current.to },
    prev: { from: range.previous.from, to: range.previous.to },
    prevName: range.previous.name,
    yoy: range.lastYear === null ? null : { from: range.lastYear.from, to: range.lastYear.to },
    partial: compareYmd(range.current.to, LAST_DAY) >= 0 && key !== 'last',
    savedAt: null,
    today: REVENUE_TODAY,
  }
}

const workDaysIn = (from: string, to: string) => eachDay({ from, to }).filter((date) => !isSunday(date) && compareYmd(date, LAST_DAY) <= 0).length
const viewTo = (range: StatsRange) => (compareYmd(range.current.to, LAST_DAY) <= 0 ? range.current.to : LAST_DAY)

/** 매출 날 줄 · 보는 기간 코드 합 · 지난 13달 달마다 코드 합(처방 단가 추이용) */
export function revenueInput(key: RevenueFixtureKey, over: Partial<RevenueInput> = {}): RevenueInput {
  const range = revenueRange(key)
  const days = workDaysIn(range.current.from, viewTo(range))
  const months = Array.from({ length: 13 }, (_, i) => addMonths(monthOf(LAST_DAY), i - 12))
  return {
    range,
    lastDay: LAST_DAY,
    days: ALL_DAYS,
    codes: CODE_DAY.map(({ code, count, price }) => ({ code, count: count * days, amount: count * days * price, missing: false })),
    monthCodes: months.flatMap((month, i) => {
      const worked = workDaysIn(`${month}-01`, monthRange(month).to)
      return CODE_DAY.map(({ code, name, count, price, step }) => ({ month, code, name, count: count * worked, amount: count * worked * (price + step * i) }))
    }),
    groups: FIXTURE_GROUPS,
    noDayCodes: false,
    ...over,
  }
}

const CODE_SETS: readonly string[][] = [['MT01'], ['IJ01', '641900010'], ['PT01'], ['AA157'], ['MT01', 'PT01'], ['SW01', 'PT01']]
const compact = (date: string) => date.replaceAll('-', '')

/** 그 기간(앞 기간 첫날 ~ 이번 기간 끝)의 지어낸 도우미 답 v7: 진료한 날마다 환자·날 여섯 줄 */
export function revenueRows(key: RevenueFixtureKey, version: 6 | 7 = 7): StatsRowsData {
  const range = revenueRange(key)
  const from = range.previous.from
  const to = viewTo(range)
  const visits: StatsRowsExtra['visits'] = []
  const rows: StatsRowsData['rows'] = []
  const pays: NonNullable<StatsRowsExtra['pays']> = []
  const nonPays: NonNullable<StatsRowsExtra['nonPays']> = []
  eachDay({ from, to })
    .filter((date) => !isSunday(date))
    .forEach((date, i) => {
      const day = compact(date)
      for (let j = 0; j < 6; j++) {
        const chart = String(1_000_000 + ((i * 7 + j * 13) % 400))
        const time = `${String(9 + ((i + j) % 9)).padStart(2, '0')}${j % 2 === 0 ? '00' : '30'}`
        visits.push([chart, day, time, j === 3 ? '자동차보험' : '건강보험', j % 3 === 0 ? 'D2' : 'D1'])
        for (const code of CODE_SETS[j]) rows.push([chart, day, code, null])
        const pay = 5_000 + ((i * 31 + j * 17) % 20) * 7_000
        pays.push([chart, day, pay])
        if (j % 3 === 0) nonPays.push([chart, day, Math.floor(pay * 0.6)])
      }
      if (i % 5 === 0) visits.push([null, day, '1000', null, 'D1'])
    })
  const extra: StatsRowsExtra = {
    visits,
    people: [],
    doctors: FIXTURE_DOCTORS.map(({ code, name }) => [code, name]),
    doctorDays: [],
    pays,
    doses: [],
    ...(version === 7 ? { sexes: [], dx: [], nonPays } : {}),
  }
  return {
    v: version,
    from,
    to,
    summary: { visits: 0, patients: 0, newPatients: 0, noChart: 0, duplicate: 0, noFirst: 0 },
    days: [],
    patientDays: [],
    codes: CODE_DAY.map(({ code, name }) => [code, name]),
    rows,
    report: { daily: [], monthly: [] },
    extra,
  }
}

/** 이 기기 Worker 'board' 답(매출 탭만 셈, 다른 탭은 null) */
export function revenueTotals(key: RevenueFixtureKey, version: 6 | 7 = 7): BoardTotals {
  const range = revenueRange(key)
  const revenue = computeRevenue({
    range: { from: range.current.from, to: viewTo(range) },
    prev: { from: range.previous.from, to: range.previous.to },
    today: REVENUE_TODAY,
    rows: revenueRows(key, version),
    groups: groupDefs(FIXTURE_GROUPS),
    codeNames: Object.fromEntries(CODE_DAY.map(({ code, name }) => [code, name])),
    appts: [],
  })
  return { v: 1, summary: null, revenue, patients: null, retention: null, rx: null, people: null, ops: null }
}

/** 직원 탭 그달 급여(2025-12 ~ 2026-11, 12월은 아직 없음) */
export const FIXTURE_STAFF: StaffMonth[] = Array.from({ length: 12 }, (_, i) => {
  const month = addMonths('2025-12', i)
  const pay = 38_000_000 + i * 100_000
  return { month, employerCost: 4_000_000, costSavedOn: null, copiedOn: null, pay, cost: pay + 4_000_000, count: 9 }
})

const item = (id: string, name: string, bitCode: string | null, unitPrice: number | null, sortOrder: number): InvItem => ({
  id,
  categoryId: 'cat1',
  name,
  unit: '개',
  minQty: null,
  qty: 100,
  lastCountQty: null,
  lastCountedAt: null,
  expiry: null,
  vendor: null,
  unitPrice,
  bitCode,
  sortOrder,
  hidden: false,
  orderedAt: null,
})

/** 재고 탭 물품: 비트 코드 · 단가가 있는 것만 원가에 든다(장갑은 코드 없음, 테이프는 묶음 밖 코드, 붕대는 단가 없음) */
export const FIXTURE_INVENTORY: InvItem[] = [
  item('i1', '주사기', 'IJ01', 300, 0),
  item('i2', '주사약', '641900010', 2_500, 1),
  item('i3', '패드', 'pt01', 150, 2),
  item('i4', '젤', 'SW01', 800, 3),
  item('i5', '장갑', null, 100, 4),
  item('i6', '테이프', 'AA157', 50, 5),
  item('i7', '붕대', 'MT01', null, 6),
]

/** 그 기간의 화면 자료 전부(매출 탭이 읽는 칸) */
export function revenueSources(key: RevenueFixtureKey, over: Partial<BoardSources> = {}): BoardSources {
  return {
    ...blankSources(revenuePeriod(key)),
    totals: revenueTotals(key),
    revenue: revenueInput(key),
    rxGroups: FIXTURE_GROUPS,
    doctors: FIXTURE_DOCTORS,
    clinic: { name: '샘플정형외과의원', emr: 'bit', hours: DEFAULT_HOURS },
    staff: FIXTURE_STAFF,
    inventory: FIXTURE_INVENTORY,
    helper: { version: '0.18.0', board: true },
    ...over,
  }
}

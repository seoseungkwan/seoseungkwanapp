import { describe, expect, it } from 'vitest'
import { weekdayBuckets } from '@/components/dashboard/summary/view'
import type { BoardTotals } from '@/lib/analytics/board'
import { computeOps, type OpsTotals } from '@/lib/analytics/board/ops'
import { addMonths, eachDay, weekdayOf } from '@/lib/analytics/dates'
import { holidayEffect } from '@/lib/analytics/holidayEffect'
import { visitHours } from '@/lib/analytics/visitHours'
import { monthTrend, rateSummary } from '@/lib/calendar/counts'
import type { CalCountRow } from '@/types/calendar'
import { DEFAULT_HOURS } from '@/types/clinicProfile'
import type { DayPayload } from '@/types/payload'
import type { SnapshotBitBody } from '@/types/snapshot'
import type { StaffMember, WeekPlan } from '@/types/staff'
import type { BoardPeriod } from '@/types/statsBoard'
import { OPS_PREV_STAYS, OPS_STAYS } from '../fixtures/ops'
import { blankSources, type BoardSources } from './index'
import { collectOps } from './ops'

// 운영·예약 탭 모으기(spec stats-board design.md §2 · REQ-10016): 화면 자료 → 합계 조각. 이미 있는 카드는 지금 셈 함수를 그대로 불러
// 같은 숫자를 싣고(시간대별 접수 visitHours · 요일별 내원 weekdayBuckets · 휴일 앞뒤 holidayEffect · 예약 monthTrend · rateSummary),
// 새 칸(직원 1명당 · 계절 · Worker 합계)은 합계만 싣는다. 숫자·이름은 모두 지어낸 값이다. 2026-12-05는 토요일이다
const TODAY = '2026-12-05'
const PERIOD: BoardPeriod = {
  key: 'q30d',
  name: '최근 30일',
  range: { from: '2026-11-05', to: '2026-12-04' },
  prev: { from: '2026-10-06', to: '2026-11-04' },
  prevName: '지난 30일',
  yoy: { from: '2025-11-05', to: '2025-12-04' },
  partial: false,
  savedAt: null,
  today: TODAY,
}

const day = (ymd: string, patients: number, partial = false): DayPayload => ({
  schemaVersion: 2,
  quality: 'valid',
  day: ymd,
  partial,
  totals: { patients, newPatients: 0, returning: patients, unknown: 0 },
  rx: [],
  groups: [],
  revisit: { cohort: 0, within7: null, within14: null },
})

// 2024-01-01 ~ 오늘: 일요일은 쉬고, 내원 = 20 + (요일 × 3) + (그 달 % 4). 오늘 줄은 덜 끝남
const DAYS: DayPayload[] = eachDay({ from: '2024-01-01', to: TODAY }).flatMap((ymd) => {
  const w = weekdayOf(ymd)
  if (w === 7) return []
  return [day(ymd, 20 + w * 3 + (Number(ymd.slice(5, 7)) % 4), ymd === TODAY)]
})

// 시간대별 접수(저장본 bit 칸): 월 9시 2건 · 월 10시 1건 · 화 13시 1건 · 토 8시 전 1건
const HOURS = visitHours(
  [
    { d: '2026-11-09', h: 9 },
    { d: '2026-11-09', h: 9 },
    { d: '2026-11-09', h: 10 },
    { d: '2026-11-10', h: 13 },
    { d: '2026-11-14', h: 7 },
  ],
  PERIOD.range.from,
  PERIOD.range.to,
)

const BIT: SnapshotBitBody = {
  v: 1,
  mix: {
    all: { total: { people: 0, visits: 0 }, compared: false, age: [], insurance: [], city: [], town: [] },
    new: { total: { people: 0, visits: 0 }, compared: false, age: [], insurance: [], city: [], town: [] },
  },
  hours: HOURS,
  doctors: { kind: 'single' },
  sunap: null,
  sunapDoctors: null,
  period: null,
  checks: { noChart: 0, duplicate: 0, noFirst: 0 },
}

const cal = (dayYmd: string, kindId: string, kindName: string, status: CalCountRow['status'], extra: Partial<CalCountRow> = {}): CalCountRow => ({
  day: dayYmd,
  staffId: 's1',
  staffName: '치료사 1',
  kindId,
  kindName,
  status,
  auto: null,
  origDay: null,
  gMoved: false,
  ...extra,
})
const CAL_ROWS: CalCountRow[] = [
  cal('2026-01-15', 'k1', '도수', 'came'),
  cal('2026-10-20', 'k1', '도수', 'came'),
  cal('2026-10-21', 'k2', '주사', 'cancel'),
  cal('2026-11-06', 'k1', '도수', 'came'),
  cal('2026-11-07', 'k1', '도수', 'noshow'),
  cal('2026-11-10', 'k2', '주사', 'auto', { auto: 'noshow' }),
  cal('2026-11-11', 'k2', '주사', 'came', { origDay: '2026-11-04' }),
  cal('2026-12-01', 'k1', '도수', 'cancel'),
  cal('2026-12-08', 'k2', '주사', 'auto'),
]

const opsOf = (ops: OpsTotals | null): BoardTotals => ({ v: 1, summary: null, revenue: null, patients: null, retention: null, rx: null, people: null, ops })

const OPS: OpsTotals = {
  arrivals: {
    open: [1, 1, 0, 0, 0, 1, 0],
    all: { n: 4, wd: [2, 1, 0, 0, 0, 1, 0], mn: [[1, 53, 1], [1, 79, 1], [2, 57, 1], [6, 42, 1]] },
    byDoc: { 'd:01': { n: 2, wd: [1, 1, 0, 0, 0, 0, 0], mn: [[1, 53, 1], [2, 57, 1]] } },
    byRx: { t0000000000000001: { n: 2, wd: [2, 0, 0, 0, 0, 0, 0], hr: [[1, 8, 1], [1, 13, 1]] } },
    byDocRx: { 'd:01': { t0000000000000001: { n: 1, wd: [1, 0, 0, 0, 0, 0, 0], hr: [[1, 8, 1]] } } },
  },
  prevArrivals: null,
  appts: { visits: 10, booked: 6, noshow: 2, lost: 31000, lead: [1, 2, 3, 0, 1] },
  prevAppts: { visits: 8, booked: 4, noshow: 1, lost: 12000, lead: [0, 1, 1, 0, 0] },
}

const monthVisits = (n: number, doc: number, rx: number): OpsTotals => ({
  arrivals: {
    open: [0, 0, 0, 0, 0, 0, 0],
    all: { n, wd: [n, 0, 0, 0, 0, 0, 0], mn: [] },
    byDoc: { 'd:01': { n: doc, wd: [doc, 0, 0, 0, 0, 0, 0], mn: [] } },
    byRx: { t0000000000000001: { n: rx, wd: [rx, 0, 0, 0, 0, 0, 0], hr: [] } },
    byDocRx: { 'd:01': { t0000000000000001: { n: 1, wd: [1, 0, 0, 0, 0, 0, 0], hr: [] } } },
  },
  prevArrivals: null,
  appts: { visits: n, booked: 0, noshow: 0, lost: n * 100, lead: [0, 0, 0, 0, 0] },
  prevAppts: null,
})

const plan = (staffId: string): WeekPlan => ({
  id: `p-${staffId}`,
  staffId,
  from: '2020-01-01',
  week: [
    { start: 540, end: 1080, lunchFrom: 780, lunchTo: 840 },
    { start: 540, end: 1080, lunchFrom: 780, lunchTo: 840 },
    { start: 540, end: 1080, lunchFrom: 780, lunchTo: 840 },
    { start: 540, end: 1080, lunchFrom: 780, lunchTo: 840 },
    { start: 540, end: 1080, lunchFrom: 780, lunchTo: 840 },
    { start: 570, end: 780, lunchFrom: null, lunchTo: null }, // 토 09:30~13:00
    null,
  ],
  sat: 'every',
})
const member = (id: string, name: string): StaffMember => ({
  id,
  name,
  job: '물리치료사',
  jobOther: null,
  employment: 'regular',
  weeklyHours: 40,
  hiredOn: '2020-01-01',
  leftOn: null,
  phone: null,
  birthday: null,
  address: null,
  bank: null,
  accountNo: null,
  calendarStaffId: null,
  memo: null,
  usedBefore: 0,
  usedBeforeFrom: null,
  carryStart: 0,
  registeredOn: '2020-01-01',
})

function sources(over: Partial<BoardSources> = {}): BoardSources {
  return {
    ...blankSources(PERIOD),
    clinic: { name: '샘플정형외과의원', emr: 'bit', hours: DEFAULT_HOURS },
    bit: BIT,
    days: DAYS,
    calendar: { rows: CAL_ROWS, today: TODAY, onReread: () => undefined },
    totals: opsOf(OPS),
    months: { '2026-11': opsOf(monthVisits(400, 150, 90)), '2026-10': opsOf(monthVisits(380, 140, 80)), '2025-12': opsOf(monthVisits(300, 100, 60)) },
    doctors: [
      { code: '01', name: '원장 A' },
      { code: '02', name: '원장 B' },
    ],
    ...over,
  }
}

/** 합계 조각 어디에도 차트번호 모양 글(숫자만 5자리 이상) · 'YYYY-MM-DD' 글 · NaN · Infinity가 없다 */
function expectTotalsOnly(value: unknown, path = 'slice'): void {
  if (typeof value === 'string') {
    expect(value, path).not.toMatch(/^\d{5,}$/)
    expect(value, path).not.toMatch(/\d{4}-\d{2}-\d{2}/)
  } else if (typeof value === 'number') {
    expect(Number.isFinite(value), path).toBe(true)
  } else if (Array.isArray(value)) {
    value.forEach((item, i) => expectTotalsOnly(item, `${path}[${i}]`))
  } else if (value !== null && typeof value === 'object') {
    for (const [key, item] of Object.entries(value)) {
      expect(key, path).not.toMatch(/^\d{5,}$/)
      expect(item, `${path}.${key}`).not.toBeUndefined()
      expectTotalsOnly(item, `${path}.${key}`)
    }
  } else {
    expect(value === null || typeof value === 'boolean', path).toBe(true)
  }
}

describe('AC-10016.1 운영·예약 모으기: 이미 있는 카드는 지금 셈 그대로', () => {
  it('AC-10016.1: 70 시간대별 접수(전체)는 저장본 bit 칸 visitHours 그대로이고 병원 진료시간을 함께 싣는다', () => {
    const slice = collectOps(sources())
    expect(slice.heat).toEqual(HOURS)
    expect(slice.clinicHours).toEqual(DEFAULT_HOURS)
    expect(collectOps(sources({ bit: null })).heat).toBeNull()
    expect(collectOps(sources({ clinic: { name: '', emr: 'bit', hours: null } })).clinicHours).toBeNull()
  })

  it('AC-10016.1: 69 요일별 내원(전체)은 WeekdaySection 셈(weekdayBuckets)과 같은 요일 평균이고, 하루 평균 내원은 끝난 날 평균(버림)이다', () => {
    const slice = collectOps(sources())
    const buckets = weekdayBuckets(DAYS, { ...PERIOD.range, label: '' })!
    expect(slice.week!.rows.map((row) => row.name)).toEqual(['월', '화', '수', '목', '금', '토', '일'])
    for (const bucket of buckets) {
      const row = slice.week!.rows[Number(bucket.key) - 1]
      expect(row.average).toBe(bucket.values[0])
      expect(row.partial).toBe(bucket.state !== 'complete')
    }
    expect(slice.week!.rows[6].average).toBeNull() // 일요일 진료한 날 없음
    const mean = (from: string, to: string) => {
      const rows = DAYS.filter((row) => row.day >= from && row.day <= to && !row.partial)
      return Math.floor(rows.reduce((total, row) => total + row.totals.patients, 0) / rows.length)
    }
    expect(slice.week!.average).toBe(mean(PERIOD.range.from, PERIOD.range.to))
    expect(slice.week!.prev).toBe(mean(PERIOD.prev!.from, PERIOD.prev!.to))
    expect(slice.week!.yoy).toBe(mean(PERIOD.yoy!.from, PERIOD.yoy!.to))
    expect(collectOps(sources({ days: null })).week).toBeNull()
  })

  it('AC-10016.1: 71 휴일 앞뒤는 holidayEffect(최근 12달 저장된 하루 숫자) 그대로다', () => {
    expect(collectOps(sources()).holiday).toEqual(holidayEffect({ today: TODAY, days: DAYS }))
    expect(collectOps(sources({ days: null })).holiday).toBeNull()
  })

  it('AC-10016.1: 93 · 94 예약은 calendarCounts 셈 — 이번 달을 넣은 12달 monthTrend와 보는 기간 rateSummary 종류별 줄이다', () => {
    const slice = collectOps(sources())
    const months = Array.from({ length: 12 }, (_, i) => addMonths('2026-12', i - 11))
    expect(slice.calendar).not.toBeNull()
    if (slice.calendar === null || typeof slice.calendar === 'string') throw new Error('예약 칸')
    expect(slice.calendar.current).toBe('2026-12')
    expect(slice.calendar.months).toEqual(monthTrend(CAL_ROWS, months))
    const inView = CAL_ROWS.filter((row) => row.day >= PERIOD.range.from && row.day <= PERIOD.range.to)
    expect(slice.calendar.kinds).toEqual(rateSummary(inView).byKind.map(({ label, total, cancel, moved, noshow }) => ({ label, total, cancel, moved, noshow })))
    expect(collectOps(sources({ calendar: { rows: 'reading', today: TODAY, onReread: () => undefined } })).calendar).toBe('reading')
    expect(collectOps(sources({ calendar: { rows: 'failed', today: TODAY, onReread: () => undefined } })).calendar).toBe('failed')
    expect(collectOps(sources({ calendar: { rows: [], today: TODAY, onReread: () => undefined } })).calendar).toBeNull()
    expect(collectOps(sources({ calendar: null })).calendar).toBeNull()
  })
})

describe('AC-10016.3 직원 1명당 환자 · 계절 겹쳐 보기', () => {
  it('AC-10016.3: 76 = 시마다 그 시 접수 합 ÷ 진료한 날마다 그 시에 근무한 사람(분 ÷ 60, 점심·하루 휴가 뺌)의 합, 소수 첫째 자리 버림', () => {
    const schedule = {
      members: [member('m1', '치료사 1'), member('m2', '치료사 2')],
      plans: [plan('m1'), plan('m2')],
      changes: [],
      leaves: [{ id: 'l1', groupId: 'g1', staffId: 'm2', day: '2026-11-10', kind: 'annual' as const, part: null, paid: true, memo: null }],
    }
    const slice = collectOps(sources({ schedule }))
    if (slice.perStaff === null || slice.perStaff === 'no-schedule') throw new Error('직원 칸')
    // 진료시간(월~금 9~18 · 토 9~13)으로 9시~17시
    expect(slice.perStaff.hours).toEqual([9, 10, 11, 12, 13, 14, 15, 16, 17])
    // 기간 진료한 날: 월~금 22일(근무 2명, 11/10 화요일은 휴가로 1명) · 토 4일(09:30부터 2명)
    // 9시: 접수 2 ÷ (평일 22일 × 2 − 1 + 토 4일 × 2 × 0.5) = 2 ÷ 47 = 0.04…
    expect(slice.perStaff.values[0]).toBe(0)
    // 10시: 1 ÷ (43 + 토 4일 × 2) = 1 ÷ 51
    expect(slice.perStaff.values[1]).toBe(0)
    // 13시: 점심이라 평일 근무 0, 토는 13시에 끝남 → 사람 0 → 값 없음
    expect(slice.perStaff.values[4]).toBeNull()
    const heavy = collectOps(
      sources({ schedule, bit: { ...BIT, hours: { ...HOURS, rows: HOURS.rows.map((row) => ({ ...row, cells: row.cells.map((c, i) => (i === 1 ? c * 100 : c)) })) } } }),
    )
    if (heavy.perStaff === null || heavy.perStaff === 'no-schedule') throw new Error('직원 칸')
    expect(heavy.perStaff.values[0]).toBe(4.2) // 200 ÷ 47 = 4.25… → 4.2
  })

  it('AC-10016.3: 근무표가 없거나 사람이 없으면 76은 근무표 없음, 시간대별 접수가 없으면 null', () => {
    expect(collectOps(sources({ schedule: null })).perStaff).toBe('no-schedule')
    expect(collectOps(sources({ schedule: { members: [], plans: [], changes: [], leaves: [] } })).perStaff).toBe('no-schedule')
    expect(collectOps(sources({ bit: null })).perStaff).toBeNull()
  })

  it('AC-10016.3: 77 = 최근 3해(올해 · 작년 · 재작년) 해마다 달별 저장된 내원 합, 이번 달(집계 중)과 앞으로 올 달은 값 없음', () => {
    const slice = collectOps(sources())
    expect(slice.season!.years).toEqual([2024, 2025, 2026])
    const sumOf = (month: string) => DAYS.filter((row) => row.day.startsWith(month)).reduce((total, row) => total + row.totals.patients, 0)
    expect(slice.season!.values[0][0]).toBe(sumOf('2024-01'))
    expect(slice.season!.values[1][11]).toBe(sumOf('2025-12'))
    expect(slice.season!.values[2][10]).toBe(sumOf('2026-11'))
    expect(slice.season!.values[2][11]).toBeNull()
    expect(collectOps(sources({ days: DAYS.filter((row) => row.day >= '2025-01-01') })).season!.values[0]).toEqual(Array(12).fill(null))
    expect(collectOps(sources({ days: null })).season).toBeNull()
  })

  it('AC-10016.3: 77 거르기 = 저장본 달 열쇠(months) board 합계의 그 달 접수(전체 · 원장님 · 처방 · 원장님×처방)', () => {
    expect(collectOps(sources()).seasonBy).toEqual({
      '2026-11': { all: 400, byDoc: { 'd:01': 150 }, byRx: { t0000000000000001: 90 }, byDocRx: { 'd:01': { t0000000000000001: 1 } } },
      '2026-10': { all: 380, byDoc: { 'd:01': 140 }, byRx: { t0000000000000001: 80 }, byDocRx: { 'd:01': { t0000000000000001: 1 } } },
      '2025-12': { all: 300, byDoc: { 'd:01': 100 }, byRx: { t0000000000000001: 60 }, byDocRx: { 'd:01': { t0000000000000001: 1 } } },
    })
    expect(collectOps(sources({ months: { '2026-11': opsOf(null) } })).seasonBy).toEqual({})
  })
})

describe('AC-10016.4 Worker 합계 · 놓친 매출 12달', () => {
  it('AC-10016.4: 이 기간 board 합계의 운영 칸(접수 나눔 · 예약)을 그대로 싣고, 없으면 null이다', () => {
    const slice = collectOps(sources())
    expect(slice.board).toBe(true)
    expect(slice.visits).toEqual(OPS.arrivals)
    expect(slice.prevVisits).toBeNull()
    expect(slice.appts).toEqual(OPS.appts)
    expect(slice.prevAppts).toEqual(OPS.prevAppts)
    const none = collectOps(sources({ totals: null }))
    expect(none.board).toBe(false)
    expect([none.visits, none.prevVisits, none.appts, none.prevAppts]).toEqual([null, null, null, null])
    expect(collectOps(sources({ totals: opsOf(null) })).board).toBe(false)
  })

  it('AC-10016.4: 98 작은 선은 이번 달을 넣은 12달 저장본 놓친 매출(만 원, 버림)이고 저장본이 없는 달은 값 없음', () => {
    const slice = collectOps(sources())
    expect(slice.lostMonths!.labels).toEqual(['1월', '2월', '3월', '4월', '5월', '6월', '7월', '8월', '9월', '10월', '11월', '12월'])
    expect(slice.lostMonths!.values).toEqual([null, null, null, null, null, null, null, null, null, 3, 4, null])
    expect(collectOps(sources({ months: {} })).lostMonths).toBeNull()
  })
})

describe('AC-10016.1 합계만: 조각에 차트번호 · 환자별 날짜가 없다', () => {
  it('AC-10016.1: Worker가 센 진짜 합계로 모아도 조각에는 합계 숫자 · 이름 · 달 글뿐이다', () => {
    const real = computeOps({
      range: PERIOD.range,
      prev: PERIOD.prev,
      today: TODAY,
      rows: {
        v: 6,
        from: '2026-10-06',
        to: '2026-12-04',
        summary: { visits: 1, patients: 1, newPatients: 0, noChart: 0, duplicate: 0, noFirst: 0 },
        days: [],
        patientDays: [['123456', '20261110', 1, null]],
        codes: [],
        rows: [['123456', '20261110', 'MM042', null]],
        report: { daily: [], monthly: [] },
        extra: { visits: [['123456', '20261110', '0915', null, '01']], people: [], doctors: [], doctorDays: [], pays: [['123456', '20261110', 9000]], doses: [] },
      },
      groups: [{ id: 't0000000000000001', codes: ['MM042'] }],
      codeNames: {},
      appts: [{ chart: '123456', day: '2026-11-10', staff: 's1', kind: 'k1', state: 'came', made: '2026-11-03' }],
    })
    const slice = collectOps(sources({ totals: opsOf(real) }))
    expectTotalsOnly(slice)
    expect(JSON.stringify(slice)).not.toContain('123456')
  })
})

// ── new-stay: 102 환자가 머문 시간 · 코드 찾기 목록 ──
describe('AC-10905.2 · AC-10906.5 102 머문 시간 모으기', () => {
  it('AC-10906.5: 이 기간 board 합계(불러온 자료든 저장본 board 줄이든)의 stays · prevStays를 그대로 싣고, 열쇠가 있고 null이 아니면 known이다', () => {
    const slice = collectOps(sources({ totals: opsOf({ ...OPS, stays: OPS_STAYS, prevStays: OPS_PREV_STAYS }) }))
    expect(slice.stay).toEqual({ now: OPS_STAYS, prev: OPS_PREV_STAYS, known: true })
    const noPrev = collectOps(sources({ totals: opsOf({ ...OPS, stays: OPS_STAYS, prevStays: null }) }))
    expect(noPrev.stay).toEqual({ now: OPS_STAYS, prev: null, known: true })
  })

  it('AC-10905.2: 옛 저장 줄(stays 열쇠 없음) · 옛 도우미(stays null)는 known 거짓, board 합계가 없으면 stay는 null이다', () => {
    expect(collectOps(sources()).stay).toEqual({ now: null, prev: null, known: false })
    expect(collectOps(sources({ totals: opsOf({ ...OPS, stays: null, prevStays: null }) })).stay).toEqual({ now: null, prev: null, known: false })
    expect(collectOps(sources({ totals: null })).stay).toBeNull()
    expect(collectOps(sources({ totals: opsOf(null) })).stay).toBeNull()
  })

  it('AC-10905.4: 코드 찾기 목록(catalog)은 원장님 줄 만들기와 같은 rxCatalog — 불러온 날 처방 코드 · 이름(코드마다 하나, 뒤의 날 이름, 이름 차례), 불러온 날이 없으면 빈 목록', () => {
    const rxDay = (ymd: string, rx: { code: string; name: string }[]): DayPayload => ({
      ...day(ymd, 10),
      rx: rx.map(({ code, name }) => ({ code, name, type: '', patients: 1, newPatients: 0, returning: 1 })),
    })
    const days = [rxDay('2026-11-10', [{ code: 'MM042', name: '옛 이름' }, { code: 'DS060', name: '도수치료 60분' }]), rxDay('2026-11-11', [{ code: 'mm042', name: '표층열 치료' }])]
    const slice = collectOps(sources({ days }))
    // 이름 차례(rxCatalog)
    expect(slice.catalog).toEqual([
      { code: 'DS060', name: '도수치료 60분' },
      { code: 'mm042', name: '표층열 치료' },
    ])
    expect(collectOps(sources({ days: null })).catalog).toEqual([])
  })
})

// stats-compare: 비교할 쪽으로 12달보다 앞의 며칠을 고르면 그날들도 읽는다. 기간이 정해진 카드(71 · 77)에 그 며칠이 섞이면 안 된다
describe('AC-12608.7 비교할 쪽으로 읽은 옛 날은 기간이 정해진 카드에 섞이지 않는다', () => {
  const recent = DAYS.filter((row) => row.day >= '2025-12-05')
  const old = (from: string, to: string) => DAYS.filter((row) => row.day >= from && row.day <= to)
  const against = (from: string, to: string, over: Partial<BoardPeriod> = {}): BoardPeriod => ({ ...PERIOD, key: 'custom', prev: { from, to }, yoy: null, span: 'week', ...over })
  const steady = collectOps(sources({ days: recent }))

  it('AC-12608.7: 한 주나 하루만 읽은 옛 달은 77에 없다(며칠 합을 한 달로 보이지 않는다). 71도 그대로다', () => {
    const got = collectOps(sources({ days: [...old('2025-10-13', '2025-10-18'), ...recent], period: against('2025-10-13', '2025-10-18') }))
    expect(steady.season!.values[1]![9]).toBeNull()
    expect(got.season).toEqual(steady.season)
    expect(got.holiday).toEqual(steady.holiday)
    // 여러 날을 작년 같은 때와 볼 때(두 달에 걸친 30일)도 같다
    const year = collectOps(sources({ days: [...old('2025-10-06', '2025-12-04'), ...recent], period: { ...PERIOD, prev: { from: '2025-11-05', to: '2025-12-04' }, vs: 'year' } }))
    expect(year.season!.values[1]!.slice(0, 11)).toEqual(Array(11).fill(null))
    expect(year.holiday).toEqual(steady.holiday)
  })

  it('AC-12608.7: 보는 쪽이 옛 날이어도 같고, 통째로 읽은 옛 달은 지금처럼 센다', () => {
    const swapped = against('2026-11-09', '2026-11-14', { range: { from: '2025-10-13', to: '2025-10-18' } })
    expect(collectOps(sources({ days: [...old('2025-10-13', '2025-10-18'), ...recent], period: swapped })).season).toEqual(steady.season)
    const whole = collectOps(sources({ days: [...old('2025-10-01', '2025-10-31'), ...recent], period: against('2025-10-01', '2025-10-31', { span: 'month' }) }))
    expect(whole.season!.values[1]![9]).toBe(old('2025-10-01', '2025-10-31').reduce((all, row) => all + row.totals.patients, 0))
  })
})

describe('AC-17711.1 71 연휴 앞뒤에 병원 휴진일', () => {
  // 병원 정보 휴진일(지어낸 날): 2026-09-09(수)는 공휴일이 아니어서, 그날 쉬면 휴진일을 쳐야만 9/8 · 9/10이 연휴 앞뒤가 된다
  const MID_WEEK = '2026-09-09'
  const closedOn = (dates: readonly string[]): Partial<BoardSources> => ({
    days: DAYS.filter((row) => !dates.includes(row.day)),
    clinic: { name: '샘플정형외과의원', emr: 'bit', hours: DEFAULT_HOURS, closedDates: dates },
  })

  it('AC-17711.1: 휴진일도 공휴일처럼 쉬는 날로 쳐서 연휴 전날 · 다음 날을 정한다(holidayEffect의 closedDates)', () => {
    const got = collectOps(sources(closedOn([MID_WEEK])))
    const days = DAYS.filter((row) => row.day !== MID_WEEK)
    expect(got.holiday).toEqual(holidayEffect({ today: TODAY, days, closedDates: [MID_WEEK] }))
    // 휴진일을 치지 않은 셈과 다르다(9/8 · 9/10이 연휴 앞뒤에 든다)
    expect(got.holiday).not.toEqual(holidayEffect({ today: TODAY, days }))
    expect(got.holidayClosed).toBe(true)
  })

  it('AC-17711.1: 최근 12달 안 휴진일(2026-08-14 금)이 있으면 holidayClosed가 참이다', () => {
    expect(collectOps(sources(closedOn(['2026-08-14']))).holidayClosed).toBe(true)
    expect(collectOps(sources(closedOn(['2025-08-14', '2026-08-14', '2026-12-25']))).holidayClosed).toBe(true)
  })

  it('AC-17711.1: 휴진일이 없거나 모두 세는 범위(오늘 12달 전 같은 날 ~ 어제) 밖이면 공휴일만으로 세고 holidayClosed가 거짓이다(지금 그대로)', () => {
    const plain = collectOps(sources())
    expect(plain.holiday).toEqual(holidayEffect({ today: TODAY, days: DAYS }))
    expect(plain.holidayClosed).toBe(false)
    // 범위 밖: 12달 전 같은 날의 하루 앞 · 오늘 · 앞으로 올 날
    const outside = ['2025-12-04', TODAY, '2026-12-25']
    const got = collectOps(sources({ clinic: { name: '샘플정형외과의원', emr: 'bit', hours: DEFAULT_HOURS, closedDates: outside } }))
    expect(got.holidayClosed).toBe(false)
    expect(got.holiday).toEqual(plain.holiday)
    expect(collectOps(sources({ clinic: { name: '샘플정형외과의원', emr: 'bit', hours: DEFAULT_HOURS, closedDates: [] } })).holidayClosed).toBe(false)
    // 세는 범위 첫날 · 끝날(어제)은 안이다
    expect(collectOps(sources({ clinic: { name: '샘플정형외과의원', emr: 'bit', hours: DEFAULT_HOURS, closedDates: ['2025-12-05'] } })).holidayClosed).toBe(true)
    expect(collectOps(sources({ clinic: { name: '샘플정형외과의원', emr: 'bit', hours: DEFAULT_HOURS, closedDates: ['2026-12-04'] } })).holidayClosed).toBe(true)
  })

  it('AC-17711.1: 날 숫자가 없으면 71 줄이 없고 holidayClosed도 거짓이다. 조각에는 날짜 글을 싣지 않는다(합계만)', () => {
    const none = collectOps(sources({ ...closedOn(['2026-08-14']), days: null }))
    expect(none.holiday).toBeNull()
    expect(none.holidayClosed).toBe(false)
    expectTotalsOnly(collectOps(sources(closedOn(['2026-08-14']))))
  })
})

import { visitHours } from '@/lib/analytics/visitHours'
import type { MonthRate } from '@/lib/calendar/shapes'
import { DEFAULT_HOURS } from '@/types/clinicProfile'
import type { BoardPeriod } from '@/types/statsBoard'
import { blankSources, collectAll, type BoardData } from '../collect'
import type { OpsSlice } from '../collect/ops'

// 운영·예약 탭 시험 자료(spec stats-board design.md §0 fixtures/<탭>.ts). 숫자 · 이름은 모두 지어낸 값이고 합계뿐이다
// (차트번호 · 환자 이름 · 환자별 날짜 줄 없음). 오늘 = 2026-12-05(토)

export const OPS_G1 = 't0000000000000001' // 물리치료: MM042
export const OPS_G2 = 't0000000000000002' // 도수치료: DS060
export const OPS_TODAY = '2026-12-05'

const Q30: BoardPeriod = {
  key: 'q30d',
  name: '최근 30일',
  range: { from: '2026-11-05', to: '2026-12-04' },
  prev: { from: '2026-10-06', to: '2026-11-04' },
  prevName: '지난 30일',
  yoy: { from: '2025-11-05', to: '2025-12-04' },
  partial: false,
  savedAt: null,
  today: OPS_TODAY,
}
/** 기간 셋: 최근 30일 · 11월 · 올해 누적(비교 기간 없음) */
export const OPS_PERIODS = {
  q30d: Q30,
  m11: { ...Q30, key: 'm11', name: '11월', range: { from: '2026-11-01', to: '2026-11-30' }, prev: { from: '2026-10-01', to: '2026-10-31' }, prevName: '10월', yoy: { from: '2025-11-01', to: '2025-11-30' } },
  ytd: { ...Q30, key: 'ytd', name: '올해 누적', range: { from: '2026-01-01', to: '2026-11-30' }, prev: null, prevName: '', yoy: { from: '2025-01-01', to: '2025-11-30' } },
} satisfies Record<string, BoardPeriod>

/** 시간대별 접수(저장본 bit 칸): 월 9시 3건 · 월 10시 5건 · 화 9시 2건 · 토 8시 전 1건(8시 칸) · 일 10시 1건 */
export const OPS_HEAT = visitHours(
  [
    ...Array.from({ length: 3 }, () => ({ d: '2026-11-09', h: 9 })),
    ...Array.from({ length: 5 }, () => ({ d: '2026-11-09', h: 10 })),
    ...Array.from({ length: 2 }, () => ({ d: '2026-11-10', h: 9 })),
    { d: '2026-11-14', h: 7 },
    { d: '2026-11-15', h: 10 },
  ],
  Q30.range.from,
  Q30.range.to,
)

const monthRate = (month: string, total: number, cancel: number, moved: number, noshow: number): MonthRate => ({ month, total, cancel, moved, noshow })
/** 예약 탭 12달(이번 달 12월은 집계 중) */
export const OPS_MONTHS: MonthRate[] = [
  monthRate('2026-01', 1100, 90, 50, 70),
  monthRate('2026-02', 1000, 80, 40, 60),
  monthRate('2026-03', 1150, 92, 55, 71),
  monthRate('2026-04', 1180, 95, 60, 75),
  monthRate('2026-05', 1190, 96, 61, 76),
  monthRate('2026-06', 1210, 98, 62, 77),
  monthRate('2026-07', 1220, 99, 63, 78),
  monthRate('2026-08', 1230, 100, 64, 79),
  monthRate('2026-09', 1240, 101, 65, 80),
  monthRate('2026-10', 1200, 100, 60, 75),
  monthRate('2026-11', 1284, 108, 66, 83),
  monthRate('2026-12', 300, 20, 10, 5),
]

/** 운영·예약 합계 조각 하나(모든 칸이 찬 것) */
export const OPS_SLICE: OpsSlice = {
  board: true,
  heat: OPS_HEAT,
  week: {
    rows: [
      { name: '월', average: 112, partial: false },
      { name: '화', average: 101, partial: false },
      { name: '수', average: 96, partial: false },
      { name: '목', average: 99, partial: false },
      { name: '금', average: 103, partial: false },
      { name: '토', average: 58, partial: false },
      { name: '일', average: null, partial: false },
    ],
    average: 95,
    prev: 90,
    yoy: 80,
  },
  clinicHours: [...DEFAULT_HOURS],
  visits: {
    open: [4, 4, 4, 4, 4, 4, 1],
    all: {
      n: 64,
      wd: [41, 10, 0, 0, 0, 5, 8],
      mn: [
        [1, 53, 4], // 월 08:50 문 열기 전
        [1, 54, 10], // 09:00
        [1, 78, 2], // 13:00 점심
        [1, 83, 3], // 13:50 점심
        [1, 84, 5], // 14:00
        [1, 104, 7], // 17:20
        [1, 105, 6], // 17:30 닫기 30분 전
        [1, 110, 1], // 18:20 닫은 뒤 → 닫기 30분 전 칸
        [2, 60, 10], // 화 10:00
        [6, 52, 2], // 토 08:40 문 열기 전
        [6, 76, 3], // 토 12:40 닫기 30분 전(토 13:00 닫음)
        [7, 60, 9], // 일 휴진 요일 → 세지 않음
      ],
    },
    byDoc: { 'd:01': { n: 2, wd: [2, 0, 0, 0, 0, 0, 0], mn: [[1, 53, 1], [1, 78, 1]] } },
    byRx: {
      [OPS_G1]: { n: 12, wd: [8, 4, 0, 0, 0, 0, 0], hr: [[1, 9, 6], [1, 10, 2], [2, 9, 4]] },
      [OPS_G2]: { n: 0, wd: [0, 0, 0, 0, 0, 0, 0], hr: [] },
      'code:MM042': { n: 12, wd: [8, 4, 0, 0, 0, 0, 0], hr: [[1, 9, 6], [1, 10, 2], [2, 9, 4]] },
    },
    byDocRx: { 'd:01': { 'code:MM042': { n: 4, wd: [4, 0, 0, 0, 0, 0, 0], hr: [[1, 9, 4]] } } },
  },
  prevVisits: {
    open: [4, 4, 4, 4, 4, 4, 0],
    all: { n: 50, wd: [30, 10, 0, 0, 0, 10, 0], mn: [[1, 53, 3], [1, 105, 2]] },
    byDoc: {},
    byRx: { [OPS_G1]: 8, [OPS_G2]: 0, 'code:MM042': 8 },
    byDocRx: { 'd:01': { 'code:MM042': 2 } },
  },
  perStaff: { hours: [9, 10, 11, 12, 13, 14, 15, 16, 17], values: [2.9, 4.1, 3.4, 1.6, null, 3, 2.9, 2.8, 2.2] },
  season: {
    years: [2024, 2025, 2026],
    values: [
      [930, 931, 932, 933, 934, 935, 936, 937, 938, 939, 940, 941],
      [1000, 1000, 1000, 1000, 1000, 1000, 1000, 1000, 1000, 1000, 1000, 1000],
      [1050, 1060, 1070, 1080, 1090, 1050, 1060, 1070, 1080, 1090, 1050, null],
    ],
  },
  seasonBy: {
    '2026-11': { all: 1050, byDoc: { 'd:01': 150 }, byRx: { [OPS_G1]: 90, 'code:MM042': 90 }, byDocRx: { 'd:01': { 'code:MM042': 30 } } },
    '2025-11': { all: 1000, byDoc: { 'd:01': 140 }, byRx: { [OPS_G1]: 80, 'code:MM042': 80 }, byDocRx: { 'd:01': { 'code:MM042': 25 } } },
  },
  holiday: [
    { key: 'usual', name: '평소', days: 240, average: 95, vsUsual: null },
    { key: 'before', name: '연휴 전날', days: 6, average: 118, vsUsual: 25 },
    { key: 'after', name: '연휴 다음 날', days: 6, average: 131, vsUsual: 38 },
  ],
  calendar: {
    current: '2026-12',
    months: OPS_MONTHS,
    kinds: [
      { label: '도수', total: 412, cancel: 31, moved: 10, noshow: 18 },
      { label: '진료', total: 222, cancel: 24, moved: 5, noshow: 18 },
      { label: '빈 종류', total: 0, cancel: 0, moved: 0, noshow: 0 },
    ],
  },
  appts: { visits: 2000, booked: 1096, noshow: 82, lost: 4_100_000, lead: [182, 264, 221, 216, 117] },
  prevAppts: { visits: 1800, booked: 948, noshow: 90, lost: 4_700_000, lead: [100, 100, 100, 100, 100] },
  lostMonths: { labels: ['1월', '2월', '3월', '4월', '5월', '6월', '7월', '8월', '9월', '10월', '11월', '12월'], values: [null, null, null, null, null, null, null, null, 450, 470, 410, 120] },
}

/** 운영·예약 조각을 넣은 BoardData(원장님 둘 · 처방 묶음 둘). over로 칸을 바꾸고 more로 기간 · 까닭 표시를 바꾼다 */
export function opsData(over: Partial<OpsSlice> = {}, more: { period?: BoardPeriod; notes?: BoardData['notes'] } = {}): BoardData {
  const base = collectAll(blankSources(more.period ?? Q30))
  return {
    ...base,
    clinic: {
      name: '샘플정형외과의원',
      doctors: [
        { code: '01', name: '원장 A' },
        { code: '02', name: '원장 B' },
      ],
      groups: [
        { key: OPS_G1, name: '물리치료', codes: ['MM042'] },
        { key: OPS_G2, name: '도수치료', codes: ['DS060'] },
      ],
    },
    slices: { ...base.slices, ops: { ...OPS_SLICE, ...over } },
    notes: more.notes ?? { helperOld: false, uisarang: false },
  }
}

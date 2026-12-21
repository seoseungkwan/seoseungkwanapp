// 총투여량이 없는 날 다시 읽기(spec inv-bit-out TASK-3, REQ-17702 · AC-17702.4): 도우미 0.28.0 이상이면 저장 표시 day_qty가 거짓인 날도
// 다시 읽을 날로 고르고, 판이 낮거나 day_qty를 모르면 지금 규칙 그대로다. 저절로 올리기(uploadPlan · marksOfResult)와 통계 [비트에서 불러오기]
// (savedMark · planRevenue)가 같은 규칙을 쓴다. 순수 함수만 본다. 날짜 · 숫자는 모두 지어낸 값이다(오늘 2026-12-21, 어제 12-20)
import { describe, expect, it } from 'vitest'
import { eachDay } from '@/lib/analytics/dates'
import { marksOfResult, revenueSaved, uploadPlan, type PlanInput } from '@/lib/autoUpload/plan'
import { QTY_HELPER } from '@/lib/bridge/versions'
import type { SavedSalesMark } from '@/lib/storage/autoUpload'
import type { DateRange } from '@/types/dates'
import type { RevenueDayCodeRow, RevenueDayRow } from '@/types/revenue'
import { planRevenue, savedMark } from './sync'

const TODAY = '2026-12-21'
const YESTERDAY = '2026-12-20'
// 채울 기간 1달 = 11월 1일 ~ 12월 20일
const FILL = { from: '2026-11-01', to: YESTERDAY }

const mark = (over: Partial<SavedSalesMark> = {}): SavedSalesMark => ({ date: '2026-12-01', dayCodes: true, unconfirmed: false, roughTotal: null, ...over })
const marks = (range: DateRange, over: Partial<SavedSalesMark> = {}): SavedSalesMark[] => eachDay(range).map((date) => mark({ date, ...over }))

describe('AC-17702.4 savedMark: 도우미 0.28.0 이상이면 day_qty 거짓인 날은 다 저장되지 않은 날', () => {
  it.each([QTY_HELPER, '0.28.5', '0.31.0', '1.2.3'])('AC-17702.4 도우미 %s: dayQty 거짓이면 거짓(다시 읽음), 참이면 참', (version) => {
    expect(savedMark(mark({ dayQty: false }), version)).toBe(false)
    expect(savedMark(mark({ dayQty: true }), version)).toBe(true)
  })

  it.each(['0.27.0', '0.20.0', '0.13.0', '0.7.0', 'x.y.z', null, undefined])('AC-17702.4 도우미 %j(0.28.0 미만 · 모름)면 dayQty 거짓이어도 지금 규칙 그대로(참)', (version) => {
    expect(savedMark(mark({ dayQty: false }), version)).toBe(true)
  })

  it('AC-17702.4 dayQty를 모르는 저장 표시(열쇠 없음)는 거짓으로 보지 않는다(지금 규칙 그대로)', () => {
    expect(savedMark(mark(), QTY_HELPER)).toBe(true)
    expect(savedMark({ dayCodes: true, unconfirmed: false }, QTY_HELPER)).toBe(true)
  })

  it('AC-17702.4 dayQty가 참이어도 다른 규칙은 그대로다(날 단위 줄 없음 · 확인 필요한 날은 거짓)', () => {
    expect(savedMark(mark({ dayQty: true, dayCodes: false }), QTY_HELPER)).toBe(false)
    expect(savedMark(mark({ dayQty: true, unconfirmed: true, roughTotal: 1000 }), QTY_HELPER)).toBe(false)
    expect(savedMark(mark({ dayQty: false, dayCodes: false }), '0.27.0')).toBe(false)
  })
})

describe('AC-17702.4 통계 [비트에서 불러오기]: planRevenue가 day_qty 거짓인 날을 31일 덩어리로 다시 읽는다', () => {
  const rows = [...marks({ from: '2026-10-01', to: '2026-11-30' }, { dayQty: false }), ...marks({ from: '2026-12-01', to: YESTERDAY }, { dayQty: true })]
  const savedOf = (version: string) => new Map(rows.map((row) => [row.date, savedMark(row, version)]))
  const whole = { from: '2026-10-01', to: YESTERDAY }

  it('AC-17702.4 도우미 0.28.0: 거짓인 10 · 11월(61일)과 늘 다시 읽는 어제만, 새것부터 31일 이하 덩어리', () => {
    expect(planRevenue(whole, TODAY, false, savedOf(QTY_HELPER))).toEqual([
      { from: YESTERDAY, to: YESTERDAY },
      { from: '2026-10-31', to: '2026-11-30' },
      { from: '2026-10-01', to: '2026-10-30' },
    ])
  })

  it('AC-17702.4 도우미 0.27.0: 지금처럼 어제만', () => {
    expect(planRevenue(whole, TODAY, false, savedOf('0.27.0'))).toEqual([{ from: YESTERDAY, to: YESTERDAY }])
  })
})

describe('AC-17702.4 저절로 올리기: uploadPlan · revenueSaved가 같은 규칙, 채울 기간 안만', () => {
  const input = (sales: SavedSalesMark[], helperVersion: string | null): PlanInput => ({
    today: TODAY,
    months: 1,
    throughDay: YESTERDAY,
    sales,
    coverage: [FILL],
    marks: { days: [], months: [] },
    groups: null,
    helperVersion,
  })
  // 채울 기간 앞(10월)도 거짓이지만 채울 기간 밖이라 고르지 않는다
  const sales = [...marks({ from: '2026-10-01', to: '2026-11-30' }, { dayQty: false }), ...marks({ from: '2026-12-01', to: YESTERDAY }, { dayQty: true })]

  it('AC-17702.4 도우미 0.28.0: 채울 기간 안 day_qty 거짓인 11월만 다시 읽는다(31일 덩어리, 새것부터)', () => {
    expect(uploadPlan(input(sales, QTY_HELPER))).toEqual([
      { kind: 'revenue', range: { from: '2026-11-01', to: '2026-11-30' } },
    ])
  })

  it('AC-17702.4 도우미 0.27.0 · 판 모름: 할 일 없음(지금과 같다)', () => {
    expect(uploadPlan(input(sales, '0.27.0'))).toEqual([])
    expect(uploadPlan(input(sales, null))).toEqual([])
  })

  it('AC-17702.4 day_qty를 모르는 저장 표시(데스크 함수 전)는 판이 높아도 다시 읽지 않는다', () => {
    expect(uploadPlan(input(marks(FILL), QTY_HELPER))).toEqual([])
  })

  it('AC-17702.4 revenueSaved는 날마다 savedMark 그대로다', () => {
    const map = revenueSaved([mark({ date: '2026-12-01', dayQty: false }), mark({ date: '2026-12-02', dayQty: true }), mark({ date: '2026-12-03' })], QTY_HELPER)
    expect([...map]).toEqual([
      ['2026-12-01', false],
      ['2026-12-02', true],
      ['2026-12-03', true],
    ])
  })
})

describe('AC-17702.4 marksOfResult: 방금 저장한 답의 dayQty', () => {
  const day = (date: string): RevenueDayRow => ({
    date,
    visits: 3,
    newPatients: 0,
    returnVisits: 3,
    total: 300,
    insurer: 100,
    noncovered: 100,
    copay: 100,
    otherTotal: 0,
    cash: 300,
    card: 0,
    transfer: 0,
    receivableIn: 0,
    unconfirmed: false,
    splitUnconfirmed: false,
  })
  const days = [day('2026-12-01'), day('2026-12-02')]

  it('AC-17702.4 dayCodes 줄이 칸 다섯이면 날마다 dayQty 참(줄이 없는 날도 — 그 범위를 qty로 읽었다)', () => {
    expect(marksOfResult({ days, codes: [], dayCodes: [['2026-12-01', 'INJ01', 1, 100, 0.5]] })).toEqual([
      { date: '2026-12-01', dayCodes: true, unconfirmed: false, roughTotal: null, dayQty: true },
      { date: '2026-12-02', dayCodes: true, unconfirmed: false, roughTotal: null, dayQty: true },
    ])
  })

  it('AC-17702.4 dayCodes 줄이 칸 넷이면 dayQty 거짓', () => {
    expect(marksOfResult({ days, codes: [], dayCodes: [['2026-12-01', 'INJ01', 1, 100]] }).map((row) => row.dayQty)).toEqual([false, false])
  })

  it('AC-17702.4 칸 넷인 줄이 하나라도 섞이면 거짓(저장 함수의 day_qty와 같다)', () => {
    const dayCodes: RevenueDayCodeRow[] = [
      ['2026-12-01', 'INJ01', 1, 100, 0.5],
      ['2026-12-02', 'INJ01', 1, 100],
    ]
    expect(marksOfResult({ days, codes: [], dayCodes }).map((row) => row.dayQty)).toEqual([false, false])
  })

  it('AC-17702.4 dayCodes가 빈 목록이거나 없으면 dayQty 열쇠를 두지 않는다(qty를 보냈는지 모름)', () => {
    for (const row of marksOfResult({ days, codes: [], dayCodes: [] })) expect(Object.hasOwn(row, 'dayQty')).toBe(false)
    for (const row of marksOfResult({ days, codes: [] })) expect(Object.hasOwn(row, 'dayQty')).toBe(false)
  })
})

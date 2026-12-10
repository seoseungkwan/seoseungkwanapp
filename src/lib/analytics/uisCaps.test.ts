import { describe, expect, it } from 'vitest'
import { eachDay, weekdayOf } from '@/lib/analytics/dates'
import type { DateRange } from '@/types/dates'
import type { UisRxRow } from '@/types/uisarang'
import type { RxPeriod, UisCoverage } from '@/types/uisMerge'
import { uisCapsOf, uisRevenueCodes } from './uisCaps'

// 의사랑 합친 자료의 caps · 넣을 파일 표 상태 · 기간 줄 상태 · 처방 금액 입력 셈(specs/uis-merge design.md §5-1 · §5-2).
// 순수 셈이다. 처방 코드 · 이름은 지어낸 것이다. 2026-11-01은 일요일 — 11월은 일요일 다섯 날(1 · 8 · 15 · 22 · 29)을 쉰다

const NOV: DateRange = { from: '2026-11-01', to: '2026-11-30' }
const OCT: DateRange = { from: '2026-10-01', to: '2026-10-31' }
const days = (from: string, to: string) => eachDay({ from, to })
const workDays = (from: string, to: string) => days(from, to).filter((day) => weekdayOf(day) !== 7)
const WORKED_NOV = workDays('2026-11-01', '2026-11-30') // 25일
const LAST = '2026-12-10' // 마지막 끝난 날(오늘 2026-12-11의 어제)
const R30: DateRange = { from: '2026-11-11', to: '2026-12-10' } // 기본 '최근 30일'

const fullNov = (over: Partial<UisCoverage> = {}): UisCoverage => ({
  kinds: { rxlog: [NOV], paid: [NOV], dayppl: [NOV], daysum: [NOV], paysum: [] },
  rxPeriods: [NOV],
  codes: 40,
  worked: WORKED_NOV,
  range: NOV,
  ...over,
})
const NONE: UisCoverage = { kinds: { rxlog: [], paid: [], dayppl: [], daysum: [], paysum: [] }, rxPeriods: [], codes: 0, worked: [], range: null }
const caps = (coverage: UisCoverage, range: DateRange, periodName = '지난달', lastDay = LAST) => uisCapsOf({ coverage, range, lastDay, periodName })
const daysRow = (tone: 'ok' | 'part' | 'none', n: number, m: number) => ({ kind: 'days', tone, n, m })
const NO_CAPS = { time: false, dx: false, dose: false, stay: false, receivable: false, nextRsv: false }

describe('AC-11111.3 · AC-11101.6 uisCapsOf: 보는 범위가 합친 범위 안에 다 들고 모두 덮으면 ok', () => {
  it('AC-11111.3: 지난달(11월)을 11월 합친 자료가 다 덮으면 ok · 일곱 줄 모두 있어요 · caps 모두 됨', () => {
    const got = caps(fullNov(), NOV)
    expect(got.state).toBe('ok')
    expect(got.missing).toEqual([])
    expect(got.rows).toEqual({
      rxlog: daysRow('ok', 25, 25),
      paid: daysRow('ok', 25, 25),
      dayppl: daysRow('ok', 25, 25),
      codes: { kind: 'codes', tone: 'ok', count: 40 },
      daysum: daysRow('ok', 25, 25),
      rxqty: daysRow('ok', 25, 25),
      paysum: { kind: 'byPaid', tone: 'ok' },
    })
    expect(got.caps).toEqual({ ...NO_CAPS, pay: true, rxAmount: true, payNote: '지난달 일일수입통계 아래쪽 표가 없어요.', rxMonths: [] })
  })

  it('AC-11101.6: 합친 범위 안 쉬는 날(환자 0명)은 셀 날이 아니다 — 처방량이 진료한 날 하루 줄만 있어도 다 덮는다', () => {
    const daily = WORKED_NOV.map((day) => ({ from: day, to: day }))
    const got = caps(fullNov({ rxPeriods: daily }), NOV)
    expect(got.rows.rxqty).toEqual(daysRow('ok', 25, 25))
    expect(got.caps.rxAmount).toBe(true)
    expect(got.state).toBe('ok')
  })

  it('AC-11101.6: 셀 날은 마지막 끝난 날까지다(보는 범위가 그 뒤로 가도 그 날들은 세지 않음)', () => {
    const got = caps(NONE, { from: '2026-12-01', to: '2026-12-31' }, '이번 달')
    expect(got.rows.rxlog).toEqual(daysRow('none', 10, 0))
    expect(got.rows.rxqty).toEqual(daysRow('none', 10, 0))
  })
})

describe('AC-11111.3 · AC-11109.4 uisCapsOf: 보는 범위가 합친 범위에 걸치면 ok가 아니다(Worker 보드 null과 같은 조건)', () => {
  it('AC-11111.3: 기본 최근 30일(11/11~12/10)이 11월 합본에 걸치면 part — 합친 범위 밖 12월 열흘은 셀 날이고 덮지 않음', () => {
    const got = caps(fullNov(), R30, '최근 30일')
    // 셀 날 = 11/11~11/30 진료한 17일 + 합친 범위 밖 12/1~12/10 열흘 = 27일, 덮은 날 = 17일
    expect(got.state).toBe('part')
    expect(got.rows.rxlog).toEqual(daysRow('part', 27, 17))
    expect(got.rows.paid).toEqual(daysRow('part', 27, 17))
    expect(got.rows.dayppl).toEqual(daysRow('part', 27, 17))
    expect(got.rows.daysum).toEqual(daysRow('part', 27, 17))
    // 11월 한 달 처방량 줄은 보는 범위 안에 통째로 들지 않아 tileRx가 쓰지 않는다 → 셀 날이 모두 빈다
    expect(got.rows.rxqty).toEqual(daysRow('none', 27, 0))
    expect(got.rows.codes).toEqual({ kind: 'codes', tone: 'ok', count: 40 })
    expect(got.rows.paysum).toEqual(daysRow('none', 27, 0))
    expect(got.missing).toEqual(['rxlog', 'paid', 'dayppl', 'daysum', 'rxqty'])
    expect(got.caps.pay).toBe(false)
    expect(got.caps.rxAmount).toBe(false)
    expect(got.caps.rxMonths).toEqual(['11월', '12월'])
    expect(got.caps.payNote).toBe('최근 30일 일일수입통계 아래쪽 표가 없어요.')
  })

  it('AC-11109.4: 어느 종류가 합친 범위 밖 날을 덮는다고 적혀 있어도 그 날은 늘 덮지 않음으로 센다', () => {
    const wide = { from: '2026-11-01', to: '2026-12-10' }
    const got = caps(fullNov({ kinds: { rxlog: [wide], paid: [wide], dayppl: [wide], daysum: [wide], paysum: [wide] } }), R30, '최근 30일')
    expect(got.rows.rxlog).toEqual(daysRow('part', 27, 17))
    expect(got.rows.paysum).toEqual(daysRow('part', 27, 17))
    expect(got.state).toBe('part')
  })

  it('AC-11109.4: 보는 범위가 합친 범위 앞으로 걸쳐도 part(합친 범위 밖 10월 날은 모두 셀 날)', () => {
    const got = caps(fullNov(), { from: '2026-10-25', to: '2026-11-30' }, '직접 고른 기간')
    // 셀 날 = 10/25~10/31 일곱 날 + 11월 진료한 25일 = 32일
    expect(got.state).toBe('part')
    expect(got.rows.rxlog).toEqual(daysRow('part', 32, 25))
    expect(got.rows.rxqty).toEqual(daysRow('part', 32, 25))
    expect(got.caps.rxMonths).toEqual(['10월'])
  })
})

describe('AC-11111.2 uisCapsOf: 보는 범위와 겹치는 합친 범위가 없으면 none', () => {
  it('AC-11111.2: 합친 자료가 없으면 none · 일곱 줄 모두 없어요(합친 범위 밖 모든 날이 셀 날)', () => {
    const got = caps(NONE, NOV)
    expect(got.state).toBe('none')
    expect(got.rows).toEqual({
      rxlog: daysRow('none', 30, 0),
      paid: daysRow('none', 30, 0),
      dayppl: daysRow('none', 30, 0),
      codes: { kind: 'codes', tone: 'none', count: 0 },
      daysum: daysRow('none', 30, 0),
      rxqty: daysRow('none', 30, 0),
      paysum: daysRow('none', 30, 0),
    })
    expect(got.caps.pay).toBe(false)
    expect(got.caps.rxAmount).toBe(false)
    expect(got.caps.rxMonths).toEqual(['11월'])
  })

  it('AC-11111.2: 합친 범위가 10월이고 보는 범위가 11월이면 겹치지 않아 none', () => {
    const oct = fullNov({
      kinds: { rxlog: [OCT], paid: [OCT], dayppl: [OCT], daysum: [OCT], paysum: [] },
      rxPeriods: [OCT],
      worked: workDays('2026-10-01', '2026-10-31'),
      range: OCT,
    })
    expect(caps(oct, NOV).state).toBe('none')
    expect(caps(oct, NOV).rows.rxlog).toEqual(daysRow('none', 30, 0))
  })
})

describe('AC-11111.4 · AC-11101.6 · AC-11101.7 · AC-11110.3 uisCapsOf: 일부만 덮을 때', () => {
  it('AC-11110.3 · AC-11111.4: 환자별 수납이 11/1~11/15만 덮으면 그 줄은 part · pay 아님 · 모자란 종류는 환자별 수납 하나', () => {
    const got = caps(fullNov({ kinds: { rxlog: [NOV], paid: [{ from: '2026-11-01', to: '2026-11-15' }], dayppl: [NOV], daysum: [NOV], paysum: [] } }), NOV)
    // 11/1~11/15 진료한 날 = 15일 − 일요일 셋(1 · 8 · 15) = 12일
    expect(got.rows.paid).toEqual(daysRow('part', 25, 12))
    expect(got.caps.pay).toBe(false)
    expect(got.state).toBe('part')
    expect(got.missing).toEqual(['paid'])
  })

  it('AC-11101.7: 환자별 수납이 다 덮지 않으면 매출 합계 줄은 매출 합계 파일이 덮은 날로 센다', () => {
    const half = [{ from: '2026-11-01', to: '2026-11-15' }]
    expect(caps(fullNov({ kinds: { rxlog: [NOV], paid: half, dayppl: [NOV], daysum: [NOV], paysum: [] } }), NOV).rows.paysum).toEqual(daysRow('none', 25, 0))
    expect(caps(fullNov({ kinds: { rxlog: [NOV], paid: half, dayppl: [NOV], daysum: [NOV], paysum: [NOV] } }), NOV).rows.paysum).toEqual(daysRow('ok', 25, 25))
    expect(caps(fullNov({ kinds: { rxlog: [NOV], paid: [], dayppl: [NOV], daysum: [NOV], paysum: half } }), NOV).rows.paysum).toEqual(daysRow('part', 25, 12))
  })

  it('AC-11101.7: 환자별 수납이 다 덮으면 매출 합계 파일과 상관없이 환자별 수납 합으로 채워요', () => {
    expect(caps(fullNov({ kinds: { rxlog: [NOV], paid: [NOV], dayppl: [NOV], daysum: [NOV], paysum: [] } }), NOV).rows.paysum).toEqual({ kind: 'byPaid', tone: 'ok' })
    expect(caps(fullNov({ kinds: { rxlog: [NOV], paid: [NOV], dayppl: [NOV], daysum: [NOV], paysum: [NOV] } }), NOV).rows.paysum).toEqual({ kind: 'byPaid', tone: 'ok' })
  })

  it('AC-11101.6: 처방 목록이 없으면 그 줄은 없어요 · 다른 것이 다 덮어도 part · 모자란 종류는 처방 목록', () => {
    const got = caps(fullNov({ codes: 0 }), NOV)
    expect(got.rows.codes).toEqual({ kind: 'codes', tone: 'none', count: 0 })
    expect(got.state).toBe('part')
    expect(got.missing).toEqual(['codes'])
  })

  it('AC-11111.4: 모자란 종류는 시안 차례(처방 기록 · 환자별 수납 · 환자 목록 · 처방 목록 · 날 합계 · 처방량)이고 매출 합계는 넣지 않는다', () => {
    const got = caps(fullNov({ kinds: { rxlog: [], paid: [], dayppl: [], daysum: [], paysum: [] }, rxPeriods: [], codes: 0 }), NOV)
    expect(got.state).toBe('part')
    expect(got.missing).toEqual(['rxlog', 'paid', 'dayppl', 'codes', 'daysum', 'rxqty'])
  })

  it('AC-11101.6: 처방량은 tileRx로 덮음을 본다 — 11/1~11/20 하루 줄만 있으면 11/21~11/30 진료한 날이 빈다', () => {
    const daily = days('2026-11-01', '2026-11-20').map((day) => ({ from: day, to: day }))
    const got = caps(fullNov({ rxPeriods: daily }), NOV)
    // 11/21~11/30 진료한 날 = 10일 − 일요일 둘(22 · 29) = 8일
    expect(got.rows.rxqty).toEqual(daysRow('part', 25, 17))
    expect(got.missing).toEqual(['rxqty'])
    expect(got.state).toBe('part')
  })

  it('AC-11110.4: tileRx가 빈 날이 있으면 rxAmount 아님 · rxMonths = 빈 날이 든 달 {M}월 차례대로', () => {
    const got = caps(fullNov({ rxPeriods: [] }), { from: '2026-10-25', to: '2026-11-30' }, '직접 고른 기간')
    expect(got.caps.rxAmount).toBe(false)
    expect(got.caps.rxMonths).toEqual(['10월', '11월'])
    expect(got.rows.rxqty).toEqual(daysRow('none', 32, 0))
  })

  it('AC-11110.4: 한 주 · 한 달 · 하루가 아닌 처방량 기간은 tileRx가 쓰지 않아 덮지 않는다', () => {
    const got = caps(fullNov({ rxPeriods: [{ from: '2026-11-01', to: '2026-11-29' }] }), NOV)
    expect(got.caps.rxAmount).toBe(false)
    expect(got.rows.rxqty).toEqual(daysRow('none', 25, 0))
  })
})

// ── 처방 금액 입력(AC-11110.6) ─────────────────────────────

const line = (code: string, qty: number, amount: number, name = `${code} 처방`): UisRxRow => ({ code, name, qty, amount })
const period = (from: string, to: string, rows: UisRxRow[]): RxPeriod => ({ from, to, payload: { v: 1, rows, total: rows.reduce((n, row) => n + row.amount, 0) } })
const TODAY = '2026-12-11'
const NOV_MONTH = period('2026-11-01', '2026-11-30', [line('A001', 10, 10_000), line('B002', 2, 5_000)])
const NOV_03 = period('2026-11-03', '2026-11-03', [line('A001', 1, 1_000)]) // 한 달 줄 안 하루 줄
const CODE_DAYS: Array<[string, string, number]> = [
  ['2026-11-03', 'A001', 2],
  ['2026-11-10', 'A001', 3],
  ['2026-11-04', 'B002', 1],
  ['2026-10-31', 'A001', 9], // 보는 범위 밖
]
const revenue = (over: Partial<Parameters<typeof uisRevenueCodes>[0]> = {}) =>
  uisRevenueCodes({ rxPeriods: [NOV_MONTH, NOV_03], codeDays: CODE_DAYS, range: NOV, months: [], coverage: fullNov(), today: TODAY, ...over })

describe('AC-11110.6 uisRevenueCodes: 처방 금액 입력은 tileRx가 고른 처방량 기간들의 코드별 총액 + 처방 기록 건수', () => {
  it('AC-11110.6: 한 달 줄과 그 안 하루 줄을 겹쳐 더하지 않는다(11월 한 달 줄 하나만) · 건수는 보는 범위 안 처방 기록 (날, 코드) 합', () => {
    expect(revenue().codes).toEqual([
      { code: 'A001', count: 5, amount: 10_000, missing: false },
      { code: 'B002', count: 1, amount: 5_000, missing: false },
    ])
  })

  it('AC-11110.6: 순서를 바꿔 넣어도 같다(하루 줄이 먼저여도 한 달 줄 하나)', () => {
    expect(revenue({ rxPeriods: [NOV_03, NOV_MONTH] }).codes).toEqual(revenue().codes)
  })

  it('AC-11110.6: 한 주 줄 + 하루 줄로 덮으면 고른 기간들을 더한다(겹친 하루 줄은 버림)', () => {
    const week = period('2026-11-02', '2026-11-08', [line('A001', 3, 3_000)])
    const inWeek = period('2026-11-04', '2026-11-04', [line('A001', 1, 777)])
    const nov01 = period('2026-11-01', '2026-11-01', [line('A001', 1, 1_000), line('C003', 1, 500)])
    const got = revenue({ rxPeriods: [week, inWeek, nov01], range: { from: '2026-11-01', to: '2026-11-08' } })
    expect(got.codes).toEqual([
      { code: 'A001', count: 2, amount: 4_000, missing: false },
      { code: 'C003', count: 0, amount: 500, missing: false },
    ])
  })

  it('AC-11110.6: 합친 범위 안 쉬는 날은 빈 날이 아니다(진료한 날 하루 줄만으로 ok)', () => {
    const daily = WORKED_NOV.map((day) => period(day, day, [line('A001', 1, 100)]))
    const got = revenue({ rxPeriods: daily })
    expect(got.codes).toEqual([{ code: 'A001', count: 5, amount: 2_500, missing: false }])
  })

  it('AC-11110.6: tileRx가 보는 범위를 덮지 못하면 codes는 빈 배열', () => {
    const daily = days('2026-11-01', '2026-11-10').map((day) => period(day, day, [line('A001', 1, 100)]))
    expect(revenue({ rxPeriods: daily }).codes).toEqual([])
    expect(revenue({ range: R30 }).codes).toEqual([])
  })

  it('AC-11110.6: monthCodes는 달마다 tileRx(그 달)이 덮는 달만 그 달 코드별 총액 + 그 달 건수', () => {
    const octPart = days('2026-10-01', '2026-10-05').map((day) => period(day, day, [line('A001', 1, 100)]))
    const coverage = fullNov({ range: { from: '2026-10-01', to: '2026-11-30' }, worked: [...workDays('2026-10-01', '2026-10-31'), ...WORKED_NOV] })
    const got = revenue({ rxPeriods: [NOV_MONTH, NOV_03, ...octPart], months: ['2026-10', '2026-11', '2026-12'], coverage })
    expect(got.monthCodes).toEqual([
      { month: '2026-11', code: 'A001', name: 'A001 처방', count: 5, amount: 10_000 },
      { month: '2026-11', code: 'B002', name: 'B002 처방', count: 1, amount: 5_000 },
    ])
  })

  it('AC-11110.6: 건수는 코드 글자의 앞뒤 빈칸 · 대소문자를 맞춰 센다', () => {
    const got = revenue({ codeDays: [['2026-11-03', ' a001 ', 4]] })
    expect(got.codes[0]).toEqual({ code: 'A001', count: 4, amount: 10_000, missing: false })
  })
})

import { describe, expect, it } from 'vitest'
import { addDays, compareYmd, eachDay, weekdayOf } from '@/lib/analytics/dates'
import { uisCapsOf } from '@/lib/analytics/uisCaps'
import { countNext, countRsvMonths, rsvViewOf, type UisRsv, type UisRsvDay } from '@/lib/analytics/uisRsv'
import { emptyUisStore } from '@/lib/parsers/uisarang/merge/store'
import { toStatsRows } from '@/lib/parsers/uisarang/merge/toStatsRows'
import { validateBoardTotals } from '@/lib/payload/board'
import type { UisCoverage, UisMergeRead, Ymd } from '@/types/uisMerge'
import { settleMergeBatch } from '@/lib/parsers/uisarang/merge/batch'

// 기준표대로 카드의 셈(specs/uis-helper TASK-14, REQ-18119): 의사랑 예약(지난 날 · 앞날) · 총투여량 · 90일초진과 할 수 있는 것 표.
// 차트번호 · 날짜는 모두 지어낸 것이다

const TODAY = '2026-12-18'
const LAST = '2026-12-17'
const DEC = { from: '2026-12-01', to: LAST }
const worked = (from: Ymd, to: Ymd) => eachDay({ from, to }).filter((day) => weekdayOf(day) !== 7)

function coverage(from: Ymd, over: Partial<UisCoverage> = {}): UisCoverage {
  const span = { from, to: LAST }
  return { kinds: { rxlog: [span], paid: [span], dayppl: [span], daysum: [span], paysum: [span] }, rxPeriods: worked(from, LAST).map((day) => ({ from: day, to: day })), codes: 3, worked: worked(from, LAST), range: span, ...over }
}
const capsOf = (held: UisCoverage, range = DEC) => uisCapsOf({ coverage: held, range, lastDay: LAST, periodName: '이번 달' }).caps

/** 날마다 예약 둘: 1번은 오고 2번은 안 옴 */
const day = (over: Partial<UisRsvDay> = {}): UisRsvDay => ({ total: 2, visited: 1, rows: [['1', true], ['2', false]], settled: true, ...over })
function rsv(from: Ymd, over: Partial<UisRsv> = {}): UisRsv {
  return {
    days: new Map(eachDay({ from, to: LAST }).map((one) => [one, day()])),
    ahead: { on: TODAY, to: addDays(TODAY, 60), rows: [[TODAY, '3'], ['2026-12-28', '4']] },
    since: '2026-12-01',
    ...over,
  }
}

describe('AC-18119.2 의사랑 예약 → 카드 셈이 읽는 예약', () => {
  it('AC-18119.2 지난 날은 온 예약 · 안 온 예약이고, 오늘과 앞날은 아직 모르는 예약이다', () => {
    const view = rsvViewOf(rsv('2026-12-15'), coverage('2026-12-15'))!
    expect(view.appts.filter((one) => one.day === '2026-12-16')).toEqual([
      { chart: '1', day: '2026-12-16', staff: null, kind: null, state: 'came', made: null },
      { chart: '2', day: '2026-12-16', staff: null, kind: null, state: 'noshow', made: null },
    ])
    expect(view.appts.filter((one) => compareYmd(one.day, LAST) > 0).map(({ day: on, state }) => [on, state])).toEqual([[TODAY, 'open'], ['2026-12-28', 'open']])
  })

  it('AC-18119.2 오늘 아침에 받은 오늘 예약은 두 덩이에 다 있어도 한 번만이고, 안 온 것으로 세지 않는다', () => {
    const held = rsv('2026-12-15')
    const days = new Map(held.days).set(TODAY, day({ rows: [['3', false]], total: 1, visited: 0, settled: false }))
    const view = rsvViewOf({ ...held, days }, coverage('2026-12-15'))!
    expect(view.appts.filter((one) => one.day === TODAY)).toEqual([{ chart: '3', day: TODAY, staff: null, kind: null, state: 'open', made: null }])
    expect(view.known).toEqual([{ from: '2026-12-15', to: LAST }])
  })

  it('AC-18119.2 예약이 한 건도 없는 의원은 의사랑 예약 자료가 없는 것이다(웹앱 예약 탭으로)', () => {
    const none = new Map(eachDay(DEC).map((one) => [one, day({ total: 0, visited: 0, rows: [] })]))
    expect(rsvViewOf(rsv(DEC.from, { days: none, ahead: { on: TODAY, to: TODAY, rows: [] } }), coverage(DEC.from))).toBeNull()
    expect(rsvViewOf(null, coverage(DEC.from))).toBeNull()
  })

  it('AC-18119.2 · AC-18119.5 달 합은 그 달을 다 아는 달만 센다. 줄을 몰라도 날 합계를 알면 센다', () => {
    const held = rsv('2026-10-15')
    const days = new Map(held.days).set('2026-11-10', day({ rows: null, total: 5, visited: 1 }))
    const all = countRsvMonths(rsvViewOf({ ...held, days }, coverage('2026-10-15'))!, TODAY)
    // 10월은 반만 알아 없고, 이번 달은 어제까지다
    expect(all).toEqual({ '2026-11': [30 * 2 + 3, 30 + 3], '2026-12': [17 * 2, 17] })
    days.delete('2026-12-03')
    expect(Object.keys(countRsvMonths(rsvViewOf({ ...held, days }, coverage('2026-10-15'))!, TODAY))).toEqual(['2026-11'])
  })

  it('AC-18119.2 쉰 날은 예약을 못 받았어도 모르는 날이 아니다', () => {
    const held = rsv(DEC.from)
    const days = new Map(held.days)
    days.delete('2026-12-06') // 일요일
    const view = rsvViewOf({ ...held, days }, coverage(DEC.from))!
    expect(view.known).toEqual([DEC])
    expect(capsOf(coverage(DEC.from, { rsv: view.known }))).toMatchObject({ rsvGap: 0 })
  })
})

describe('AC-18119.3 다음 예약을 셀 수 있는 신환', () => {
  /** [차트, 온 날, 신환] */
  const visits: Array<[string, Ymd, boolean]> = [
    ['4', '2026-12-10', true], // 앞날 예약이 있다
    ['5', '2026-12-10', true], // 없다
    ['1', '2026-12-17', true], // 그 뒤 예약이 없다(그날 예약뿐)
    ['4', '2026-11-20', true], // 처음 불러온 날보다 앞이라 세지 않는다
    ['4', '2026-12-11', false], // 신환이 아니다
  ]
  const lines = visits.map(([chart, on, isNew]) => ({ chart, day: on, isNew }))

  it('AC-18119.3 처음 불러온 날부터의 신환 가운데 그 뒤 예약이 있는 분', () => {
    const view = rsvViewOf(rsv('2026-11-01'), coverage('2026-11-01'))!
    expect(view.next?.from).toBe('2026-12-01')
    expect(countNext(view, lines, { from: '2026-11-18', to: LAST })).toEqual({ fresh: 3, booked: 1 })
    expect(countNext(view, lines, { from: '2026-11-01', to: '2026-11-30' })).toBeNull()
  })

  it('AC-18119.3 사이에 예약을 모르는 날이 있으면 그 날의 신환부터만 센다(그 앞 신환의 다음 예약이 그날일 수 있다)', () => {
    const held = rsv('2026-11-01')
    const days = new Map(held.days)
    days.delete('2026-12-14')
    expect(rsvViewOf({ ...held, days }, coverage('2026-11-01'))!.next?.from).toBe('2026-12-14')
  })

  it('AC-18119.3 앞날 예약이 없으면 셀 수 없다', () => {
    expect(rsvViewOf(rsv('2026-12-01', { ahead: null }), coverage('2026-12-01'))!.next).toBeNull()
  })
})

describe('AC-18119.2 · .4 · .5 할 수 있는 것 표', () => {
  it('AC-18119.1 손으로 넣은 엑셀뿐이면 표는 지금 그대로다(새 칸이 생기지 않는다)', () => {
    expect(capsOf(coverage(DEC.from))).toEqual({ time: false, dx: false, dose: false, stay: false, receivable: false, nextRsv: false, pay: true, rxAmount: true, payNote: expect.any(String), rxMonths: [] })
  })

  it('AC-18119.4 셀 날의 총투여량을 다 알면 dose가 참이고, 모자라면 며칠인지 안다', () => {
    expect(capsOf(coverage(DEC.from, { dose: [DEC] }))).toMatchObject({ dose: true })
    // 12월 1 ~ 3일(화 수 목) 빠짐
    expect(capsOf(coverage(DEC.from, { dose: [{ from: '2026-12-04', to: LAST }] }))).toMatchObject({ dose: false, doseGap: 3 })
  })

  it('AC-18119.2 · AC-18119.5 예약을 모르는 날 수', () => {
    expect(capsOf(coverage(DEC.from, { rsv: [DEC] }))).toMatchObject({ rsvGap: 0 })
    expect(capsOf(coverage(DEC.from, { rsv: [{ from: '2026-12-03', to: LAST }] }))).toMatchObject({ rsvGap: 2 })
  })

  it('AC-18119.3 보는 기간에 셀 수 있는 신환 날이 있어야 nextRsv가 참이고, 아니면 언제부터인지 안다', () => {
    const held = coverage('2026-11-01', { rsv: [DEC], next: '2026-12-10' })
    expect(capsOf(held)).toMatchObject({ nextRsv: true, nextFrom: '2026-12-10' })
    expect(capsOf(held, { from: '2026-11-01', to: '2026-11-30' })).toMatchObject({ nextRsv: false, nextFrom: '2026-12-10' })
  })

  it('AC-18119.5 90일초진은 보는 기간 앞 90일까지 다 있어야 센다', () => {
    const lack = eachDay({ from: addDays(DEC.from, -90), to: '2026-10-31' }).length
    expect(capsOf(coverage('2026-11-01', { dose: [{ from: '2026-11-01', to: LAST }] }))).toMatchObject({ f90Gap: lack })
    expect(capsOf(coverage('2026-08-01', { dose: [{ from: '2026-08-01', to: LAST }] }))).toMatchObject({ f90Gap: 0 })
  })
})

describe('AC-18119.4 · .5 불러온 처방 줄 → 통계 줄', () => {
  const line = (chart: string, on: Ymd, code: string, dose?: number) => ({ chart, day: on, code, name: null, doctor: null, first: null, room: null, patient: null, ...(dose === undefined ? {} : { dose }) })
  const person = (chart: string, on: Ymd, isNew: boolean) => ({ chart, day: on, birth: null, sex: null, area: null, insurance: null, room: '원장 A', isNew })
  type Parts = Extract<UisMergeRead, { kind: 'hapbon' }>['parts']
  function storeOf(rxlog: Parts['rxlog'], people: ReturnType<typeof person>[], from: Ymd, to: Ymd) {
    const span = { from, to }
    const days = [...new Set(people.map((one) => one.day))]
    const parts: Parts = {
      covered: { rxlog: [span], paid: [span], daysum: [span], paysum: [span] },
      rxlog, paid: [], paysum: [], rxqty: [], codes: [],
      daysum: days.map((on) => ({ day: on, patients: people.filter((one) => one.day === on).length, newPatients: people.filter((one) => one.day === on && one.isNew).length })),
      dayppl: days.map((on) => ({ span: { from: on, to: on }, rows: people.filter((one) => one.day === on) })),
    }
    return emptyUisStore().add(settleMergeBatch([{ status: 'read', read: { kind: 'hapbon', made: '2026-12-18 09:30', covered: span, parts } }]).drop)
  }
  const rowsOf = (store: ReturnType<typeof storeOf>) => {
    const got = toStatsRows(store.snapshot())
    if (got === null || !got.ok) throw new Error('줄 없음')
    return got.data
  }

  it('AC-18119.4 같은 환자 · 날 · 처방의 총투여량을 더하고, 음수로 0 밑이 되지 않는다', () => {
    const store = storeOf([line('1', LAST, 'A1', 0.1), line('1', LAST, 'A1', 0.2), line('2', LAST, 'A1', 3), line('2', LAST, 'B1', -1)], [person('1', LAST, true), person('2', LAST, false)], LAST, LAST)
    expect(rowsOf(store).doses).toEqual([['1', '20261217', 'A1', 0.3], ['2', '20261217', 'A1', 3], ['2', '20261217', 'B1', 0]])
    expect(store.coverage().dose).toEqual([{ from: LAST, to: LAST }])
  })

  it('AC-18119.4 총투여량이 빠진 줄이 있는 날은 아는 날이 아니다', () => {
    const store = storeOf([line('1', '2026-12-16', 'A1', 1), line('1', LAST, 'A1', 1), line('2', LAST, 'A1')], [person('1', '2026-12-16', true), person('1', LAST, false), person('2', LAST, false)], '2026-12-16', LAST)
    expect(store.coverage().dose).toEqual([{ from: '2026-12-16', to: '2026-12-16' }])
  })

  it('AC-18119.4 손으로 넣은 처방 기록(총투여량 칸 없음)은 지금 그대로다', () => {
    const store = storeOf([line('1', LAST, 'A1')], [person('1', LAST, true)], LAST, LAST)
    expect(rowsOf(store).doses).toEqual([])
    expect(Object.keys(store.coverage())).not.toContain('dose')
    expect(rowsOf(store).patientDays.map((one) => one[4])).toEqual([0])
  })

  it('AC-18119.5 초진 칸이 없는 줄은 90일 넘게 안 온 분을 90일초진으로 센다(신환은 아님)', () => {
    const came = '2026-12-10'
    const people = [
      person('1', '2026-09-01', true), person('1', came, false), // 100일 만
      person('2', '2026-09-11', true), person('2', came, false), // 90일째 — 아직 아니다
      person('3', came, false), // 앞 90일 안에 온 적 없음
      person('4', came, true), // 신환
    ]
    const store = storeOf(people.map((one) => line(one.chart, one.day, 'A1', 1)), people, '2026-09-01', came)
    const flags = rowsOf(store).patientDays.filter(([, on]) => on === '20261210').map(([chart, , , , first90]) => [chart, first90])
    expect(flags).toEqual([['1', 1], ['2', 0], ['3', 1], ['4', 0]])
  })

  it('AC-18119.5 앞 90일을 모르는 날의 처음 보는 분은 90일초진으로 짐작하지 않는다', () => {
    const store = storeOf([line('3', '2026-12-10', 'A1', 1)], [person('3', '2026-12-10', false)], '2026-11-01', '2026-12-10')
    expect(rowsOf(store).patientDays.map((one) => one[4])).toEqual([0])
  })
})

describe('AC-18113.4 저장본의 예약 합계 칸', () => {
  const none = { v: 1, summary: null, revenue: null, patients: null, retention: null, rx: null, people: null }
  const ops = { arrivals: null, prevArrivals: null, appts: null, prevAppts: null, stays: null, prevStays: null }
  const totals = (uisRsv: unknown) => ({ ...none, ops: { ...ops, uisRsv } })

  it('AC-18113.4 달 합과 다음 예약 수는 받고, 칸이 없는 옛 저장본도 그대로 읽는다', () => {
    expect(validateBoardTotals({ ...none, ops })).not.toBeNull()
    expect(validateBoardTotals(totals({ months: { '2026-11': [30, 4] }, next: { fresh: 10, booked: 4 } }))).not.toBeNull()
    expect(validateBoardTotals(totals({ months: {}, next: null }))).not.toBeNull()
  })

  it.each([
    ['날 열쇠', { months: { '2026-11-03': [3, 1] }, next: null }],
    ['안 옴이 예약보다 많음', { months: { '2026-11': [3, 4] }, next: null }],
    ['모르는 칸', { months: {}, next: null, rows: [['1', LAST]] }],
    ['예약 잡은 분이 신환보다 많음', { months: {}, next: { fresh: 1, booked: 2 } }],
  ])('AC-18113.4 %s이면 버린다', (_name, bad) => {
    expect(validateBoardTotals(totals(bad))).toBeNull()
  })
})

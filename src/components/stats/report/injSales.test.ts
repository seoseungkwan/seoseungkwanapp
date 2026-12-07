import { describe, expect, it } from 'vitest'
import { eachDay, weekdayOf } from '@/lib/analytics/dates'
import { perVisit, sumPeriod } from '@/lib/revenue/summary'
import type { InjCell, InjWeekMonth, InjWeekPage } from '@/types/injWeek'
import type { RevenueDayRow } from '@/types/revenue'
import { injSalesOf, injSalesSpan } from './injSales'

// 주차별 치료 현황 1장 맨 위 돈 세 칸 = 매출 탭(spec stats-board REQ-10056 AC-10056.1, design.md §36). 숫자는 모두 시험 안에서

// 보통 날: 금액 아홉 칸이 맞는 날(나눔 있음)
function day(date: string, over: Partial<RevenueDayRow> = {}): RevenueDayRow {
  return {
    date,
    visits: 10,
    newPatients: 2,
    returnVisits: 8,
    total: 1_000_000,
    insurer: 500_000,
    noncovered: 250_000,
    copay: 200_000,
    otherTotal: 50_000,
    cash: 100_000,
    card: 800_000,
    transfer: 100_000,
    receivableIn: 0,
    unconfirmed: false,
    splitUnconfirmed: false,
    ...over,
  }
}
// 쉬는 날: 접수 0 · 금액 아홉 칸 0(진료한 날이 아님)
const rest = (date: string) =>
  day(date, { visits: 0, newPatients: 0, returnVisits: 0, total: 0, insurer: 0, noncovered: 0, copay: 0, otherTotal: 0, cash: 0, card: 0, transfer: 0 })
// 확인 필요 날: 아홉 칸 null, roughTotal이 있으면 그날 비트 총진료비
const unchecked = (date: string, roughTotal: number | null) =>
  day(date, { total: null, insurer: null, noncovered: null, copay: null, otherTotal: null, cash: null, card: null, transfer: null, receivableIn: null, unconfirmed: true, roughTotal })

const NOV = { from: '2026-11-01', to: '2026-11-30' }
// 11월: 일요일 쉼, 그 밖은 날짜마다 다른 금액 · 건수(나눗셈 버림이 드러나게)
const novRows = () =>
  eachDay(NOV).map((date, i) => (weekdayOf(date) === 7 ? rest(date) : day(date, { total: 1_000_003 + i * 7_919, visits: 9 + (i % 4) })))

describe('injSalesOf (AC-10056.1)', () => {
  it('AC-10056.1: 한 달 모든 날 줄이 있으면 매출 탭과 같은 셈 — total = sumPeriod 합, daily = 합 ÷ 진료한 날(버림), perVisit = perVisit(합)', () => {
    const rows = novRows()
    const sum = sumPeriod(rows, NOV)!
    expect(sum.workDays).toBe(25) // 일요일 다섯 날은 진료한 날이 아니다
    expect(injSalesOf(rows, NOV)).toEqual({ total: sum.total, daily: Math.floor(sum.total / sum.workDays), perVisit: perVisit(sum) })
    expect(injSalesOf(rows, NOV)!.daily).toBe(Math.floor(sum.total / 25))
  })

  it('AC-10056.1: 줄 차례 · span 밖 줄은 상관없다', () => {
    const rows = novRows()
    const outside = [day('2026-10-31', { total: 9_999_999 }), day('2026-12-01', { total: 9_999_999 })]
    expect(injSalesOf([...outside, ...rows].reverse(), NOV)).toEqual(injSalesOf(rows, NOV))
  })

  it('AC-10056.1: total이 없고 roughTotal만 있는 날은 그 금액으로 센다(매출 탭 dayRevenue)', () => {
    const rows = novRows().map((row) => (row.date === '2026-11-10' ? unchecked(row.date, 777_777) : row))
    expect(injSalesOf(rows, NOV)!.total).toBe(sumPeriod(rows, NOV)!.total)
    expect(injSalesOf(rows, NOV)!.total).toBe(sumPeriod(novRows(), NOV)!.total - novRows()[9]!.total! + 777_777)
  })

  it('AC-10056.1: span 안에 줄이 없는 날이 하루라도 있거나 금액 모르는 날(roughTotal 없음)이면 null', () => {
    expect(injSalesOf(novRows().filter((row) => row.date !== '2026-11-15'), NOV)).toBeNull()
    expect(injSalesOf(novRows().map((row) => (row.date === '2026-11-15' ? unchecked(row.date, null) : row)), NOV)).toBeNull()
    expect(injSalesOf([], NOV)).toBeNull()
  })

  it('AC-10056.1: 진료한 날이 0(모두 쉬는 날)이면 null', () => {
    expect(injSalesOf(eachDay(NOV).map(rest), NOV)).toBeNull()
  })

  it('AC-10056.1: 건수를 모르는 날은 한 번 평균 진료비에서 금액 · 건수를 함께 빼고, 모든 날 건수를 모르면 perVisit null', () => {
    const rows = novRows().map((row) => (row.date === '2026-11-02' ? { ...row, visits: null } : row))
    const sum = sumPeriod(rows, NOV)!
    expect(injSalesOf(rows, NOV)).toEqual({ total: sum.total, daily: Math.floor(sum.total / sum.workDays), perVisit: perVisit(sum) })
    expect(injSalesOf(rows, NOV)!.total).toBe(sumPeriod(novRows(), NOV)!.total)
    expect(injSalesOf(novRows().map((row) => ({ ...row, visits: null })), NOV)!.perVisit).toBeNull()
  })
})

const CELL: InjCell = { days: 1, fresh: 1, freshInj: 0, again: 1, againInj: 0, amount: 1 }
const month = (m: string, from: string, to: string, last: string): InjWeekMonth => ({ month: m, from, to, last, weeks: [], doctors: [], total: CELL })
const page = (now: InjWeekMonth, previous: InjWeekMonth | null): InjWeekPage => ({ month: now, previous, fates: [], fees: null })
const SEP = month('2026-09', '2026-09-01', '2026-09-30', '2026-09-30')
const OCT = month('2026-10', '2026-10-01', '2026-10-31', '2026-10-31')
const NOVM = month('2026-11', '2026-11-01', '2026-11-30', '2026-11-30')
const DEC = month('2026-12', '2026-12-01', '2026-12-06', '2026-12-31')

describe('injSalesSpan (AC-10056.1)', () => {
  it('AC-10056.1: 장 하나 — 앞 달 첫 날 ~ 그 달 끝 날, 앞 달이 없으면 그 달 첫 날부터', () => {
    expect(injSalesSpan([page(NOVM, OCT)])).toEqual({ from: '2026-10-01', to: '2026-11-30' })
    expect(injSalesSpan([page(SEP, null)])).toEqual({ from: '2026-09-01', to: '2026-09-30' })
  })

  it('AC-10056.1: 여러 장 — 가장 이른 앞 달 첫 날 ~ 가장 늦은 끝 날(덜 불러온 달은 불러온 끝 날), 장 차례와 상관없음', () => {
    expect(injSalesSpan([page(DEC, NOVM), page(OCT, SEP), page(NOVM, OCT)])).toEqual({ from: '2026-09-01', to: '2026-12-06' })
    expect(injSalesSpan([page(NOVM, null), page(OCT, null)])).toEqual({ from: '2026-10-01', to: '2026-11-30' })
  })

  it('AC-10056.1: 장이 없으면 null', () => {
    expect(injSalesSpan([])).toBeNull()
  })
})

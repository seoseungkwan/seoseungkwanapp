import { describe, expect, it } from 'vitest'
import type { ChartVisit, DayExpect } from '@/types/patients'
import { expectMonth, expectPeople, laterSeen } from './expect'
import { prepareSchedule } from './followup'
import { CHART_WORDS_DEFAULT } from './injections'

// 늦게 오신 분 나눠 세기(specs/fu-late REQ-15801). 자료는 모두 지어낸 값이다

const TODAY = '2026-12-14' // 월요일
type Visit = [date: string, ...lines: string[]]

const visitsOf = (patients: Record<string, Visit[]>): ChartVisit[] => {
  const rows = Object.entries(patients).flatMap(([chart, visits]) =>
    visits.flatMap(([date, ...lines], i) => lines.map((line) => [`${chart}-${i + 1}`, chart, `가상환자${chart}`, line, date])),
  )
  return prepareSchedule([['내원번호', '차트번호', '환자명', '증상', '기록날짜'], ...rows]).visits
}
const pick = (days: DayExpect[], day: string) => {
  const found = days.find((one) => one.day === day)!
  return { visit: found.visit, inject: found.inject, came: found.came, missed: found.missed, late: found.late }
}
const novemberOf = (visits: ChartVisit[], seen?: string) =>
  expectMonth({ visits, dues: [], month: '2026-11', today: TODAY, words: CHART_WORDS_DEFAULT, ...(seen ? { seen } : {}) }).days

// 11월 9일(월)이 오실 날인 분들. 늦게 오신 한 분은 다음 달에 오셨다
const NINTH: Record<string, Visit[]> = {
  '900001': [['2026-11-02', '1주뒤 주사'], ['2026-11-09', '주사 시행']], // 그날 오심
  '900002': [['2026-11-02', '1주뒤 f/u'], ['2026-12-03', '호전됨']], // 늦게 오심(다음 달)
  '900003': [['2026-11-02', '1주뒤 f/u'], ['2026-11-12', '호전됨']], // 늦게 오심(같은 달)
  '900004': [['2026-11-02', '1주뒤 f/u']], // 안 오심
  '900005': [['2026-11-02', '1주뒤 충격파']], // 치료만
}

describe('AC-15801 늦게 오신 분', () => {
  it('AC-15801.1 그날 안 오신 분 가운데 그 뒤에 오신 분은 늦게 오신 분이다. 오신 분 + 늦게 + 안 오신 분 = 오실 분', () => {
    const ninth = pick(novemberOf(visitsOf(NINTH), laterSeen('2026-11', TODAY)), '2026-11-09')
    expect(ninth).toEqual({ visit: 3, inject: 1, came: 1, missed: 3, late: 2 })
    expect(ninth.came + ninth.late! + (ninth.missed - ninth.late!)).toBe(ninth.visit + ninth.inject)
  })

  it('AC-15801.1 seen을 주면 앞날 · 치료만 있는 날까지 모든 날에 late가 있다', () => {
    const days = expectMonth({
      visits: visitsOf({ ...NINTH, '900006': [['2026-12-10', '1주뒤 f/u']], '900007': [['2026-12-10', '2주뒤 충격파']] }),
      dues: [],
      month: '2026-12',
      today: TODAY,
      words: CHART_WORDS_DEFAULT,
      seen: laterSeen('2026-12', TODAY),
    }).days
    // 진료만 본 날(3일 · 10일)도 다음 날짜 요일(spec fu-weekday)로 남고 late가 있다
    expect(days.map(({ day, late }) => [day, late])).toEqual([
      ['2026-12-03', 0],
      ['2026-12-10', 0],
      ['2026-12-17', 0],
      ['2026-12-24', 0],
    ])
  })

  it('AC-15801.2 날마다의 늦게 · 안 오신 분 수가 이름 명단의 늦게 오심 · 안 오심 줄 수와 같다', () => {
    const visits = visitsOf(NINTH)
    const days = novemberOf(visits, laterSeen('2026-11', TODAY))
    const rows = expectPeople({ visits, from: '2026-11-01', to: '2026-11-30', today: TODAY, words: CHART_WORDS_DEFAULT })
    const late = days.reduce((sum, one) => sum + one.late!, 0)
    const still = days.reduce((sum, one) => sum + one.missed - one.late!, 0)
    expect([late, still]).toEqual([rows.filter(({ state }) => state === 'late').length, rows.filter(({ state }) => state === 'missed').length])
    expect([late, still]).toEqual([2, 1])
  })

  it('AC-15801.3 다음 온 날을 어디까지 볼지(seen)를 주지 않으면 늦게 오신 분은 모름이다. 그날 수는 같다', () => {
    const days = novemberOf(visitsOf(NINTH))
    expect(pick(days, '2026-11-09')).toEqual({ visit: 3, inject: 1, came: 1, missed: 3, late: undefined })
    expect(days.every((one) => !('late' in one))).toBe(true)
  })

  it('AC-15801.3 늦게 왔는지 보는 끝 날은 그 달 뒤 석 달의 말일과 오늘 가운데 이른 날이다', () => {
    expect(laterSeen('2026-11', TODAY)).toBe(TODAY)
    expect(laterSeen('2026-08', TODAY)).toBe('2026-11-30')
    expect(laterSeen('2027-01', TODAY)).toBe(TODAY)
  })

  it('AC-15801.4 원장님마다의 수에도 늦게 오신 분이 있고, 더하면 위의 수와 같다', () => {
    const visits = visitsOf(NINTH).map((one) => ({ ...one, doctor: one.chart === '900002' ? 'D2' : 'D1' }))
    const day = novemberOf(visits, laterSeen('2026-11', TODAY)).find((one) => one.day === '2026-11-09')!
    // 다음 날짜 나눔(next)은 expectNext.test.ts가 본다
    expect(Object.fromEntries(Object.entries(day.by!).map(([code, { next: _next, ...rest }]) => [code, rest]))).toEqual({
      D1: { visit: 2, inject: 1, therapy: 1, came: 1, missed: 2, late: 1 },
      D2: { visit: 1, inject: 0, therapy: 0, came: 0, missed: 1, late: 1 },
    })
  })
})

import { describe, expect, it } from 'vitest'
import type { ChartVisit, DayExpect } from '@/types/patients'
import { expectMonth, expectPeople } from './expect'
import { prepareSchedule } from './followup'
import { CHART_WORDS_DEFAULT } from './injections'

// 예정 인원을 원장님마다 나눠 세기(specs/fu-doctor AC-15702.3). 자료는 모두 지어낸 값이다

const TODAY = '2026-12-14' // 월요일
type Row = [chart: string, date: string, line: string, doctor?: string]
const visitsOf = (rows: Row[]): ChartVisit[] =>
  prepareSchedule([['내원번호', '차트번호', '환자명', '증상', '기록날짜'], ...rows.map(([chart, date, line], i) => [`V${i + 1}`, chart, `가상환자${chart}`, line, date])]).visits.map((visit) => {
    const doctor = rows.find(([chart, date]) => chart === visit.chart && date === visit.date)![3]
    return doctor === undefined ? visit : { ...visit, doctor }
  })
const ROWS: Row[] = [
  ['900001', '2026-11-26', '1주뒤 주사', 'D1'],
  ['900001', '2026-12-03', '주사 시행', 'D2'], // 예정을 적은 D1의 오신 분이다
  ['900002', '2026-11-26', '1주뒤 f/u', 'D1'],
  ['900003', '2026-11-26', '1주뒤 f/u', 'D2'],
  ['900004', '2026-11-26', '1주뒤 충격파', 'D2'],
  ['900005', '2026-11-26', '1주뒤 주사', ''], // 원장님을 모름
  ['900006', '2026-12-10', '1주뒤 주사', 'D2'],
]
const daysOf = (rows: Row[], dues: { chart: string; due: string }[] = []) => expectMonth({ visits: visitsOf(rows), dues, month: '2026-12', today: TODAY, words: CHART_WORDS_DEFAULT }).days
const PARTS = ['visit', 'inject', 'therapy', 'came', 'missed'] as const
const plain = ({ by: _by, ...day }: DayExpect) => day

describe('AC-15702.3 예정 인원을 원장님마다 나눠 세기', () => {
  it('AC-15702.3 예정을 적은 내원의 원장님으로 나누고, 원장님마다의 수와 모름의 수를 더하면 전체와 같다', () => {
    const days = daysOf(ROWS, [{ chart: '900009', due: '2026-12-21' }])
    expect(days.find(({ day }) => day === '2026-12-03')?.by).toEqual({
      D1: { visit: 1, inject: 1, therapy: 0, came: 1, missed: 1 },
      D2: { visit: 1, inject: 0, therapy: 1, came: 0, missed: 1 },
      '': { visit: 0, inject: 1, therapy: 0, came: 0, missed: 1 },
    })
    expect(days.find(({ day }) => day === '2026-12-17')?.by).toEqual({ D2: { visit: 0, inject: 1, therapy: 0, came: 0, missed: 0 } })
    for (const day of days) for (const part of PARTS) expect([day.day, part, Object.values(day.by!).reduce((sum, one) => sum + one[part], 0)]).toEqual([day.day, part, day[part]])
    expect(days.find(({ day }) => day === '2026-12-21')).toMatchObject({ due: 1, by: {} })
  })

  it('AC-15702.2 AC-15702.3 원장님을 주지 않은 기록이면 나눈 수가 없고 전체 수는 똑같다', () => {
    const none = daysOf(ROWS.map(([chart, date, line]): Row => [chart, date, line]))
    expect(none.every((day) => !('by' in day))).toBe(true)
    expect(daysOf(ROWS).map(plain)).toEqual(none)
  })

  it('AC-15702.3 이름 명단의 줄에도 그 예정을 적은 원장님이 있다', () => {
    const rows = expectPeople({ visits: visitsOf(ROWS), from: '2026-12-03', to: '2026-12-03', today: TODAY, words: CHART_WORDS_DEFAULT })
    expect(rows.map(({ chart, doctor }) => [chart, doctor]).sort()).toEqual([['900001', 'D1'], ['900002', 'D1'], ['900003', 'D2'], ['900005', '']])
  })
})

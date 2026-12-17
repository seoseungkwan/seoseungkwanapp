import { describe, expect, it } from 'vitest'
import { addDays, eachDay, monthOf, monthRange } from '@/lib/analytics/dates'
import type { ChartVisit, DayExpect } from '@/types/patients'
import { expectMonth, expectPeople, peopleMonths, type PlannedPerson } from './expect'
import { prepareSchedule } from './followup'
import { CHART_WORDS_DEFAULT, INJECTION_DEFAULTS, wordsOf } from './injections'

// 오신 분 · 안 오신 분 세기와 이름 명단(specs/fu-missed REQ-15501 · 15502). 자료는 모두 지어낸 값이다

const TODAY = '2026-12-14' // 월요일
type Visit = [date: string, ...lines: string[]]

const visitsOf = (patients: Record<string, Visit[]>): ChartVisit[] => {
  const rows = Object.entries(patients).flatMap(([chart, visits]) =>
    visits.flatMap(([date, ...lines], i) => lines.map((line) => [`${chart}-${i + 1}`, chart, `가상환자${chart}`, line, date])),
  )
  return rows.length ? prepareSchedule([['내원번호', '차트번호', '환자명', '증상', '기록날짜'], ...rows]).visits : []
}
const daysOf = (patients: Record<string, Visit[]>, month = '2026-12'): DayExpect[] =>
  expectMonth({ visits: visitsOf(patients), dues: [], month, today: TODAY, words: CHART_WORDS_DEFAULT }).days
const dayOf = (days: DayExpect[], day: string) => {
  const found = days.find((one) => one.day === day)
  return found && { visit: found.visit, inject: found.inject, therapy: found.therapy, came: found.came, missed: found.missed }
}
const peopleOf = (patients: Record<string, Visit[]>, from: string, to = from) => expectPeople({ visits: visitsOf(patients), from, to, today: TODAY, words: CHART_WORDS_DEFAULT })
const brief = (rows: PlannedPerson[]) => rows.map(({ chart, day, kind, state, cameOn }) => [chart, day, kind, state, cameOn])

// 12월 3일(목)이 오실 날인 분들
const THIRD: Record<string, Visit[]> = {
  '900001': [['2026-11-26', '1주뒤 주사'], ['2026-12-03', '주사 시행']], // 오심
  '900002': [['2026-11-26', '1주뒤 f/u'], ['2026-12-10', '호전됨']], // 늦게 오심
  '900003': [['2026-11-26', '1주뒤 f/u']], // 안 오심
  '900004': [['2026-11-26', '1주뒤 충격파']], // 치료만
  '900005': [['2026-11-26', '1주뒤 주사'], ['2026-12-01', '2주뒤 주사']], // 먼저 다녀가 15일로 바뀜
}

describe('AC-15501 오신 분 · 안 오신 분 수', () => {
  it('AC-15501.1 AC-15501.3 AC-15501.4 지난 날: 그날 오신 분과 안 오신 분. 치료만 오실 분과 먼저 다녀가 바뀐 예정은 들지 않는다', () => {
    expect(dayOf(daysOf(THIRD), '2026-12-03')).toEqual({ visit: 2, inject: 1, therapy: 1, came: 1, missed: 2 })
  })

  it('AC-15501.2 오늘은 이미 오신 분만 세고 안 오신 분은 0이다. 오늘 뒤의 날은 둘 다 0이다', () => {
    const days = daysOf({
      '900001': [['2026-12-07', '1주뒤 주사'], [TODAY, '주사 시행']],
      '900002': [['2026-12-07', '1주뒤 주사']],
      '900003': [['2026-12-08', '1주뒤 주사']],
    })
    expect(dayOf(days, TODAY)).toEqual({ visit: 0, inject: 2, therapy: 0, came: 1, missed: 0 })
    expect(dayOf(days, '2026-12-15')).toEqual({ visit: 0, inject: 1, therapy: 0, came: 0, missed: 0 })
  })
})

describe('AC-15502 이름 명단', () => {
  it('AC-15502.2 왔는지 · 온 날 · 앞 진료 · 근거 글이 있고 날 → 안 오신 분 차례다', () => {
    const rows = peopleOf(THIRD, '2026-12-03')
    expect(brief(rows)).toEqual([
      ['900003', '2026-12-03', 'visit', 'missed', null],
      ['900002', '2026-12-03', 'visit', 'late', '2026-12-10'],
      ['900001', '2026-12-03', 'inject', 'came', '2026-12-03'],
    ])
    expect(rows[0]).toEqual({ chart: '900003', name: '가상환자900003', visitNo: '900003-1', day: '2026-12-03', kind: 'visit', state: 'missed', cameOn: null, lastVisit: '2026-11-26', evidence: '1주뒤 f/u' })
  })

  it('AC-15502.2 오늘 아직 안 오신 분과 앞으로 오실 분을 안 오신 분이라 하지 않는다', () => {
    const rows = peopleOf({ '900001': [['2026-12-07', '1주뒤 주사']], '900002': [['2026-12-08', '1주뒤 f/u']] }, TODAY, '2026-12-20')
    expect(brief(rows)).toEqual([
      ['900001', TODAY, 'inject', 'today', null],
      ['900002', '2026-12-15', 'visit', 'ahead', null],
    ])
  })

  it('AC-15502.2 앞 진료는 예정을 적은 날이 아니라 그 앞에 마지막으로 오신 날이다', () => {
    const [row] = peopleOf({ '900001': [['2026-11-19', '2주뒤 주사'], ['2026-11-27', 'PT']] }, '2026-12-03')
    expect(row).toMatchObject({ state: 'missed', lastVisit: '2026-11-27', visitNo: '900001-1', evidence: '2주뒤 주사' })
  })

  it('AC-15502.3 지난달 말 예정이고 이번 달에 오신 분은 늦게 오심이다', () => {
    const patients: Record<string, Visit[]> = { '900001': [['2026-11-20', '1주뒤 f/u'], ['2026-12-02', '호전됨']] }
    expect(brief(peopleOf(patients, '2026-11-27'))).toEqual([['900001', '2026-11-27', 'visit', 'late', '2026-12-02']])
    expect(dayOf(daysOf(patients, '2026-11'), '2026-11-27')).toMatchObject({ visit: 1, came: 0, missed: 1 })
  })

  it('AC-15502.3 볼 달은 그 달 뒤 석 달까지이고 오늘이 든 달을 넘지 않는다. 앞날만이면 그 달뿐이다', () => {
    expect(peopleMonths('2026-12-03', '2026-12-03', TODAY)).toEqual(['2026-12'])
    expect(peopleMonths('2026-10-30', '2026-11-03', TODAY)).toEqual(['2026-10', '2026-11', '2026-12'])
    expect(peopleMonths('2025-12-01', '2025-12-31', TODAY)).toEqual(['2025-12', '2026-01', '2026-02', '2026-03'])
    expect(peopleMonths('2026-12-28', '2027-01-03', TODAY)).toEqual(['2026-12', '2027-01'])
    expect(peopleMonths('2027-02-01', '2027-02-28', TODAY)).toEqual(['2027-02'])
  })

  // 씨앗이 같으면 늘 같은 차례
  const random = (seed: number) => {
    let state = seed
    return (n: number) => {
      state = (Math.imul(state, 1103515245) + 12345) & 0x7fffffff
      return (state >> 8) % n
    }
  }
  const LINES = ['1주뒤 2차주사', '2주뒤 재내원', '3주 뒤 f/u', '이틀뒤 드레싱', '한달뒤 xr f/u', '내일 주사', '1주뒤 충격파', '2주뒤 PT', '6주뒤 주사', '추후 재내원', '아프면 1주뒤 재내원', '아라간 1차', '2주뒤 비타민D', 'PT', 'TPI', '호전됨', '아라간 3차']

  it.each([1, 2, 3])('AC-15502.1 AC-15501.1 지어낸 환자 1,200명: 날마다 줄 수가 예정 인원의 수와 같고 상태마다의 수도 같다(씨앗 %d)', { timeout: 60_000 }, (seed) => {
    const next = random(seed)
    const patients = Object.fromEntries(
      Array.from({ length: 1200 }, (_, i) => {
        const dates = new Set(Array.from({ length: 1 + next(7) }, () => addDays(TODAY, -next(150))))
        return [String(900000 + i), [...dates].sort().map((date): Visit => [date, ...Array.from({ length: 1 + next(3) }, () => LINES[next(LINES.length)])])]
      }),
    )
    const visits = visitsOf(patients)
    const words = wordsOf(INJECTION_DEFAULTS)
    let seen = { came: 0, missed: 0, late: 0 }
    for (const month of ['2026-10', '2026-11', '2026-12', '2027-01']) {
      const days = new Map(expectMonth({ visits, dues: [], month, today: TODAY, words }).days.map((one) => [one.day, one]))
      const { from, to } = monthRange(month)
      const rows = expectPeople({ visits, from, to, today: TODAY, words })
      expect(new Set(rows.map((row) => `${row.chart}|${row.day}`)).size).toBe(rows.length)
      for (const day of eachDay({ from, to })) {
        const mine = rows.filter((row) => row.day === day)
        const count = days.get(day)
        const of = (...states: string[]) => mine.filter((row) => states.includes(row.state)).length
        expect([mine.filter((row) => row.kind === 'visit').length, mine.filter((row) => row.kind === 'inject').length, of('came'), of('missed', 'late')], day).toEqual([count?.visit ?? 0, count?.inject ?? 0, count?.came ?? 0, count?.missed ?? 0])
        if (count && day < TODAY) expect(count.came + count.missed, day).toBe(count.visit + count.inject)
        seen = { came: seen.came + of('came'), missed: seen.missed + of('missed'), late: seen.late + of('late') }
        for (const row of mine) if (row.state === 'late') expect(row.cameOn! > day && monthOf(row.cameOn!) >= month).toBe(true)
      }
    }
    expect(Math.min(seen.came, seen.missed, seen.late)).toBeGreaterThan(20)
  })
})

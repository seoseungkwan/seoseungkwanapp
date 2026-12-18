import { describe, expect, it } from 'vitest'
import type { ChartVisit, DayExpect } from '@/types/patients'
import { expectMonth, laterSeen } from './expect'
import { prepareSchedule } from './followup'
import { CHART_WORDS_DEFAULT } from './injections'

// 그날 진료 본 분의 다음 날짜를 요일 · 며칠 뒤로 세기(specs/fu-weekday REQ-15901). 자료는 모두 지어낸 값이다

const TODAY = '2026-12-14' // 월요일
type Visit = [date: string, ...lines: string[]]

const visitsOf = (patients: Record<string, Visit[]>, doctors: Record<string, string> = {}): ChartVisit[] => {
  const rows = Object.entries(patients).flatMap(([chart, visits]) =>
    visits.flatMap(([date, ...lines], i) => lines.map((line) => [`${chart}-${i + 1}`, chart, `가상환자${chart}`, line, date])),
  )
  return prepareSchedule([['내원번호', '차트번호', '환자명', '증상', '기록날짜'], ...rows]).visits.map((visit) =>
    doctors[visit.chart] === undefined ? visit : { ...visit, doctor: doctors[visit.chart] },
  )
}
const novemberOf = (visits: ChartVisit[], seen?: string) =>
  expectMonth({ visits, dues: [], month: '2026-11', today: TODAY, words: CHART_WORDS_DEFAULT, ...(seen ? { seen } : {}) }).days
const on = (days: DayExpect[], day: string) => days.find((one) => one.day === day)

// 11월 7일(토) · 9일(월)에 진료 본 분들
const PEOPLE: Record<string, Visit[]> = {
  '900001': [['2026-11-07', '1주뒤 f/u'], ['2026-11-14', '호전됨']], // 토 → 토(7일)
  '900002': [['2026-11-07', '2주뒤 주사']], // 토 → 토(14일)
  '900003': [['2026-11-07', '호전됨']], // 날짜 없음
  '900004': [['2026-11-07', '3일뒤 f/u', '1주뒤 주사']], // 둘 가운데 이른 화(3일)
  '900005': [['2026-11-07', '2일뒤 충격파']], // 치료만이라 받은 분이 아니다
  '900006': [['2026-11-09', '4주뒤 f/u']], // 월 → 월(28일)
  '900007': [['2026-11-09', '5주뒤 f/u']], // 월 → 월(35일)
  '900008': [['2026-11-07', '']], // 차트 글이 없어 세지 않는다
}

describe('AC-15901 다음 날짜 요일 · 며칠 뒤', () => {
  it('AC-15901.1 그날 진료 본 분 · 받은 분 · 다음 날짜 요일 · 며칠 뒤가 날마다 나오고, 한 분은 가장 이른 날 하나다', () => {
    const days = novemberOf(visitsOf(PEOPLE), laterSeen('2026-11', TODAY))
    // 7일에 오실 분은 없지만 진료 본 분이 있어 남는다
    expect(on(days, '2026-11-07')).toMatchObject({ visit: 0, inject: 0, therapy: 0 })
    expect(on(days, '2026-11-07')!.next).toEqual({ seen: 5, got: 3, to: [0, 1, 0, 0, 0, 2, 0], gap: [1, 1, 0, 1, 0, 0] })
    expect(on(days, '2026-11-09')!.next).toEqual({ seen: 2, got: 2, to: [2, 0, 0, 0, 0, 0, 0], gap: [0, 0, 0, 0, 1, 1] })
    expect(on(days, '2026-11-14')!.next).toEqual({ seen: 1, got: 0, to: [0, 0, 0, 0, 0, 0, 0], gap: [0, 0, 0, 0, 0, 0] })
    // 진료 본 분이 없는 날에는 없다
    expect(on(days, '2026-11-21')!.next).toBeUndefined()
  })

  it('AC-15901.2 원장님을 알면 그 진료의 원장님마다도 나오고, 더하면 전체와 같다', () => {
    const days = novemberOf(visitsOf(PEOPLE, { '900001': 'D1', '900002': 'D1', '900003': 'D2', '900004': 'D2', '900005': 'D2', '900006': 'D1', '900007': 'D1' }), laterSeen('2026-11', TODAY))
    const seventh = on(days, '2026-11-07')!
    expect(seventh.by?.D1?.next).toEqual({ seen: 2, got: 2, to: [0, 0, 0, 0, 0, 2, 0], gap: [0, 1, 0, 1, 0, 0] })
    expect(seventh.by?.D2?.next).toEqual({ seen: 3, got: 1, to: [0, 1, 0, 0, 0, 0, 0], gap: [1, 0, 0, 0, 0, 0] })
    // 원장님 줄만 있는 날의 원장님 줄도 늦게 오신 분을 센 줄이다
    expect(seventh.by?.D2).toMatchObject({ visit: 0, inject: 0, therapy: 0, came: 0, missed: 0, late: 0 })
  })

  it('AC-15901.2 같은 날 두 원장님께 진료 본 분은 두 분 모두에게 진료 본 분이고, 받은 분은 날짜를 적은 원장님에게만 든다. 원장님 모름은 나누지 않는다', () => {
    const rows = [
      ['V1', '900011', '가상환자900011', '허리 아픔', '2026-11-10'],
      ['V2', '900011', '가상환자900011', '1주뒤 f/u', '2026-11-10'],
      ['V3', '900012', '가상환자900012', '호전됨', '2026-11-10'],
    ]
    const doctorOf: Record<string, string> = { V1: 'D1', V2: 'D2', V3: '' }
    const visits = prepareSchedule([['내원번호', '차트번호', '환자명', '증상', '기록날짜'], ...rows]).visits.map((visit) => ({ ...visit, doctor: doctorOf[visit.visitNo]! }))
    const tenth = on(novemberOf(visits, laterSeen('2026-11', TODAY)), '2026-11-10')!
    expect(tenth.next).toEqual({ seen: 2, got: 1, to: [0, 1, 0, 0, 0, 0, 0], gap: [0, 1, 0, 0, 0, 0] })
    expect(tenth.by?.D1?.next).toEqual({ seen: 1, got: 0, to: [0, 0, 0, 0, 0, 0, 0], gap: [0, 0, 0, 0, 0, 0] })
    expect(tenth.by?.D2?.next).toEqual({ seen: 1, got: 1, to: [0, 1, 0, 0, 0, 0, 0], gap: [0, 1, 0, 0, 0, 0] })
    expect(tenth.by?.['']?.next).toBeUndefined()
  })

  it('AC-15901.3 늦게 오셨는지까지 세지 않으면(seen 없음) 다음 날짜 나눔도 없다', () => {
    const days = novemberOf(visitsOf(PEOPLE))
    expect(days.some((one) => one.next !== undefined)).toBe(false)
    expect(on(days, '2026-11-07')).toBeUndefined()
  })
})

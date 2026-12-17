import { describe, expect, it } from 'vitest'
import { addDays, eachDay, monthOf } from '@/lib/analytics/dates'
import type { ChartVisit, DayExpect } from '@/types/patients'
import { EXPECT_DAYS, expectMonth, expectWindows } from './expect'
import { prepareSchedule } from './followup'
import { CHART_WORDS_DEFAULT, INJECTION_DEFAULTS, wordsOf } from './injections'
import { openOrders, pickOrders } from './nextOrder'

// 그날 오실 분 세기(specs/plan-count REQ-14906). 자료는 모두 지어낸 값이다

const TODAY = '2026-12-14' // 월요일
type Visit = [date: string, ...lines: string[]]

const visitsOf = (patients: Record<string, Visit[]>): ChartVisit[] => {
  const rows = Object.entries(patients).flatMap(([chart, visits]) =>
    visits.flatMap(([date, ...lines], i) => lines.map((line) => [`${chart}-${String(i + 1).padStart(3, '0')}`, chart, `가상환자${chart}`, line, date])),
  )
  return rows.length ? prepareSchedule([['내원번호', '차트번호', '환자명', '증상', '기록날짜'], ...rows]).visits : []
}

type Dues = { chart: string; due: string }[]
// 오신 분 · 안 오신 분 수는 expectPeople.test.ts가 본다(여기서는 0으로 둔다)
const month = (visits: ChartVisit[], of: string, { today = TODAY, dues = [] as Dues, words = CHART_WORDS_DEFAULT } = {}) => {
  const counted = expectMonth({ visits, dues, month: of, today, words })
  return { ...counted, days: counted.days.map((one) => ({ ...one, came: 0, missed: 0 })) }
}
const days = (patients: Record<string, Visit[]>, of = '2026-12', options = {}) => month(visitsOf(patients), of, options).days
const day = (date: string, over: Partial<DayExpect>): DayExpect => ({ day: date, visit: 0, inject: 0, therapy: 0, due: 0, came: 0, missed: 0, ...over })
const total = (one: DayExpect) => one.visit + one.inject + one.therapy

// 씨앗이 같으면 늘 같은 차례
function random(seed: number) {
  let state = seed
  return (n: number) => {
    state = (Math.imul(state, 1103515245) + 12345) & 0x7fffffff
    return (state >> 8) % n
  }
}
const LINES = [
  ...['1주뒤 2차주사', '2주뒤 재내원', '3주 뒤 f/u', '이틀뒤 드레싱', '한달뒤 xr f/u', '내일 주사', '1주뒤 충격파', '2주뒤 PT', '6주뒤 주사', '10주뒤 f/u', '12주뒤 주사'],
  ...['추후 재내원', '12월 중순 f/u', '아프면 1주뒤 재내원', '아라간 1차', '금요일 2차', '2주뒤 비타민D', '모레 f/u', 'f/u'],
  ...['PT', '견인 PT', 'TPI', '진단서', 'dressing', '호전됨', 'L-spine MBB', '무릎 통증 VAS 7/10', '아라간 3차'],
]
const people = (count: number, seed: number, lastDay = TODAY): Record<string, Visit[]> => {
  const next = random(seed)
  return Object.fromEntries(
    Array.from({ length: count }, (_, i) => {
      const dates = new Set(Array.from({ length: 1 + next(7) }, () => addDays(lastDay, -next(150))))
      return [String(900000 + i), [...dates].sort().map((date): Visit => [date, ...Array.from({ length: 1 + next(3) }, () => LINES[next(LINES.length)])])]
    }),
  )
}

describe('AC-14906.1 오늘 뒤의 날은 F/U 명단과 같다', () => {
  it('AC-14906.1 남은 확실한 예정만 센다: 조건부 · 날짜 미정 · 먼저 다녀간 예정은 세지 않는다', () => {
    expect(
      days({
        '900001': [['2026-12-08', '2주뒤 주사']],
        '900002': [['2026-12-08', '2주뒤 f/u']],
        '900003': [['2026-12-08', '2주뒤 아프면 재내원']],
        '900004': [['2026-12-08', '추후 재내원']],
        '900005': [['2026-12-08', '2주뒤 주사'], ['2026-12-11', 'TPI']],
        '900006': [['2026-12-08', '2주뒤 주사'], ['2026-12-11', '3주뒤 주사']],
        '900007': [['2026-12-08', '2주뒤 주사'], ['2026-12-11', 'PT']],
      }),
    ).toEqual([day('2026-12-22', { inject: 2, visit: 1 })])
    // 900006은 1월 1일로 옮겨졌다
    expect(days({ '900006': [['2026-12-08', '2주뒤 주사'], ['2026-12-11', '3주뒤 주사']] }, '2027-01')).toEqual([day('2027-01-01', { inject: 1 })])
  })

  it.each([1, 2, 3])('AC-14906.1 지어낸 환자 1,500명: 내일부터 날마다 F/U 명단(조건부 빼기)의 사람 수와 같다(씨앗 %d)', (seed) => {
    const words = wordsOf(INJECTION_DEFAULTS)
    const all = visitsOf(people(1500, seed))
    const listed = all.filter((visit) => visit.date >= addDays(TODAY, -EXPECT_DAYS))
    const inList = new Map<string, Set<string>>()
    for (const { chart, next } of Object.values(pickOrders(listed, TODAY, words, addDays(TODAY, -29)).dated)) {
      if (next.kind !== '예정' || next.sortDate! <= TODAY) continue
      inList.set(next.sortDate!, (inList.get(next.sortDate!) ?? new Set()).add(chart))
    }
    const counted = ['2026-12', '2027-01', '2027-02', '2027-03'].flatMap((of) => month(all, of, { words }).days.filter((one) => one.day > TODAY))
    expect(counted.length).toBeGreaterThan(20)
    expect(Object.fromEntries(counted.map((one) => [one.day, total(one)]))).toEqual(Object.fromEntries([...inList].map(([date, charts]) => [date, charts.size])))
  })
})

describe('AC-14906.2 오늘과 지난 날은 그날 아침까지 남아 있던 예정이다', () => {
  const first: Visit = ['2026-12-01', '1주뒤 주사'] // 12-08 예정
  const counted = [day('2026-12-08', { inject: 1 })]

  it.each([
    ['그날 오심', [first, ['2026-12-08', 'TPI']], counted],
    ['그날 안 오심', [first], counted],
    ['나중에 오심', [first, ['2026-12-10', 'TPI']], counted],
    ['그 앞에 물리치료만 받고 감', [first, ['2026-12-04', 'PT']], counted],
    ['먼저 다녀감', [first, ['2026-12-04', 'TPI']], []],
    ['먼저 와서 새 날짜를 잡음', [first, ['2026-12-04', '2주뒤 주사']], [day('2026-12-18', { inject: 1 })]],
    ['그날 와서 새 날짜를 잡음', [first, ['2026-12-08', '1주뒤 주사']], [...counted, day('2026-12-15', { inject: 1 })]],
    ['그날 와서 오늘을 잡고 오늘 오심', [first, ['2026-12-08', '6일 뒤 f/u'], ['2026-12-14', '호전']], [...counted, day('2026-12-14', { visit: 1 })]],
  ] as [string, Visit[], DayExpect[]][])('AC-14906.2 %s', (_why, visits, want) => {
    expect(days({ '900001': visits })).toEqual(want)
  })

  it('AC-14906.2 예정이 둘이면 날마다 하나씩이고, 같은 날을 또 적어도 한 번이다', () => {
    expect(days({ '900001': [['2026-12-01', '내일 드레싱', '1주뒤 s/o'], ['2026-12-02', 'dressing'], ['2026-12-03', '5일 뒤 s/o']] })).toEqual([
      day('2026-12-02', { visit: 1 }),
      day('2026-12-08', { visit: 1 }),
    ])
  })

  it('AC-14906.2 적은 날이 예정일인 글(그날 오신 날)은 세지 않는다', () => {
    expect(days({ '900001': [['2026-12-08', '12/8 f/u']] })).toEqual([])
  })

  it('AC-14906.2 지난달도 그때까지의 차트로 센다', () => {
    const patients = { '900001': [['2026-10-30', '2주뒤 f/u'], ['2026-11-13', '1주뒤 f/u'], ['2026-12-02', '1주뒤 주사']] as Visit[] }
    expect(days(patients, '2026-11')).toEqual([day('2026-11-13', { visit: 1 }), day('2026-11-20', { visit: 1 })])
    expect(days(patients, '2026-12')).toEqual([day('2026-12-09', { inject: 1 })])
    expect(days(patients, '2026-10')).toEqual([])
  })
})

describe('AC-14906.3 한 분은 하루에 한 번', () => {
  it.each([
    [['1주뒤 주사', '1주뒤 f/u', '1주뒤 PT'], { inject: 1 }],
    [['1주뒤 f/u', '1주뒤 PT'], { visit: 1 }],
    [['1주뒤 PT'], { therapy: 1 }],
    [['1주뒤 충격파 f/u'], { visit: 1 }],
  ] as [string[], Partial<DayExpect>][])('AC-14906.3 %j', (lines, want) => {
    expect(days({ '900001': [['2026-12-10', ...lines]] })).toEqual([day('2026-12-17', want)])
    expect(days({ '900001': [['2026-12-01', ...lines]] })).toEqual([day('2026-12-08', want)])
  })

  it('AC-14906.3 다른 날에 적은 치료 예약과 주사 예정이 같은 날이어도 주사 하나다', () => {
    expect(days({ '900001': [['2026-12-08', '2주뒤 주사'], ['2026-12-10', 'PT', '12일 뒤 PT']] })).toEqual([day('2026-12-22', { inject: 1 })])
  })

  it('AC-14906.3 병원이 정한 이름이면 주사로 센다', () => {
    const patients: Record<string, Visit[]> = { '900001': [['2026-12-08', '2주뒤 비타민D']] }
    expect(days(patients)).toEqual([day('2026-12-22', { visit: 1 })])
    expect(days(patients, '2026-12', { words: wordsOf(INJECTION_DEFAULTS) })).toEqual([day('2026-12-22', { inject: 1 })])
  })
})

describe('AC-14906.4 91일보다 더 앞에 적은 예정', () => {
  it('AC-14906.4 오늘 앞의 날은 그날에서, 오늘 뒤의 날은 오늘에서 91일까지다', () => {
    const wrote = (date: string): Record<string, Visit[]> => ({ '900001': [[date, '13주뒤 f/u']] }) // 91일 뒤
    expect(days(wrote('2026-09-08'))).toEqual([day('2026-12-08', { visit: 1 })])
    expect(days({ '900001': [['2026-09-07', '92일 뒤 f/u']] })).toEqual([])
    expect(days({ '900001': [['2026-09-14', '20주뒤 f/u']] }, '2027-02')).toEqual([day('2027-02-01', { visit: 1 })])
    expect(days({ '900001': [['2026-09-13', '20주뒤 f/u']] }, '2027-01')).toEqual([])
  })

  it('AC-14906.4 더 앞까지 읽었어도 같은 수다', () => {
    const all = visitsOf(people(400, 7))
    for (const of of ['2026-10', '2026-11', '2026-12', '2027-01']) {
      const windows = expectWindows(of, TODAY)
      const needed = all.filter((visit) => windows.some(({ from, to }) => visit.date >= from && visit.date <= to))
      expect(month(all, of), of).toEqual(month(needed, of))
    }
  })
})

describe('AC-14906.5 달마다 필요한 기간', () => {
  it.each([
    ['2026-11', [{ from: '2026-08-02', to: '2026-11-30' }]],
    ['2026-12', [{ from: '2026-09-01', to: TODAY }, { from: '2026-09-14', to: TODAY }]],
    ['2027-01', [{ from: '2026-09-14', to: TODAY }]],
  ])('AC-14906.5 %s', (of, want) => {
    expect(expectWindows(of, TODAY)).toEqual(want)
  })

  it('AC-14906.5 오늘이 말일이면 앞으로의 날이 없다', () => {
    expect(expectWindows('2026-12', '2026-12-31')).toEqual([{ from: '2026-09-01', to: '2026-12-31' }])
  })

  it('AC-14906.5 모두 0인 날은 빼고 날짜 차례다', () => {
    const { month: name, days: list } = month(visitsOf(people(300, 5)), '2026-12')
    expect(name).toBe('2026-12')
    expect(list.map((one) => one.day)).toEqual(eachDay({ from: '2026-12-01', to: '2026-12-31' }).filter((date) => list.some((one) => one.day === date)))
    expect(list.every((one) => total(one) > 0 && monthOf(one.day) === '2026-12')).toBe(true)
  })
})

describe('AC-14906.6 정기 주사를 다시 맞을 때인 분', () => {
  const dues: Dues = [
    { chart: '900001', due: '2026-12-13' },
    { chart: '900001', due: '2026-12-14' },
    { chart: '900002', due: '2026-12-20' },
    { chart: '900002', due: '2026-12-20' },
    { chart: '900003', due: '2026-12-20' },
    { chart: '900004', due: '2027-01-02' },
  ]

  it('AC-14906.6 오늘부터의 날에 사람 수로 세고, 예정과 따로다', () => {
    expect(days({ '900002': [['2026-12-06', '2주뒤 f/u']] }, '2026-12', { dues })).toEqual([day('2026-12-14', { due: 1 }), day('2026-12-20', { visit: 1, due: 2 })])
    expect(days({}, '2027-01', { dues })).toEqual([day('2027-01-02', { due: 1 })])
    expect(days({}, '2026-11', { dues })).toEqual([])
  })
})

it('AC-14906.1 openOrders의 남은 예정은 그대로다(함께 쓰는 잇기)', () => {
  const visits = visitsOf(people(300, 11))
  expect(openOrders(visits)).toEqual(openOrders(visits, CHART_WORDS_DEFAULT))
})

it('AC-14906.5 환자 1만 명 · 내원 4만 번도 오래 걸리지 않는다', { timeout: 60_000 }, () => {
  const all = visitsOf(people(10_000, 3))
  expect(all.length).toBeGreaterThan(30_000)
  const started = Date.now()
  month(all, '2026-12', { words: wordsOf(INJECTION_DEFAULTS) })
  expect(Date.now() - started).toBeLessThan(15_000)
})

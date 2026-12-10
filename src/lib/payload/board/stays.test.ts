import { describe, expect, it } from 'vitest'
import { stayTotals, type StayBar, type StayTotals } from '@/lib/analytics/board/stays'
import type { StatsRowsData } from '@/workers/stats/helperData'
import { validateBoardTotals } from './index'
import { checkStayTotals } from './stays'

// 환자가 머문 시간 합계 모양 검사(spec new-stay AC-10906.2 · AC-10908.3, 환자 자료 구역). 저장본 board 줄의 ops.stays · prevStays가
// 종류 넷 · 요일 일곱 · 시간 열 칸 모양이고 숫자 규칙을 지키는지만 본다. 하나라도 틀리면 거짓(몸 전체를 버린다). 숫자는 모두 지어낸 값이다

const bar = (n: number, med: number | null): StayBar => ({ n, med })
const blankDays = () => Array.from({ length: 7 }, () => bar(0, null))
const blankHours = () => Array.from({ length: 10 }, () => bar(0, null))

function good(): StayTotals {
  return {
    all: 10,
    noPay: 2,
    noView: 1,
    withSkip: 1,
    types: [
      { n: 6, med: 45, sum: 271, over: 2 },
      { n: 1, med: 70, sum: 70, over: 1 },
      { n: 2, med: 45.5, sum: 91, over: 1 },
      { n: 3, med: 40, sum: 110, over: 0 },
    ],
    days: [
      blankDays().map((one, i) => (i === 0 ? bar(3, 50) : i === 1 ? bar(3, 40) : one)),
      blankDays().map((one, i) => (i === 0 ? bar(1, 70) : one)),
      blankDays().map((one, i) => (i === 0 ? bar(1, 30) : i === 1 ? bar(1, 61) : one)),
      blankDays().map((one, i) => (i === 0 ? bar(1, 50) : i === 1 ? bar(2, 30) : one)),
    ],
    hours: [
      blankHours().map((one, i) => (i === 0 ? bar(2, 45) : i === 9 ? bar(1, 61) : one)),
      blankHours().map((one, i) => (i === 0 ? bar(1, 70) : one)),
      blankHours().map((one, i) => (i === 9 ? bar(1, 61) : one)),
      blankHours().map((one, i) => (i === 0 ? bar(1, 20) : one)),
    ],
  }
}

type Mutate = (value: StayTotals & Record<string, unknown>) => void
const broken = (mutate: Mutate): unknown => {
  const value = structuredClone(good()) as StayTotals & Record<string, unknown>
  mutate(value)
  return value
}

describe('AC-10906.2 머문 시간 합계 모양 검사', () => {
  it('AC-10906.2: 정해 둔 모양을 받는다(가운데값 .5 · 0 · 1439, 0건 칸의 null, 시각 모르는 건이 있어 시간 칸 합이 n보다 작은 것)', () => {
    expect(checkStayTotals(good())).toBe(true)
    expect(checkStayTotals(broken((v) => (v.types[3] = { n: 3, med: 0, sum: 0, over: 0 })))).toBe(true)
    expect(checkStayTotals(broken((v) => (v.types[3] = { n: 3, med: 1439, sum: 4317, over: 3 })))).toBe(true)
    const noFresh = broken((v) => {
      v.types[1] = { n: 0, med: null, sum: 0, over: 0 }
      v.days[1] = blankDays()
      v.hours[1] = blankHours()
    })
    expect(checkStayTotals(noFresh)).toBe(true)
    const empty: StayTotals = {
      all: 0,
      noPay: 0,
      noView: 0,
      withSkip: 0,
      types: Array.from({ length: 4 }, () => ({ n: 0, med: null, sum: 0, over: 0 })),
      days: Array.from({ length: 4 }, blankDays),
      hours: Array.from({ length: 4 }, blankHours),
    }
    expect(checkStayTotals(empty)).toBe(true)
  })

  it.each<[string, Mutate]>([
    ['모르는 열쇠', (v) => Object.assign(v, { codes: [] })],
    ['열쇠 빠짐', (v) => delete (v as Partial<StayTotals>).withSkip],
    ['all이 음수', (v) => (v.all = -1)],
    ['noPay가 소수', (v) => (v.noPay = 1.5)],
    ['noView가 글자', (v) => ((v as Record<string, unknown>).noView = '1')],
    ['all ≠ 전체 n + noPay + noView + withSkip', (v) => (v.all = 11)],
    ['종류 셋', (v) => v.types.pop()],
    ['종류 다섯', (v) => v.types.push({ n: 0, med: null, sum: 0, over: 0 })],
    ['종류 칸 열쇠가 더 있음', (v) => Object.assign(v.types[1]!, { avg: 70 })],
    ['종류 칸 열쇠 빠짐', (v) => delete (v.types[1] as Partial<StayTotals['types'][number]>).sum],
    ['건수 음수', (v) => (v.types[1]!.n = -1)],
    ['건수 소수', (v) => (v.types[1]!.n = 0.5)],
    ['합이 음수', (v) => (v.types[1]!.sum = -70)],
    ['합이 소수', (v) => (v.types[1]!.sum = 70.5)],
    ['1시간 넘게가 건수보다 많음', (v) => (v.types[1]!.over = 2)],
    ['가운데값 1440', (v) => (v.types[1]!.med = 1440)],
    ['가운데값 음수', (v) => (v.types[1]!.med = -1)],
    ['가운데값이 글자', (v) => ((v.types[1] as Record<string, unknown>).med = '70')],
    ['건이 있는데 가운데값 null', (v) => (v.types[1]!.med = null)],
    ['0건인데 가운데값이 있음', (v) => {
      v.types[1] = { n: 0, med: 70, sum: 0, over: 0 }
      v.days[1] = blankDays()
      v.hours[1] = blankHours()
    }],
    ['요일 종류 셋', (v) => v.days.pop()],
    ['요일 칸 여섯', (v) => v.days[0]!.pop()],
    ['요일 칸 열쇠가 더 있음', (v) => Object.assign(v.days[0]![0]!, { sum: 1 })],
    ['요일 칸 건수 음수', (v) => (v.days[0]![2] = bar(-1, null))],
    ['요일 칸 0건에 가운데값', (v) => (v.days[0]![2] = bar(0, 5))],
    ['요일 칸 가운데값 1440', (v) => (v.days[0]![0] = bar(3, 1440))],
    ['요일 칸 합이 그 종류 n보다 큼', (v) => (v.days[1]![1] = bar(1, 10))],
    ['시간 종류 다섯', (v) => v.hours.push(blankHours())],
    ['시간 칸 아홉', (v) => v.hours[0]!.pop()],
    ['시간 칸 열하나', (v) => v.hours[0]!.push(bar(0, null))],
    ['시간 칸 합이 그 종류 n보다 큼', (v) => (v.hours[1]![5] = bar(1, 10))],
    ['시간 칸이 배열이 아님', (v) => ((v as Record<string, unknown>).hours = {})],
  ])('AC-10906.2: %s이면 거절한다', (_name, mutate) => {
    expect(checkStayTotals(broken(mutate))).toBe(false)
  })

  it('AC-10906.2: null · 배열 · 숫자는 합계가 아니다', () => {
    expect(checkStayTotals(null)).toBe(false)
    expect(checkStayTotals([])).toBe(false)
    expect(checkStayTotals(7)).toBe(false)
  })
})

describe('AC-10908.3 저장하는 합계에는 환자 자료 모양이 없다', () => {
  // 차트번호 · 날짜 · 처방 코드가 든 도우미 v8 답 → 셈 결과를 board 몸에 담아 지금 검사(cleanValue 포함)를 지나는지 본다
  const data: StatsRowsData = {
    v: 8,
    from: '2026-11-01',
    to: '2026-11-30',
    summary: { visits: 0, patients: 0, newPatients: 0, noChart: 0, duplicate: 0, noFirst: 0 },
    days: [],
    patientDays: [
      ['300001', '20261102', 1, '20261102', 0, 1],
      ['300002', '20261103', 2, '20250101', 1, 0],
    ],
    codes: [['MM042', '가짜 물리']],
    rows: [['300002', '20261103', 'MM042', '20250101']],
    report: { daily: [], monthly: [] },
    extra: {
      visits: [],
      people: [],
      doctors: [],
      doctorDays: [],
      pays: [],
      doses: [],
      sexes: [],
      dx: [],
      nonPays: [],
      stays: [
        ['300001', '20261102', '0915', 42],
        ['300002', '20261103', '1020', 18],
        ['300002', '20261103', '1500', null],
      ],
    },
  }

  it('AC-10908.3: 셈한 머문 시간 합계는 board 몸 검사를 지나고, 몸 글에 5자리 넘는 숫자 글자 · 날짜 글자 · 코드가 없다', () => {
    const stays = stayTotals(data, { from: '2026-11-01', to: '2026-11-30' }, { view: ['MM042'], skip: [] })
    expect(checkStayTotals(stays)).toBe(true)
    const ops = { arrivals: null, prevArrivals: null, appts: null, prevAppts: null, stays, prevStays: null }
    const body = { v: 1, summary: null, revenue: null, patients: null, retention: null, rx: null, people: null, ops }
    expect(validateBoardTotals(JSON.parse(JSON.stringify(body)))).toEqual(body)
    const text = JSON.stringify(body)
    expect(text).not.toMatch(/"\d{5,}"/)
    expect(text).not.toMatch(/\d{4}-\d{2}-\d{2}/)
    for (const word of ['300001', '300002', '20261102', 'MM042']) expect(text).not.toContain(word)
  })
})

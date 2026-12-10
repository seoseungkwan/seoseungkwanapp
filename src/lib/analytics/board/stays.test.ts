import { fileURLToPath } from 'node:url'
import { ESLint } from 'eslint'
import { describe, expect, it } from 'vitest'
import type { StatsRowsData } from '@/workers/stats/helperData'
import { cleanStayCodes, STAY_FIRST_HOUR, STAY_LAST_HOUR, stayTotals, type StayBar, type StayCodes, type StayTotals } from './stays'

// 환자가 머문 시간 셈(spec new-stay REQ-10903, design.md '셈', 환자 자료 구역 — Worker 'board' 일). 도우미 v8 답의 내원별 머문 분(stays)을
// 신환 · 90일초진 · 재진으로 나누고 볼 · 뺄 처방 코드로 걸러 건수 · 가운데값 · 합 · 1시간 넘게와 요일 · 시간대 칸으로만 바꾼다.
// 시험 자료의 차트번호 · 코드 · 분은 모두 지어낸 값이다. 2026-11-02는 월요일, 11-03 화요일, 11-07 토요일, 10-27 화요일이다
const NONE: StayCodes = { view: [], skip: [] }
const RANGE = { from: '2026-11-02', to: '2026-11-08' }
const PREV = { from: '2026-10-26', to: '2026-11-01' }

function rows(over: Partial<StatsRowsData> = {}, stays: NonNullable<StatsRowsData['extra']>['stays'] = STAYS): StatsRowsData {
  return {
    v: 8,
    from: '2026-10-26',
    to: '2026-11-08',
    summary: { visits: 0, patients: 0, newPatients: 0, noChart: 0, duplicate: 0, noFirst: 0 },
    days: [],
    // [차트번호, 진료일, 접수 수, 첫 내원일, 90일초진 접수 수, 신환 표시 수]
    patientDays: [
      ['100001', '20261102', 2, '20261102', 0, 1], // 신환 1 + 재진 1
      ['100002', '20261102', 1, '20250101', 1, 0], // 90일초진
      ['100003', '20261103', 1, '20250101', 0, 0], // 재진
      ['100004', '20261103', 2, '20250101', 1, 0], // 90일초진 1 + 재진 1
      ['100005', '20261107', 1, '20250101', 0, 0], // 재진(수납 기록 없음)
      ['100007', '20261027', 1, '20261027', 0, 1], // 견줄 기간 신환
    ],
    codes: [],
    rows: [
      ['100001', '20261102', 'MM042', '20261102'],
      ['100001', '20261102', 'DS060', '20261102'],
      ['100002', '20261102', 'MM042', '20250101'],
      ['100003', '20261103', 'INJ01', '20250101'],
      ['100004', '20261103', ' mm042 ', '20250101'], // 앞뒤 빈칸 · 소문자도 같은 코드
      ['100007', '20261027', 'MM042', '20261027'],
    ],
    report: { daily: [], monthly: [] },
    extra: { visits: [], people: [], doctors: [], doctorDays: [], pays: [], doses: [], sexes: [], dx: [], nonPays: [], stays },
    ...over,
  }
}

// [차트번호, 진료일, 접수 시각, 머문 분] — 받은 차례 그대로
const STAYS: NonNullable<NonNullable<StatsRowsData['extra']>['stays']> = [
  ['100001', '20261102', '1010', 50], // 월 10시 · 같은 날 둘째 접수 → 재진
  ['100001', '20261102', '0905', 70], // 월 9시 · 그날 첫 접수 → 신환, 1시간 넘게
  ['100002', '20261102', '1430', 30], // 월 14시 → 90일초진
  ['100003', '20261103', '0830', 20], // 화 8시 → 9시 칸 · 재진
  ['100004', '20261103', null, 40], // 화 시각 모름 → 맨 뒤라 재진, 시간 칸 없음
  ['100004', '20261103', '1900', 61], // 화 19시 → 18시 칸 · 90일초진, 1시간 넘게
  ['100005', '20261107', '1100', null], // 토 수납 기록 없음 → noPay
  ['100007', '20261027', '1000', 25], // 견줄 기간
]

const bar = (n: number, med: number | null): StayBar => ({ n, med })
const blankDays = () => Array.from({ length: 7 }, () => bar(0, null))
const blankHours = () => Array.from({ length: STAY_LAST_HOUR - STAY_FIRST_HOUR + 1 }, () => bar(0, null))
const at = <T>(list: T[], index: number, value: T): T[] => list.map((x, i) => (i === index ? value : x))
const hourAt = (hour: number) => hour - STAY_FIRST_HOUR

function total(range = RANGE, codes: StayCodes = NONE, data = rows()): StayTotals {
  const got = stayTotals(data, range, codes)
  if (got === null) throw new Error('합계가 없어요')
  return got
}

describe('AC-10903.1 정의: 기간 안 머문 시간 줄 하나가 환자 내원 1건, 머문 분 null은 noPay', () => {
  it('AC-10903.1: 진료일이 기간 안인 줄만 all로 세고(견줄 기간 줄은 빠짐), 머문 분이 null인 줄은 noPay이며 셈에 넣지 않는다', () => {
    const got = total()
    expect(got.all).toBe(7)
    expect(got.noPay).toBe(1)
    expect(got.noView).toBe(0)
    expect(got.withSkip).toBe(0)
    expect(got.types[0]!.n).toBe(6)
    expect(got.all).toBe(got.types[0]!.n + got.noPay + got.noView + got.withSkip)
  })
})

describe('AC-10903.3 · AC-10903.4 종류(카드 19 판정)와 가운데값 · 합 · 1시간 넘게', () => {
  it('AC-10903.3·AC-10903.4: 그날 줄을 접수 시각 차례로 놓고 앞에서 신환 → 90일초진 → 재진, 종류마다 건수 · 가운데값(짝수면 가운데 둘 평균) · 분 합 · 60분 넘은 건수', () => {
    const got = total()
    expect(got.types).toEqual([
      { n: 6, med: 45, sum: 271, over: 2 }, // 전체 [20 30 40 50 61 70]
      { n: 1, med: 70, sum: 70, over: 1 }, // 신환
      { n: 2, med: 45.5, sum: 91, over: 1 }, // 90일초진 [30 61]
      { n: 3, med: 40, sum: 110, over: 0 }, // 재진 [20 40 50]
    ])
  })

  it('AC-10903.3: 접수 시각이 같으면 받은 차례, 신환 표시가 없고 90일초진도 없는 날은 모두 재진이다', () => {
    const same: StayTotals = total(RANGE, NONE, rows({}, [
      ['100001', '20261102', '0905', 11], // 같은 시각 — 먼저 받은 줄이 신환
      ['100001', '20261102', '0905', 99],
      ['100003', '20261103', '0900', 5],
    ]))
    expect(same.types.map((type) => type.sum)).toEqual([115, 11, 0, 104])
  })

  it('AC-10903.3: 종류는 수납 기록이 없는 내원까지 함께 줄 세워 정한다(신환 내원이 noPay면 그날 신환은 0건)', () => {
    const got = total(RANGE, NONE, rows({}, [
      ['100001', '20261102', '0905', null], // 신환 자리 — 재지 못함
      ['100001', '20261102', '1010', 50], // 재진
    ]))
    expect(got.noPay).toBe(1)
    expect(got.types.map((type) => type.n)).toEqual([1, 0, 0, 1])
  })

  it('AC-10903.4: 홀수 개면 가운데 값, 0건이면 가운데값 null · 합 0 · 넘은 건 0이다', () => {
    const got = total(RANGE, NONE, rows({}, [['100003', '20261103', '0900', 61]]))
    expect(got.types).toEqual([
      { n: 1, med: 61, sum: 61, over: 1 },
      { n: 0, med: null, sum: 0, over: 0 },
      { n: 0, med: null, sum: 0, over: 0 },
      { n: 1, med: 61, sum: 61, over: 1 },
    ])
    // 60분은 넘지 않은 것이다
    expect(total(RANGE, NONE, rows({}, [['100003', '20261103', '0900', 60]])).types[0]!.over).toBe(0)
  })
})

describe('AC-10903.2 볼 · 뺄 처방 코드로 거르기(빼기가 이긴다)', () => {
  it('AC-10903.2: 볼 코드가 있으면 그날 코드에 볼 코드가 없는 내원은 noView, 그다음 뺄 코드가 든 내원은 withSkip(둘 다 들면 빼기), 나머지를 센다', () => {
    const got = total(RANGE, { view: ['MM042'], skip: ['DS060'] })
    expect([got.all, got.noPay, got.noView, got.withSkip]).toEqual([7, 1, 1, 2])
    // 종류는 거르기 전에 정했다: 100002 · 100004 첫 줄은 90일초진, 100004 시각 모름 줄은 재진
    expect(got.types).toEqual([
      { n: 3, med: 40, sum: 131, over: 1 },
      { n: 0, med: null, sum: 0, over: 0 },
      { n: 2, med: 45.5, sum: 91, over: 1 },
      { n: 1, med: 40, sum: 40, over: 0 },
    ])
    expect(got.all).toBe(got.types[0]!.n + got.noPay + got.noView + got.withSkip)
  })

  it('AC-10903.2: 볼 코드가 없으면 모든 내원을 보고 뺄 코드만 빼며, 볼 코드가 없는 내원은 뺄 코드가 들어도 noView다', () => {
    const skipOnly = total(RANGE, { view: [], skip: ['INJ01'] })
    expect([skipOnly.noView, skipOnly.withSkip, skipOnly.types[0]!.n]).toEqual([0, 1, 5])
    const nothing = total(RANGE, { view: ['ZZ999'], skip: ['MM042'] })
    expect([nothing.noView, nothing.withSkip, nothing.types[0]!.n]).toEqual([6, 0, 0])
  })

  it('AC-10903.2: 코드는 앞뒤 빈칸을 없앤 대문자로 맞춰 본다(그날 코드도, 고른 코드도)', () => {
    expect(total(RANGE, { view: [' mm042 '], skip: ['ds060'] })).toEqual(total(RANGE, { view: ['MM042'], skip: ['DS060'] }))
    expect(cleanStayCodes({ view: [' mm042 ', 'MM042', '', 3, null], skip: ['ds060'] })).toEqual({ view: ['MM042'], skip: ['DS060'] })
    expect(cleanStayCodes(undefined)).toEqual(NONE)
    expect(cleanStayCodes({ view: 'MM042' })).toEqual(NONE)
  })
})

describe('AC-10903.5 요일 · 시간대 칸', () => {
  it('AC-10903.5: 종류마다 요일 일곱 칸(월~일)과 시간 열 칸(9~18시, 앞뒤는 끝 칸으로, 시각 모름은 빠짐)의 건수 · 가운데값', () => {
    const got = total()
    expect(got.days).toEqual([
      at(at(blankDays(), 0, bar(3, 50)), 1, bar(3, 40)), // 전체: 월 [30 50 70] · 화 [20 40 61]
      at(blankDays(), 0, bar(1, 70)),
      at(at(blankDays(), 0, bar(1, 30)), 1, bar(1, 61)),
      at(at(blankDays(), 0, bar(1, 50)), 1, bar(2, 30)), // 재진: 화 [20 40]
    ])
    expect(got.hours).toEqual([
      at(at(at(at(blankHours(), hourAt(9), bar(2, 45)), hourAt(10), bar(1, 50)), hourAt(14), bar(1, 30)), hourAt(18), bar(1, 61)),
      at(blankHours(), hourAt(9), bar(1, 70)),
      at(at(blankHours(), hourAt(14), bar(1, 30)), hourAt(18), bar(1, 61)),
      at(at(blankHours(), hourAt(9), bar(1, 20)), hourAt(10), bar(1, 50)),
    ])
    expect(STAY_FIRST_HOUR).toBe(9)
    expect(STAY_LAST_HOUR).toBe(18)
  })

  it('AC-10903.5: 일요일 내원은 일곱째 칸이다', () => {
    const sunday = total(RANGE, NONE, rows({ patientDays: [['100009', '20261108', 1, '20250101', 0, 0]], rows: [] }, [['100009', '20261108', '1000', 15]]))
    expect(sunday.days[0]![6]).toEqual(bar(1, 15))
  })
})

describe('AC-10903.6 · AC-10903.7 견줄 기간과 모름', () => {
  it('AC-10903.6: 견줄 기간도 같은 코드로 같은 셈을 한다', () => {
    const prev = total(PREV)
    expect([prev.all, prev.noPay]).toEqual([1, 0])
    expect(prev.types[0]).toEqual({ n: 1, med: 25, sum: 25, over: 0 })
    expect(prev.types[1]).toEqual({ n: 1, med: 25, sum: 25, over: 0 }) // 신환
    expect(total(PREV, { view: ['DS060'], skip: [] }).noView).toBe(1)
  })

  it('AC-10903.7: 머문 시간 줄이 모름인 답(v7 이하)이면 null, 줄이 있고 기간에 내원이 없으면 all 0인 합계다', () => {
    const v7 = rows({ v: 7 })
    delete v7.extra!.stays
    expect(stayTotals(v7, RANGE, NONE)).toBeNull()
    expect(stayTotals(rows({ v: 2, extra: undefined }), RANGE, NONE)).toBeNull()
    const empty = total(RANGE, NONE, rows({}, []))
    expect(empty).toEqual({
      all: 0,
      noPay: 0,
      noView: 0,
      withSkip: 0,
      types: Array.from({ length: 4 }, () => ({ n: 0, med: null, sum: 0, over: 0 })),
      days: Array.from({ length: 4 }, blankDays),
      hours: Array.from({ length: 4 }, blankHours),
    })
  })
})

describe('AC-10903.8 결과에는 숫자와 null만 있다', () => {
  it('AC-10903.8 · AC-10908.1: 차트번호 · 진료일 · 처방 코드 · 내원별 값이 없고 칸마다 숫자 또는 null이다', () => {
    const got = total(RANGE, { view: ['MM042'], skip: ['DS060'] })
    const leaves: unknown[] = []
    const walk = (value: unknown): void => {
      if (Array.isArray(value)) value.forEach(walk)
      else if (typeof value === 'object' && value !== null) Object.values(value).forEach(walk)
      else leaves.push(value)
    }
    walk(got)
    expect(leaves.every((leaf) => leaf === null || typeof leaf === 'number')).toBe(true)
    const text = JSON.stringify(got)
    for (const word of ['100001', '20261102', '2026-11-02', 'MM042', 'DS060', '0905']) expect(text).not.toContain(word)
  })
})

describe('AC-10908.2 환자 자료 구역 울타리', () => {
  it('AC-10908.2: 새 셈 · 검사 파일은 eslint(환자 자료 구역 규칙)를 오류 없이 지난다', { timeout: 60_000 }, async () => {
    const root = fileURLToPath(new URL('../../../../', import.meta.url))
    const eslint = new ESLint({ cwd: root })
    const results = await eslint.lintFiles(['src/lib/analytics/board/stays.ts', 'src/lib/payload/board/stays.ts'])
    expect(results).toHaveLength(2)
    expect(results.flatMap((result) => result.messages.filter((m) => m.severity === 2).map((m) => m.ruleId))).toEqual([])
  })
})

import { describe, expect, it } from 'vitest'
import { diffDays, eachDay, weekdayOf } from '@/lib/analytics/dates'
import type { DayExpect } from '@/types/patients'
import {
  calendarWeeks,
  countOf,
  deltaText,
  jumpsOf,
  listRange,
  longName,
  monthsOf,
  openDay,
  pairRows,
  pickA,
  pickB,
  pickRel,
  planLimits,
  relFrom,
  restOf,
  shortName,
  spanOf,
  startPick,
  stepFrom,
  sumOf,
  turnCal,
  type PlanPick,
} from './planCount'

// 예정 인원의 날짜 셈(spec plan-count REQ-14907, 시안 docs/mockups/plan-count app의 follow · move · span · name · pairs).
// 오늘은 시안과 같은 2026-12-14(월). 수는 모두 지어낸 값이다

const TODAY = '2026-12-14'
const day = (ymd: string, visit: number, inject = 0, therapy = 0, due = 0): DayExpect => ({ day: ymd, visit, inject, therapy, due, came: 0, missed: 0 })
const book = (...months: [string, DayExpect[]][]) => new Map(months)
const span = (pick: PlanPick, side: 'a' | 'b') => spanOf(pick.unit, pick[side])

describe('AC-14907.2 처음 보는 쪽과 비교할 쪽', () => {
  it('AC-14907.2: 하루는 내일과 지난주 같은 요일이다', () => {
    expect(startPick('day', TODAY)).toEqual({ unit: 'day', a: '2026-12-15', b: '2026-12-08', rel: 'last', cal: '2026-12' })
  })

  it('AC-14907.2: 한 주는 이번 주(월~일)와 지난주다', () => {
    const pick = startPick('week', TODAY)
    expect(span(pick, 'a')).toEqual({ from: '2026-12-14', to: '2026-12-20' })
    expect(span(pick, 'b')).toEqual({ from: '2026-12-07', to: '2026-12-13' })
    expect(pick.rel).toBe('last')
    // 일요일에 열어도 그 주다
    expect(span(startPick('week', '2026-12-20'), 'a')).toEqual({ from: '2026-12-14', to: '2026-12-20' })
  })

  it('AC-14907.2: 한 달은 이번 달과 지난달이고 달 끝 · 해 넘김 · 윤년을 지킨다', () => {
    const pick = startPick('month', TODAY)
    expect(span(pick, 'a')).toEqual({ from: '2026-12-01', to: '2026-12-31' })
    expect(span(pick, 'b')).toEqual({ from: '2026-11-01', to: '2026-11-30' })
    const january = startPick('month', '2027-01-31')
    expect(span(january, 'b')).toEqual({ from: '2026-12-01', to: '2026-12-31' })
    expect(span(startPick('month', '2028-03-31'), 'b')).toEqual({ from: '2028-02-01', to: '2028-02-29' })
  })

  it('AC-14907.2: 달 끝 · 해 끝에 열면 내일은 다음 달이고 달력도 그 달이다', () => {
    expect(startPick('day', '2026-12-31')).toEqual({ unit: 'day', a: '2027-01-01', b: '2026-12-25', rel: 'last', cal: '2027-01' })
    expect(startPick('day', '2028-02-28').a).toBe('2028-02-29')
  })

  it('AC-14907.2: 해가 바뀌는 주에 열면 달력은 오늘이 있는 달이다', () => {
    const pick = startPick('week', '2027-01-01')
    expect(span(pick, 'a')).toEqual({ from: '2026-12-28', to: '2027-01-03' })
    expect(pick.cal).toBe('2027-01')
  })
})

describe('AC-14907.3 앞뒤로 넘기기 · 쉬는 날 · 한도', () => {
  it('AC-14907.3: 쉬는 날은 일요일과 공휴일이고 공휴일은 이름이 있다', () => {
    expect(restOf('2026-12-20')).toBe('')
    expect(restOf('2026-12-25')).toBe('성탄절')
    expect(restOf('2026-05-24')).toBe('부처님오신날') // 일요일이면서 공휴일
    expect(restOf('2026-12-15')).toBeNull()
    expect(restOf('2026-12-19')).toBeNull() // 토요일
  })

  it('AC-14907.3: 하루 ◀ ▶는 일요일과 공휴일을 건너뛴다(이어진 쉬는 날도)', () => {
    expect(stepFrom('day', '2026-12-15', 1, TODAY)).toBe('2026-12-16')
    expect(stepFrom('day', '2026-12-19', 1, TODAY)).toBe('2026-12-21')
    expect(stepFrom('day', '2026-12-24', 1, TODAY)).toBe('2026-12-26')
    expect(stepFrom('day', '2026-12-26', -1, TODAY)).toBe('2026-12-24')
    expect(stepFrom('day', '2026-05-23', 1, TODAY)).toBe('2026-05-26') // 일요일 부처님오신날 + 대체공휴일
    expect(stepFrom('day', '2027-01-02', -1, TODAY)).toBe('2026-12-31') // 새해
  })

  it('AC-14907.3: 한 주 · 한 달 ◀ ▶는 한 주 · 한 달씩 옮긴다(해 넘김)', () => {
    expect(stepFrom('week', '2026-12-28', 1, TODAY)).toBe('2027-01-04')
    expect(stepFrom('week', '2027-01-04', -1, TODAY)).toBe('2026-12-28')
    expect(stepFrom('month', '2026-12-01', 1, TODAY)).toBe('2027-01-01')
    expect(stepFrom('month', '2027-01-01', -1, TODAY)).toBe('2026-12-01')
  })

  it('AC-14907.3: 오늘에서 36달 앞 ~ 12달 뒤 달 밖으로는 못 간다(주는 일곱 날이 다 안에 있어야 한다)', () => {
    expect(planLimits(TODAY)).toEqual({ from: '2023-12-01', to: '2027-12-31' })
    expect(stepFrom('month', '2023-12-01', -1, TODAY)).toBeNull()
    expect(stepFrom('month', '2024-01-01', -1, TODAY)).toBe('2023-12-01')
    expect(stepFrom('month', '2027-12-01', 1, TODAY)).toBeNull()
    expect(stepFrom('day', '2023-12-01', -1, TODAY)).toBeNull()
    expect(stepFrom('day', '2027-12-31', 1, TODAY)).toBeNull()
    expect(stepFrom('week', '2023-12-04', -1, TODAY)).toBeNull() // 11월 27일이 든 주
    expect(stepFrom('week', '2027-12-20', 1, TODAY)).toBeNull() // 12월 27일 주는 1월 2일까지다
  })

  it('AC-14907.3: 빠른 고르기 값 — 지난주 같은 요일 · 바로 전날(쉬는 날 건너뜀) · 작년 같은 요일', () => {
    expect(relFrom('day', '2026-12-28', 'last', TODAY)).toBe('2026-12-21')
    expect(relFrom('day', '2026-12-28', 'eve', TODAY)).toBe('2026-12-26')
    expect(relFrom('day', '2026-12-26', 'eve', TODAY)).toBe('2026-12-24')
    for (const a of ['2026-12-15', '2027-03-01', '2024-02-29', '2025-03-01']) {
      const year = relFrom('day', a, 'year', TODAY)
      if (year === null) continue
      expect(weekdayOf(year)).toBe(weekdayOf(a))
      expect(diffDays(year, a)).toBe(364)
    }
    expect(relFrom('week', '2026-12-14', 'year', TODAY)).toBe('2025-12-15')
    expect(relFrom('month', '2026-12-01', 'year', TODAY)).toBe('2025-12-01')
    expect(relFrom('month', '2026-03-01', 'last', TODAY)).toBe('2026-02-01')
  })

  it('AC-14907.3: 빠른 고르기가 한도 밖이면 값이 없다', () => {
    expect(relFrom('month', '2023-12-01', 'last', TODAY)).toBeNull()
    expect(relFrom('day', '2024-06-03', 'year', TODAY)).toBeNull()
  })

  it('AC-14907.3: 빠른 고르기가 켜져 있으면 보는 쪽을 따라 비교할 쪽도 바뀌고 달력이 그 달로 간다', () => {
    const start = startPick('day', TODAY)
    const moved = pickA(start, '2027-01-05', TODAY)
    expect(moved).toEqual({ unit: 'day', a: '2027-01-05', b: '2026-12-29', rel: 'last', cal: '2027-01' })
    const eve = pickRel(moved, 'eve', TODAY)
    expect([eve.b, eve.rel]).toEqual(['2027-01-04', 'eve'])
    expect(pickA(eve, '2026-12-28', TODAY).b).toBe('2026-12-26')
  })

  it('AC-14907.3: 비교할 쪽을 직접 고르면 풀리고, 그 뒤 보는 쪽을 옮겨도 그대로다', () => {
    const picked = pickB(startPick('day', TODAY), '2026-11-03')
    expect([picked.b, picked.rel]).toEqual(['2026-11-03', null])
    expect(picked.cal).toBe('2026-12')
    const moved = pickA(picked, '2026-12-17', TODAY)
    expect([moved.a, moved.b, moved.rel]).toEqual(['2026-12-17', '2026-11-03', null])
  })

  it('AC-14907.3: 한 주 · 한 달에서 날을 고르면 그 날이 든 주 · 달이다', () => {
    const week = pickA(startPick('week', TODAY), '2027-01-02', TODAY)
    expect([week.a, week.b, week.cal]).toEqual(['2026-12-28', '2026-12-21', '2027-01'])
    expect(pickB(startPick('week', TODAY), '2026-11-18').b).toBe('2026-11-16')
    expect(pickA(startPick('month', TODAY), '2026-02-17', TODAY)).toMatchObject({ a: '2026-02-01', b: '2026-01-01' })
  })

  it('AC-14907.3: 따라갈 곳이 한도 밖이면 비교할 쪽은 그대로 두고 빠른 고르기만 푼다', () => {
    const year = pickRel(startPick('month', TODAY), 'year', TODAY)
    expect(year.b).toBe('2025-12-01')
    const far = pickA(year, '2024-05-01', TODAY)
    expect([far.a, far.b, far.rel]).toEqual(['2024-05-01', '2025-12-01', null])
    expect(pickRel(far, 'year', TODAY)).toBe(far) // 갈 곳이 없으면 그대로
  })

  it('AC-14907.3: 달력에서 날을 누르면 그 날(주)로 가고 달력은 그대로, 한 달에서는 하루로 바뀐다', () => {
    const month = turnCal(startPick('month', TODAY), '2026-10')
    expect(month.cal).toBe('2026-10')
    expect(openDay(month, '2026-10-20', TODAY)).toEqual({ unit: 'day', a: '2026-10-20', b: '2026-10-13', rel: 'last', cal: '2026-10' })
    const week = openDay(startPick('week', TODAY), '2026-11-30', TODAY)
    expect([week.unit, week.a, week.b, week.cal]).toEqual(['week', '2026-11-30', '2026-11-23', '2026-12'])
  })

  it('AC-14907.3 AC-15504.4: 어제 · 오늘 · 내일, 지난주 · 이번 주 · 다음 주, 지난달 · 이번 달 · 다음 달로 바로 간다. 어제가 쉬는 날이면 그 앞 진료일이다', () => {
    expect(jumpsOf('day', TODAY)).toEqual([['지난 진료일', '2026-12-12'], ['오늘', '2026-12-14'], ['내일', '2026-12-15']])
    expect(jumpsOf('day', '2026-12-17')[0]).toEqual(['어제', '2026-12-16'])
    expect(jumpsOf('week', TODAY)).toEqual([['지난주', '2026-12-07'], ['이번 주', '2026-12-14'], ['다음 주', '2026-12-21']])
    expect(jumpsOf('month', '2026-12-31')).toEqual([['지난달', '2026-11-01'], ['이번 달', '2026-12-31'], ['다음 달', '2027-01-01']])
    expect(jumpsOf('month', '2027-01-31')[2]).toEqual(['다음 달', '2027-02-01'])
  })
})

describe('AC-14907.4 이름 · 달력 · 합계 · 견줌 줄', () => {
  it('AC-14907.4: 단추 이름은 하루 · 주 · 달마다 시안 모양이고 올해가 아니면 해를 붙인다', () => {
    expect(longName('day', '2026-12-15', TODAY)).toBe('12월 15일 (화)')
    expect(longName('day', '2025-12-16', TODAY)).toBe('2025년 12월 16일 (화)')
    expect(longName('week', '2026-12-14', TODAY)).toBe('12월 14일 ~ 20일')
    expect(longName('week', '2026-12-28', TODAY)).toBe('12월 28일 ~ 1월 3일')
    expect(longName('week', '2025-12-15', TODAY)).toBe('2025년 12월 15일 ~ 21일')
    expect(longName('month', '2026-12-01', TODAY)).toBe('2026년 12월')
  })

  it('AC-14907.4: 짧은 이름은 12월 8일 (화) · 12/7 주 · 11월이다', () => {
    expect(shortName('day', '2026-12-08', TODAY)).toBe('12월 8일 (화)')
    expect(shortName('week', '2026-12-07', TODAY)).toBe('12/7 주')
    expect(shortName('week', '2025-12-15', TODAY)).toBe('2025년 12/15 주')
    expect(shortName('month', '2026-11-01', TODAY)).toBe('11월')
    expect(shortName('month', '2025-12-01', TODAY)).toBe('2025년 12월')
  })

  it.each([
    ['2027-02', 4, '2027-02-01', '2027-02-28'], // 월요일에 시작하는 28일
    ['2026-12', 5, '2026-11-30', '2027-01-03'],
    ['2028-02', 5, '2028-01-31', '2028-03-05'], // 윤년 29일
    ['2026-08', 6, '2026-07-27', '2026-09-06'],
  ])('AC-14907.4: %s 달력은 월~일 %i줄이다', (month, rows, first, last) => {
    const weeks = calendarWeeks(month)
    expect(weeks).toHaveLength(rows)
    expect(weeks.every((week) => week.length === 7 && weekdayOf(week[0]) === 1)).toBe(true)
    expect([weeks[0][0], weeks.at(-1)![6]]).toEqual([first, last])
    expect(weeks.flat()).toEqual(eachDay({ from: first, to: last }))
  })

  it('AC-14907.5: 읽은 달에서 빠진 날은 0이고 읽지 않은 달은 모름(null)이다', () => {
    const months = book(['2026-12', [day('2026-12-15', 12, 7, 5, 2)]])
    expect(countOf(months, '2026-12-15')).toEqual(day('2026-12-15', 12, 7, 5, 2))
    expect(countOf(months, '2026-12-16')).toEqual(day('2026-12-16', 0))
    expect(countOf(months, '2026-11-30')).toBeNull()
  })

  it('AC-14907.4: 한 주 · 한 달은 날마다 센 수를 더한다(쉬는 날의 예정도 더한다)', () => {
    const months = book(['2026-12', [day('2026-12-14', 23, 9, 1, 1), day('2026-12-19', 5, 3, 2, 0), day('2026-12-20', 1, 1), day('2026-12-21', 99)]])
    expect(sumOf(months, spanOf('week', '2026-12-14'))).toEqual({ visit: 29, inject: 13, therapy: 3, due: 1, came: 0, missed: 0 })
    expect(sumOf(months, spanOf('month', '2026-12-01'))?.visit).toBe(128)
  })

  it('AC-14907.5: 두 달에 걸친 주는 두 달을 다 읽어야 센다', () => {
    const week = spanOf('week', '2026-12-28')
    const december: [string, DayExpect[]] = ['2026-12', [day('2026-12-28', 4, 3)]]
    expect(sumOf(book(december), week)).toBeNull()
    expect(sumOf(book(december, ['2027-01', [day('2027-01-02', 2, 1)]]), week)).toEqual({ visit: 6, inject: 4, therapy: 0, due: 0, came: 0, missed: 0 })
  })

  it('AC-14907.5: 읽을 달은 보는 쪽 · 달력 · 비교할 쪽 차례이고 겹치지 않는다', () => {
    expect(monthsOf(startPick('day', TODAY))).toEqual(['2026-12'])
    expect(monthsOf(startPick('month', TODAY))).toEqual(['2026-12', '2026-11'])
    expect(monthsOf(turnCal(startPick('month', TODAY), '2026-10'))).toEqual(['2026-12', '2026-10', '2026-11'])
    const cross = pickA(startPick('week', TODAY), '2026-12-28', TODAY)
    expect(monthsOf(cross)).toEqual(['2026-12', '2027-01'])
    expect(monthsOf(pickRel(cross, 'year', TODAY))).toEqual(['2026-12', '2027-01', '2025-12', '2026-01'])
  })

  it('AC-14907.4: 차이는 ▲ ▼ 같음이다', () => {
    expect(deltaText(22, 19)).toBe('▲ 3')
    expect(deltaText(19, 29)).toBe('▼ 10')
    expect(deltaText(7, 7)).toBe('같음')
    expect(deltaText(1500, 100)).toBe('▲ 1,400')
  })

  it('AC-14907.4: 하루 견줌은 오실 분 · 진료 · 주사 세 줄이다', () => {
    const months = book(['2026-12', [day('2026-12-15', 12, 7, 5), day('2026-12-08', 17, 12)]])
    expect(pairRows(startPick('day', TODAY), months)).toEqual([
      { name: '오실 분', sub: '', a: { visit: 12, inject: 7 }, b: { visit: 17, inject: 12 } },
      { name: '진료', sub: '', a: { visit: 12, inject: 0 }, b: { visit: 17, inject: 0 } },
      { name: '주사', sub: '', a: { visit: 0, inject: 7 }, b: { visit: 0, inject: 12 } },
    ])
  })

  it('AC-14907.4: 한 주 견줌은 월~토 여섯 줄이고 공휴일은 쉬는 날이다', () => {
    const pick = pickA(startPick('week', TODAY), '2026-12-21', TODAY)
    const rows = pairRows(pick, book(['2026-12', [day('2026-12-21', 9, 6), day('2026-12-14', 23, 9)]]))
    expect(rows.map((row) => row.name)).toEqual(['월요일', '화요일', '수요일', '목요일', '금요일', '토요일'])
    expect(rows[0]).toEqual({ name: '월요일', sub: '12/21 · 12/14', a: { visit: 9, inject: 6 }, b: { visit: 23, inject: 9 } })
    expect(rows[4]).toEqual({ name: '금요일', sub: '12/25 · 12/18', a: 'rest', b: { visit: 0, inject: 0 } })
  })

  it('AC-14907.4: 쉬는 날인데 예정이 있으면 수를 보인다(일요일 줄도 생긴다)', () => {
    const pick = pickA(startPick('week', TODAY), '2026-12-21', TODAY)
    const rows = pairRows(pick, book(['2026-12', [day('2026-12-25', 2, 1), day('2026-12-27', 0, 3)]]))
    expect(rows[4].a).toEqual({ visit: 2, inject: 1 })
    expect(rows[6]).toEqual({ name: '일요일', sub: '12/27 · 12/20', a: { visit: 0, inject: 3 }, b: 'rest' })
  })

  it('AC-14907.4: 한 달 견줌은 일주일씩 다섯 줄이고 마지막은 29일~끝이다', () => {
    const months = book(
      ['2026-12', [day('2026-12-01', 1), day('2026-12-07', 2), day('2026-12-08', 4), day('2026-12-29', 8), day('2026-12-31', 16)]],
      ['2026-11', [day('2026-11-28', 32), day('2026-11-30', 64)]],
    )
    const rows = pairRows(startPick('month', TODAY), months)
    expect(rows.map((row) => row.name)).toEqual(['1일~7일', '8일~14일', '15일~21일', '22일~28일', '29일~끝'])
    const visits = (value: (typeof rows)[number]['a']) => (value !== null && typeof value === 'object' ? value.visit : value)
    expect(rows.map((row) => visits(row.a))).toEqual([3, 4, 0, 0, 24])
    expect(rows.map((row) => visits(row.b))).toEqual([0, 0, 0, 32, 64])
  })

  it('AC-14907.4: 28일뿐인 달은 29일 뒤가 없다(둘 다 없으면 줄을 뺀다)', () => {
    const months = book(['2027-02', []], ['2027-01', [day('2027-01-29', 5)]], ['2026-02', []])
    const pick = pickA(startPick('month', TODAY), '2027-02-01', TODAY)
    expect(pairRows(pick, months).at(-1)).toEqual({ name: '29일~끝', sub: '', a: 'none', b: { visit: 5, inject: 0 } })
    expect(pairRows(pickRel(pick, 'year', TODAY), months)).toHaveLength(4)
  })

  it('AC-14907.5: 아직 읽지 않은 쪽은 0이 아니라 모름(null)이다', () => {
    const rows = pairRows(startPick('month', TODAY), book(['2026-12', [day('2026-12-01', 1)]]))
    expect(rows[0]).toMatchObject({ a: { visit: 1, inject: 0 }, b: null })
    expect(pairRows(startPick('day', TODAY), new Map()).every((row) => row.a === null && row.b === null)).toBe(true)
  })
})

describe('AC-14907.6 명단으로 열 기간', () => {
  it('AC-14907.6: 오늘부터 끝까지이고, 다 지난 기간이면 없다', () => {
    expect(listRange(spanOf('day', '2026-12-15'), TODAY)).toEqual({ from: '2026-12-15', to: '2026-12-15' })
    expect(listRange(spanOf('day', TODAY), TODAY)).toEqual({ from: TODAY, to: TODAY })
    expect(listRange(spanOf('month', '2026-12-01'), TODAY)).toEqual({ from: TODAY, to: '2026-12-31' })
    expect(listRange(spanOf('week', '2026-12-07'), TODAY)).toBeNull()
  })
})

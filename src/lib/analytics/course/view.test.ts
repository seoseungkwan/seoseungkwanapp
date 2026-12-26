import { describe, expect, it } from 'vitest'
import type { CourseBody, CourseDx } from '@/types/course'
import { courseBodyOf } from './check'
import { courseFacts, courseTable, dropRows, familyOf, newerSpan, perHundred, tableCopy, topDx, topOf } from './view'

// 저장된 합계 → 화면 글(spec dx-course REQ-21804 ~ REQ-21806). 숫자는 지어낸 값이다

const twelve = (list: number[]) => [...list, ...Array.from({ length: 12 - list.length }, () => 0)]
const dx = (over: Partial<CourseDx> = {}): CourseDx => ({
  code: 'M75',
  n: 100,
  visits: [20, 10, 15, 15, 10, 10, 5, 5, 5, 3, 1, 1],
  weeks: twelve([25, 10, 10, 10, 15, 10, 10, 10]),
  gap: 4,
  rx: [
    { id: 'inj', people: 61, days: 2 },
    { id: 'pt', people: 50, days: 4 },
    { id: 'gone', people: 3, days: 1 },
  ],
  ...over,
})
const NAMES = { inj: '주사', pt: '물리치료' }

describe('환자분 화면 숫자', () => {
  it('AC-21804.2: 보통 몇 번 · 절반 · 언제까지 · 다섯 나눔 · 치료(이름을 아는 것만 여섯까지)', () => {
    const facts = courseFacts(dx(), NAMES)
    expect(facts).toMatchObject({ n: 100, usual: 4, half: { from: 2, to: 6, people: 60 }, lastWeek: 4, gap: 4 })
    expect(facts.bands).toEqual([
      { name: '1번', people: 20 },
      { name: '2~3번', people: 25 },
      { name: '4~6번', people: 35 },
      { name: '7~10번', people: 18 },
      { name: '11번 이상', people: 2 },
    ])
    expect(facts.rx).toEqual([
      { id: 'inj', name: '주사', people: 61, days: 2 },
      { id: 'pt', name: '물리치료', people: 50, days: 4 },
    ])
    const many = Array.from({ length: 9 }, (_, i) => ({ id: `g${i}`, people: 90 - i, days: 1 }))
    expect(courseFacts(dx({ rx: many }), Object.fromEntries(many.map(({ id }) => [id, id]))).rx).toHaveLength(6)
  })
  it('AC-21804.6: 100명 중 몇 명은 버린 수이고, 1이 안 되면 그렇게 적는다', () => {
    expect(perHundred(2, 3)).toBe('100명 중 66명')
    expect(perHundred(29, 100)).toBe('100명 중 29명')
    expect(perHundred(1, 300)).toBe('100명 중 1명이 안 돼요')
    expect(perHundred(0, 300)).toBe('없어요')
    expect(perHundred(300, 300)).toBe('100명 중 100명')
  })
})

describe('어디서 끊기나', () => {
  it('AC-21805.1: n번째까지 오신 분과 그 뒤 안 오신 분, 20명 이상 온 줄 가운데 가장 높은 줄에 표시', () => {
    expect(dropRows(dx())).toEqual([
      { nth: 1, came: 100, gone: 20, most: false },
      { nth: 2, came: 80, gone: 10, most: false },
      { nth: 3, came: 70, gone: 15, most: false },
      { nth: 4, came: 55, gone: 15, most: false },
      { nth: 5, came: 40, gone: 10, most: false },
      { nth: 6, came: 30, gone: 10, most: true }, // 1/3
    ])
    // 20명이 안 되는 줄은 비율이 높아도 표시하지 않고, 같으면 모두 표시한다. 아무도 안 온 줄은 없다
    expect(dropRows(dx({ n: 40, visits: [10, 0, 20, 10] })).map(({ nth, came, most }) => [nth, came, most])).toEqual([
      [1, 40, false],
      [2, 30, false],
      [3, 30, true],
      [4, 10, false],
    ])
    expect(dropRows(dx({ n: 80, visits: [40, 20, 0, 1, 19] })).map(({ most }) => most)).toEqual([true, true, false, false, false])
    expect(dropRows(dx({ n: 80, visits: [20, 15, 0, 0, 0, 0, 45] })).map(({ most }) => most)).toEqual([true, true, false, false, false, false])
  })
})

describe('한 표 · 고르기', () => {
  const body: CourseBody = {
    v: 1,
    span: { from: '2025-10-01', to: '2026-09-30' },
    names: { ...NAMES, gone: '셋째 묶음' },
    dx: [dx(), dx({ code: 'M54', n: 60, visits: [60], weeks: twelve([60]), gap: null, rx: [] }), dx({ code: 'M750', n: 45, visits: [45], weeks: twelve([45]), gap: null, rx: [] }), dx({ code: 'M751', n: 30, visits: [30], weeks: twelve([30]), gap: null, rx: [] })],
  }
  it('AC-21806.1: 앞 세 자리만 많은 차례로, 치료는 둘까지', () => {
    expect(courseTable(body)).toEqual([
      { code: 'M75', n: 100, usual: 4, once: 20, gap: 4, lastWeek: 4, rx: ['주사', '물리치료'] },
      { code: 'M54', n: 60, usual: 1, once: 60, gap: null, lastWeek: 1, rx: [] },
    ])
  })
  it('AC-21806.2: 네 자리 상병은 앞 세 자리 아래에 모인다', () => {
    expect(familyOf(body, 'M751').map(({ code }) => code)).toEqual(['M75', 'M750', 'M751'])
    expect(familyOf(body, 'M54').map(({ code }) => code)).toEqual(['M54'])
  })
  it('AC-21806.1, AC-21806.2: 앞 세 자리로는 20명이 안 되는 네 자리 상병은 네 자리 그대로 표와 목록에 나온다', () => {
    const [m75, m54] = body.dx
    const only = { ...body, dx: [m75!, { ...m54!, code: 'S134' }, { ...m54!, code: 'M750', n: 60 }] }
    expect(topDx(only).map(({ code }) => code)).toEqual(['M75', 'S134'])
    expect(courseTable(only).map(({ code }) => code)).toEqual(['M75', 'S134'])
    expect([topOf(only, 'M750'), topOf(only, 'S134'), topOf(only, 'M75')]).toEqual(['M75', 'S134', 'M75'])
  })
  it('AC-21806.3: 엑셀에 붙는 글', () => {
    expect(tableCopy(courseTable(body), (code) => (code === 'M75' ? '어깨 병변' : ''))).toBe(
      ['상병\t이름\t새로 오신 분\t보통 몇 번\t한 번만 오신 비율(%)\t두 번째까지(일)\t보통 몇 주째까지\t많이 받은 처방', 'M75\t어깨 병변\t100\t4\t20.0\t4\t4\t주사 · 물리치료', 'M54\t\t60\t1\t100.0\t\t1\t'].join('\n'),
    )
  })
  it('AC-21803.5: 더 새 달까지 셀 수 있으면 그 끝 달', () => {
    expect(newerSpan(body.span, '2026-12-26')).toBeNull()
    expect(newerSpan(body.span, '2027-01-22')).toBe('2026-10')
    expect(newerSpan(body.span, '2027-01-21')).toBeNull()
  })
  it('AC-21803.6: 읽은 몸은 합이 맞고 정해진 열쇠만 있을 때만 받는다', () => {
    expect(courseBodyOf(structuredClone(body))).toEqual(body)
    const bad = (change: (copy: Record<string, never> & CourseBody) => void) => {
      const copy = structuredClone(body) as never as Record<string, never> & CourseBody
      change(copy)
      return courseBodyOf(copy)
    }
    expect(bad((b) => void (b.dx[0]!.n = 99))).toBeNull()
    expect(bad((b) => void (b.dx[0]!.weeks[0] = 1))).toBeNull()
    expect(bad((b) => void b.dx[0]!.weeks.pop())).toBeNull()
    expect(bad((b) => void (b.dx[0]!.rx[0]!.people = 101))).toBeNull()
    expect(bad((b) => void (b.dx[0]!.code = '12345678'))).toBeNull()
    expect(bad((b) => void (b.dx[1]!.code = 'M75'))).toBeNull()
    expect(bad((b) => void (b.dx[0]!.gap = 84))).toBeNull()
    expect(bad((b) => void ((b as { v: number }).v = 2))).toBeNull()
    expect(bad((b) => void (b.span.to = '2026-09-31'))).toBeNull()
    expect(bad((b) => void ((b.dx[0] as unknown as Record<string, unknown>).chart = '1'))).toBeNull()
    expect(bad((b) => void (b.names.inj = '010-1234-5678'))).toBeNull()
    // AC-21803.8: 이름이 없는 묶음 줄
    expect(bad((b) => void delete (b.names as Record<string, string>)[b.dx[0]!.rx[0]!.id])).toBeNull()
    expect([null, [], 'x', {}].map(courseBodyOf)).toEqual([null, null, null, null])
  })
})

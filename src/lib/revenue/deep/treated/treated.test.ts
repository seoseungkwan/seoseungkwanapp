import { describe, expect, it } from 'vitest'
import { eachDay, monthRange } from '@/lib/analytics/dates'
import type { FollowUp } from '@/types/analysis'
import type { MonthPayload, MonthSections } from '@/types/payload'
import type { RevenueDayCounts, SavedRevenueDay } from '@/types/revenue'
import { makeDaily } from '../daily/book'
import { madeCounts, madeDaily } from '../daily/fixture'
import { toDeepDays } from '../days'
import { closedRow, madeRow, madeYears } from '../fixture'
import { madeSaved } from '../rx/fixture'
import { makeWho } from '../who/book'
import { madeMonths } from '../who/fixture'
import { codeItems, figuresOf, makeTreated, monthIn, pairOf, staleMonths, treatedShown, treatedSpan, treatedView, type TreatedItem } from './book'
import { madeGiven, madePayloads } from './fixture'
import { gridTsv, treatedGrid } from './grid'
import { freshTsv, freshView, peopleTsv, peopleView } from './people'
import { reasonsTsv, reasonView } from './reasons'
import { talkTreated } from './talk'

// 치료받은 분 셈(specs/stats-deep-people TASK-1). 숫자 · 처방 · 묶음은 모두 지어낸 값이다

// ── 손으로 센 작은 예: 달마다 하루(1일)만 진료하고 나머지는 쉰 날 ──
type Line = [patients: number, fresh: number, days: FollowUp]
type Small = { visits: number; people: number; fresh: number; rx: Record<string, Line>; groups?: Record<string, Line>; counts: Record<string, number>; savedAt?: string; dayCodes?: boolean; totals?: number }
const LAST = '2026-11-30'
const lineOf = ([patients, newPatients, followup]: Line) => ({ patients, newPatients, returning: patients - newPatients, followup })
const sections = (month: string, { visits, people }: Small): MonthSections => ({
  v: 1,
  month,
  partial: false,
  mix: { people, age: [], insurance: [], town: [] },
  hours: { openDays: [], weekdays: [visits], hours: [], unknown: 0 },
  doctors: [],
})
const payload = (month: string, { visits, fresh, rx, groups = {}, totals = visits }: Small): MonthPayload => ({
  schemaVersion: 2,
  quality: 'valid',
  month,
  partial: false,
  totals: { patients: totals, newPatients: fresh, returning: totals - fresh, unknown: 0 },
  rx: Object.entries(rx).map(([code, line]) => ({ code, name: code === 'DOSU' ? '도수' : ' ', type: '', ...lineOf(line) })),
  groups: Object.entries(groups).map(([id, line]) => ({ id, ...lineOf(line) })),
  revisit: { cohort: 0, within7: 0, within14: 0 },
  regions: [],
})
function book(months: Record<string, Small>, lastDay = LAST, extra: readonly RevenueDayCounts[] = []) {
  const first = Object.keys(months).sort()[0]!
  const sales = eachDay({ from: monthRange(first).from, to: lastDay }).map((day): SavedRevenueDay => {
    const one = day.endsWith('-01') ? months[day.slice(0, 7)] : undefined
    if (one === undefined) return { ...closedRow(day), dayCodes: true }
    return { ...madeRow(day, one.visits, one.fresh, { insurer: 1000, copay: 0, noncovered: 0, other: 0 }), dayCodes: one.dayCodes ?? true }
  })
  const list = Object.entries(months)
  const saved = list.map(([month, one]) => ({ month, savedAt: one.savedAt ?? '2026-12-10T00:00:00Z', sections: sections(month, one) }))
  const who = makeWho(toDeepDays(sales, []), lastDay, saved)
  const counts = list.filter(([, one]) => one.dayCodes ?? true).map(([month, one]): RevenueDayCounts => ({ day: `${month}-01`, counts: one.counts }))
  return makeTreated(
    who,
    list.map(([month, one]) => payload(month, one)),
    makeDaily(sales, treatedSpan(lastDay), counts, []),
    [...counts, ...extra],
  )
}
const DOSU: TreatedItem = { key: 'DOSU', name: '도수 (DOSU)', codes: ['DOSU'], group: null, plain: true }
const BOTH: TreatedItem = { key: 'g', name: '두 치료', codes: ['dosu', 'JUSA'], group: 'tboth', plain: true }
const LESS: TreatedItem = { key: 'l', name: '도수만', codes: ['DOSU'], group: 'tless', plain: false }

const NOV: Small = {
  visits: 200,
  people: 100,
  fresh: 20,
  rx: { DOSU: [10, 2, [4, 3, 2, 1]], JUSA: [30, 9, [30, 0, 0, 0]] },
  groups: { tboth: [35, 10, [28, 4, 2, 1]], tless: [8, 1, [8, 0, 0, 0]] },
  counts: { DOSU: 25, JUSA: 30 },
}
const YEAR_AGO: Small = {
  visits: 210,
  people: 120,
  fresh: 30,
  rx: { dosu: [20, 6, [10, 6, 4, 0]], JUSA: [12, 3, [12, 0, 0, 0]] },
  groups: { tboth: [30, 8, [20, 6, 4, 0]] },
  counts: { dosu: 40, JUSA: 12 },
}
const OCT: Small = { visits: 100, people: 80, fresh: 10, rx: { JUSA: [8, 0, [8, 0, 0, 0]] }, counts: { JUSA: 8 } }
const SMALL = book({ '2025-11': YEAR_AGO, '2026-10': OCT, '2026-11': NOV })
const VIEW = treatedView(SMALL, [DOSU, BOTH, LESS])
const YEAR = pairOf(SMALL, '2026-11', 'year')
const MONTH = pairOf(SMALL, '2026-11', 'month')
const near = (value: number | null, want: number) => expect(value).toBeCloseTo(want, 9)

describe('REQ-21402 비트와 맞는 숫자만', () => {
  it('AC-21402.1 끝난 달만, 새 달부터 25달까지이고 13달을 보인다. 쓸 수 없는 달은 [환자] 보기와 같은 꼬리표다', () => {
    expect(treatedSpan('2026-12-25')).toEqual({ first: '2024-11', end: '2026-11-30' })
    expect(treatedShown(SMALL).map(({ month }) => month)).toEqual(['2026-11', '2026-10', '2026-09', '2026-08', '2026-07', '2026-06', '2026-05', '2026-04', '2026-03', '2026-02', '2026-01', '2025-12', '2025-11'])
    expect(monthIn(SMALL, '2026-11')).toMatchObject({ state: 'ok', people: 100, fresh: 20 })
    expect(monthIn(SMALL, '2026-09')).toMatchObject({ state: 'none', people: null, fresh: null, counts: null })
    expect(monthIn(SMALL, '2024-11')).toBeNull()
    expect(book({ '2026-11': { ...NOV, savedAt: '2026-11-20T00:00:00Z' } }).months[0]).toMatchObject({ state: 'stale', people: null })
    // 두 번 읽는 사이에 새로 저장돼 처방 줄 쪽 접수 합이 다르면 그 달은 쓰지 않는다
    expect(book({ '2026-11': { ...NOV, totals: 199 } }).months[0]).toMatchObject({ state: 'stale', people: null, counts: null })
    expect(book({ '2026-11': NOV }, '2026-12-05').running).toBe('2026-12')
  })

  it('AC-21402.1 저장된 처방 줄이 없는 달은 저장 안 됨이다', () => {
    const who = { months: [{ month: '2026-11', state: 'ok' as const, sections: sections('2026-11', NOV), visits: 200, revenue: 1, doctors: null, oldDoctors: false }], running: null }
    expect(makeTreated(who, [], makeDaily([], treatedSpan(LAST), [], []), []).months[0]).toMatchObject({ state: 'none', people: null })
  })

  it('AC-21402.2 처방 하나는 그 처방 줄(대소문자를 안 가림), 줄이 없으면 0명이다', () => {
    expect(figuresOf(monthIn(SMALL, '2026-11'), DOSU)).toMatchObject({ people: 10, fresh: 2, days: [4, 3, 2, 1] })
    expect(figuresOf(monthIn(SMALL, '2025-11'), DOSU)).toMatchObject({ people: 20, fresh: 6, count: 40 })
    expect(figuresOf(monthIn(SMALL, '2026-10'), DOSU)).toMatchObject({ people: 0, fresh: 0, count: 0, each: null, again: null })
    expect(figuresOf(monthIn(SMALL, '2026-09'), DOSU)).toEqual({ people: null, fresh: null, days: null, count: null, per100: null, fresh100: null, each: null, again: null })
    expect(figuresOf(null, DOSU).people).toBeNull()
  })

  it('AC-21402.2 대소문자만 다른 두 줄이 있으면 사람을 더할 수 없어 모름이다', () => {
    const twin = book({ '2026-11': { ...NOV, rx: { DOSU: [10, 2, [10, 0, 0, 0]], dosu: [3, 0, [3, 0, 0, 0]] }, counts: { DOSU: 13 } } })
    expect(figuresOf(twin.months[0]!, DOSU)).toMatchObject({ people: null, count: null })
  })

  it('AC-21402.2 묶음은 그 열쇠로 저장한 줄, 처방 하나뿐인 보통 묶음은 처방 줄, 받은 분이 없으면 0, 그 밖은 모름이다', () => {
    expect(figuresOf(monthIn(SMALL, '2026-11'), BOTH)).toMatchObject({ people: 35, count: 55 })
    expect(figuresOf(monthIn(SMALL, '2026-11'), { ...DOSU, key: 'one', group: 'tnever' }).people).toBe(10)
    // 10월에는 묶음 줄이 없고 주사를 받은 분은 있다 → 다시 불러와야 안다
    expect(figuresOf(monthIn(SMALL, '2026-10'), BOTH)).toMatchObject({ people: null, count: null, per100: null })
    expect(figuresOf(monthIn(SMALL, '2026-10'), LESS).people).toBe(0)
    expect(figuresOf(monthIn(SMALL, '2025-11'), LESS).people).toBeNull()
    // 10월은 두 치료(보통 묶음), 작년 11월은 도수만(빼는 처방이 있는 묶음)을 모른다
    expect(staleMonths(VIEW, YEAR.other)).toEqual({ months: 2, maybeZero: true })
    expect(staleMonths(treatedView(SMALL, [BOTH]), YEAR.other)).toEqual({ months: 1, maybeZero: false })
    expect(staleMonths(treatedView(SMALL, [DOSU]), null)).toEqual({ months: 0, maybeZero: false })
  })

  it('AC-21402.2 보이는 13달 밖의 견줄 달도 못 센 달에 든다(겹치면 한 번)', () => {
    const years = Object.fromEntries(['2025-10', '2025-11', '2026-10', '2026-11'].map((month) => [month, { ...NOV, groups: month < '2026' ? {} : NOV.groups! }]))
    const old = treatedView(book(years), [BOTH])
    const { other } = pairOf(old.book, '2026-10', 'year')
    expect(treatedShown(old.book).some(({ month }) => month === other!.month)).toBe(false)
    expect(figuresOf(other, BOTH).people).toBeNull()
    expect(staleMonths(old, other).months).toBe(2)
    expect(staleMonths(old, pairOf(old.book, '2026-11', 'year').other).months).toBe(1)
  })

  it('AC-21402.3 건수는 그 달 날마다 처방 건수의 합이고, 믿을 수 없으면 모름이다', () => {
    expect(figuresOf(monthIn(SMALL, '2026-11'), DOSU).count).toBe(25)
    const nov = (over: Partial<Small>) => figuresOf(book({ '2026-11': { ...NOV, ...over } }).months[0]!, DOSU)
    // 받은 날 수로 셀 수 있는 가장 적은 건수: 4 + 6 + 6 + 6 = 22
    expect(nov({ counts: { DOSU: 22 } }).count).toBe(22)
    expect(nov({ counts: { DOSU: 21 } })).toMatchObject({ people: 10, count: null, each: null })
    expect(nov({ dayCodes: false })).toMatchObject({ people: 10, count: null })
    expect(nov({ rx: {}, counts: { DOSU: 3 } })).toMatchObject({ people: 0, count: null })
    expect(figuresOf(monthIn(SMALL, '2026-11'), LESS)).toMatchObject({ people: 8, count: null, each: null, again: 0 })
  })

  it('AC-21402.3 진료가 없던 날에 적힌 처방도 그 달 건수에 든다', () => {
    const extra: RevenueDayCounts[] = [{ day: '2026-11-08', counts: { DOSU: 2 } }, { day: '2026-12-01', counts: { DOSU: 9 } }]
    expect(figuresOf(book({ '2026-11': NOV }, LAST, extra).months[0]!, DOSU).count).toBe(27)
  })

  it('AC-21402.3 묶음에 든 처방 하나라도 건수를 믿을 수 없으면(코드가 특이해 도우미가 합친 처방) 묶음 건수도 모름이다', () => {
    const line: Line = [35, 10, [28, 4, 2, 1]]
    const nov = (counts: Record<string, number>, rx = NOV.rx) => figuresOf(book({ '2026-11': { ...NOV, rx, groups: { tboth: line }, counts } }).months[0]!, BOTH)
    expect(nov({ DOSU: 60, JUSA: 30 })).toMatchObject({ people: 35, count: 90 })
    // 주사를 받은 분이 30분인데 주사 건수가 없다 → 60건은 적게 센 숫자다
    expect(nov({ DOSU: 60, _REST: 30 })).toMatchObject({ people: 35, count: null, each: null })
    expect(nov({ DOSU: 60, JUSA: 30 }, { DOSU: NOV.rx.DOSU! })).toMatchObject({ people: 35, count: null })
  })

  it('AC-21402.3 비율은 온 환자 · 신환 · 받은 분으로 나눈다', () => {
    const now = figuresOf(monthIn(SMALL, '2026-11'), DOSU)
    near(now.per100, 10)
    near(now.fresh100, 10)
    near(now.each, 2.5)
    near(now.again, 60)
    const none = book({ '2026-11': { ...NOV, fresh: 0, rx: { DOSU: [10, 0, [10, 0, 0, 0]] } } })
    expect(figuresOf(none.months[0]!, DOSU).fresh100).toBeNull()
  })

  it('AC-21402.2 처방 하나씩은 저장된 처방마다 한 줄이고 이름은 새 달 것, 없으면 코드다', () => {
    expect(codeItems(SMALL)).toEqual([DOSU, { key: 'JUSA', name: 'JUSA', codes: ['JUSA'], group: null, plain: true }])
  })

  it('AC-21404.1 줄은 보이는 달의 받은 분을 더해 많은 차례이고, 한 분도 없는 줄은 없다', () => {
    const items = [DOSU, BOTH, { ...DOSU, key: 'x', name: '안 쓰는 처방', codes: ['NOPE'] }]
    expect(treatedView(SMALL, items).items.map(({ key }) => key)).toEqual(['g', 'DOSU'])
  })
})

describe('REQ-21403 건수가 왜 달라졌나', () => {
  it('AC-21403.1 온 환자 수 · 받은 비율 · 한 분당 건수로 나누고 더하면 차이와 같다. 차이가 큰 차례다', () => {
    const { rows, more, apart } = reasonView(VIEW, YEAR)
    expect(more).toEqual([])
    expect(apart).toBe(1)
    expect(rows.map(({ key, from, to, diff }) => [key, from, to, diff])).toEqual([
      ['DOSU', 40, 25, -15],
      ['g', 52, 55, 3],
    ])
    for (const { parts, diff } of rows) expect(parts!.reduce((a, b) => a + b, 0)).toBe(diff)
    // 도수: 온 환자 120→100, 받은 비율 1/6→1/10, 한 분당 2→2.5.
    // 차례 여섯의 평균: 온 환자 −5.94 · 받은 비율 −16.44 · 한 분당 +7.38 → 1건 아래를 버리고 남는 −1건은 가장 큰 몫(받은 비율)에
    expect(rows[0]!.parts).toEqual([-5, -17, 7])
  })

  it('AC-21403.2 한쪽에 받은 분이 없으면 나누지 않고, 양쪽 다 0건이면 줄이 없다. 건수를 모르면 맨 아래에 비운다', () => {
    expect(MONTH.otherMonth).toBe('2026-10')
    expect(reasonView(VIEW, MONTH).rows).toEqual([
      { key: 'DOSU', name: '도수 (DOSU)', from: 0, to: 25, diff: 25, parts: null },
      { key: 'g', name: '두 치료', from: null, to: 55, diff: null, parts: null },
    ])
    const none = book({ '2026-10': OCT, '2026-11': { ...NOV, rx: { JUSA: NOV.rx.JUSA! }, counts: { JUSA: 30 } }, '2025-11': YEAR_AGO })
    expect(reasonView(treatedView(none, [DOSU]), pairOf(none, '2026-11', 'month')).rows).toEqual([])
  })

  it('AC-21403.1 몫은 분수 그대로 세어 1건이 옆 몫으로 넘어가지 않는다', () => {
    // 온 환자 1000 → 1000, 받은 분 1 → 7, 건수 1 → 14: 정확히 0 · 9 · 4건(소수로 세면 3.999…가 되어 0 · 10 · 3이 된다)
    const one = (people: number, count: number): Small => ({ visits: 1200, people: 1000, fresh: 10, rx: { DOSU: [people, 0, [people, 0, 0, 0]] }, counts: { DOSU: count } })
    const exact = book({ '2026-10': one(1, 1), '2026-11': one(7, 14) })
    expect(reasonView(treatedView(exact, [DOSU]), pairOf(exact, '2026-11', 'month')).rows[0]!.parts).toEqual([0, 9, 4])
    // 크기가 같은 몫이 둘이면 남는 건수는 앞의 몫에
    const less = book({ '2026-10': one(7, 14), '2026-11': one(1, 1) })
    expect(reasonView(treatedView(less, [DOSU]), pairOf(less, '2026-11', 'month')).rows[0]!.parts).toEqual([0, -9, -4])
  })

  it('AC-21403.2 처방을 모르는 날이 있어 건수를 몰라도 양쪽 다 받은 분이 없으면 줄이 없다', () => {
    const blind = book({ '2025-11': YEAR_AGO, '2026-10': { ...OCT, dayCodes: false }, '2026-11': { ...NOV, rx: { JUSA: NOV.rx.JUSA! }, counts: { JUSA: 30 } } })
    expect(reasonView(treatedView(blind, [DOSU]), pairOf(blind, '2026-11', 'month')).rows).toEqual([])
    expect(reasonView(treatedView(blind, [DOSU]), pairOf(blind, '2026-11', 'year')).rows).toMatchObject([{ from: 40, to: 0, diff: -40, parts: null }])
  })

  it('AC-21403.2 견줄 달을 쓸 수 없으면 그 달이 비어 있다', () => {
    expect(pairOf(SMALL, '2026-10', 'year')).toMatchObject({ otherMonth: '2025-10', other: null })
    expect(pairOf(SMALL, '2026-10', 'month')).toMatchObject({ otherMonth: '2026-09', other: { state: 'none' } })
  })

  it('AC-21408.2 표 글: 모르는 칸은 빈칸', () => {
    expect(reasonsTsv(reasonView(VIEW, YEAR), YEAR).split('\n')).toEqual([
      '치료\t2025-11 건수\t2026-11 건수\t차이\t온 환자 수\t받은 비율\t한 분당 건수',
      '도수 (DOSU)\t40\t25\t-15\t-5\t-17\t7',
      expect.stringMatching(/^두 치료\t52\t55\t3\t/),
    ])
    expect(reasonsTsv(reasonView(VIEW, MONTH), MONTH).split('\n').slice(1)).toEqual(['도수 (DOSU)\t0\t25\t25\t\t\t', '두 치료\t\t55\t\t\t\t'])
  })
})

describe('REQ-21404 · REQ-21405 받은 분과 신환', () => {
  it('AC-21404.1 맨 위는 온 환자이고 치료마다 받은 분 · 달라진 % · 100명 가운데 · 한 분당 건수가 견줄 때와 함께 나온다', () => {
    const people = peopleView(VIEW, YEAR)
    const { head, rows } = people
    expect(head).toMatchObject({ name: '온 환자', now: { people: 100, per100: null, each: null }, ago: { people: 120 }, rate: -16.6 })
    expect(rows.map(({ key, now, ago, rate }) => [key, now.people, ago.people, rate])).toEqual([
      ['g', 35, 30, 16.6],
      ['DOSU', 10, 20, -50],
      ['l', 8, null, null],
    ])
    near(rows[1]!.now.per100, 10)
    near(rows[1]!.ago.each, 2)
    expect(peopleTsv(people, YEAR).split('\n')).toEqual([
      '치료\t2026-11 받은 분\t2025-11 받은 분\t달라진 %\t2026-11 환자 100명 가운데\t2025-11 환자 100명 가운데\t2026-11 한 분당 건수\t2025-11 한 분당 건수',
      '온 환자\t100\t120\t-16.6\t\t\t\t',
      '두 치료\t35\t30\t16.6\t35.0\t25.0\t1.57\t1.73',
      '도수 (DOSU)\t10\t20\t-50.0\t10.0\t16.6\t2.50\t2.00',
      '도수만\t8\t\t\t8.0\t\t\t',
    ])
  })

  it('AC-21404.1 견줄 달을 쓸 수 없으면 그 칸만 비고, 볼 달에 0명인 치료는 줄이 없다', () => {
    const pair = pairOf(SMALL, '2026-10', 'month')
    const { head, rows } = peopleView(VIEW, pair)
    expect(head).toMatchObject({ now: { people: 80 }, ago: { people: null }, rate: null })
    // 도수 · 도수만은 10월에 0명, 두 치료는 묶음 줄이 없어 모름
    expect(rows.map(({ key, now }) => [key, now.people])).toEqual([['g', null]])
    expect(freshView(VIEW, pair).rows.map(({ key }) => key)).toEqual(['g'])
  })

  it('AC-21404.1 · AC-21405.1 견줄 달은 아는데 그 치료만 모르면, 볼 달에 0명이어도 줄을 숨기지 않는다', () => {
    const quit = book({ '2026-09': { ...OCT, rx: { DOSU: [5, 1, [5, 0, 0, 0]] }, counts: { DOSU: 5 } }, '2026-10': OCT })
    const [view, pair] = [treatedView(quit, [LESS]), pairOf(quit, '2026-10', 'month')]
    expect(peopleView(view, pair).rows).toMatchObject([{ key: 'l', now: { people: 0 }, ago: { people: null } }])
    expect(freshView(view, pair).rows).toMatchObject([{ key: 'l', now: 0, ago: null }])
  })

  it('AC-21405.1 맨 위는 신환이고 차이는 보이는 두 숫자의 차이다. 양쪽 다 없는 치료는 줄이 없다', () => {
    const fresh = freshView(VIEW, YEAR)
    expect(fresh.head).toMatchObject({ name: '신환', now: 20, ago: 30, per100: null, gap: null })
    // 도수 10.0 ← 20.0, 두 치료 50.0 ← 26.6(26.666…)
    expect(fresh.rows.map(({ key, now, ago, gap }) => [key, now, ago, gap])).toEqual([
      ['g', 10, 8, 23.4],
      ['DOSU', 2, 6, -10],
      ['l', 1, null, null],
    ])
    expect(freshTsv(fresh, YEAR).split('\n')).toEqual([
      '치료\t2026-11 받은 신환\t2025-11 받은 신환\t2026-11 신환 100명 가운데\t2025-11 신환 100명 가운데\t차이',
      '신환\t20\t30\t\t\t',
      '두 치료\t10\t8\t50.0\t26.6\t23.4',
      '도수 (DOSU)\t2\t6\t10.0\t20.0\t-10.0',
      '도수만\t1\t\t5.0\t\t',
    ])
    const none = book({ '2026-11': { ...NOV, rx: { DOSU: [10, 0, [10, 0, 0, 0]] } }, '2025-11': { ...YEAR_AGO, rx: { DOSU: [9, 0, [9, 0, 0, 0]] }, counts: { DOSU: 9 } } })
    expect(freshView(treatedView(none, [DOSU]), pairOf(none, '2026-11', 'year')).rows).toEqual([])
  })
})

describe('REQ-21407 성적표', () => {
  const dosu = (people: number, fresh = 0): Partial<Small> => ({ rx: { DOSU: [people, fresh, [people, 0, 0, 0]] }, counts: { DOSU: people } })
  const four = book({ '2026-08': { ...OCT, ...dosu(8) }, '2026-09': { ...OCT, ...dosu(10, 1) }, '2026-10': { ...OCT, ...dosu(9) }, '2026-11': NOV })
  const view = treatedView(four, [DOSU, LESS])

  it('AC-21407.1 치료마다 새 달부터 13달이고 [받은 분]에만 온 환자 줄이 있다', () => {
    const grid = treatedGrid(view, 'people')
    expect(grid.months).toHaveLength(4)
    expect(grid.head).toMatchObject({ name: '온 환자', values: [100, 80, 80, 80] })
    expect(grid.rows.map(({ key, values }) => [key, values])).toEqual([
      ['DOSU', [10, 9, 10, 8]],
      ['l', [8, null, null, null]],
    ])
    for (const measure of ['per100', 'fresh100', 'each', 'again'] as const) expect(treatedGrid(view, measure).head).toBeNull()
    expect(treatedGrid(view, 'fresh100').rows[0]!.values).toEqual([10, 0, 10, 0])
    expect(treatedGrid(view, 'again').rows[0]!.values).toEqual([60, 0, 0, 0])
    // 빼는 처방이 있는 묶음은 한 분당 건수를 셀 수 없어 줄이 없다
    expect(treatedGrid(view, 'each').rows.map(({ key }) => key)).toEqual(['DOSU'])
    expect(treatedGrid(VIEW, 'people').months).toHaveLength(13)
  })

  it('AC-21407.2 아는 달이 셋 이상일 때 화면에 같은 숫자로 보이는 최고 달을 모두 표시하고, 모두 같으면 없다', () => {
    expect(treatedGrid(view, 'people').rows.map(({ peaks }) => peaks)).toEqual([['2026-11', '2026-09'], []])
    expect(treatedGrid(view, 'people').head!.peaks).toEqual(['2026-11'])
    expect(treatedGrid(view, 'per100').rows[0]!.peaks).toEqual(['2026-09'])
    const flat = book(Object.fromEntries(['2026-09', '2026-10', '2026-11'].map((month) => [month, NOV])))
    expect(treatedGrid(treatedView(flat, [DOSU]), 'people').rows[0]!.peaks).toEqual([])
  })

  it('AC-21408.2 표 글: 달 이름에 꼬리표, 한 분당 건수는 둘째 자리', () => {
    const text = gridTsv(treatedGrid(treatedView(SMALL, [DOSU]), 'each')).split('\n')
    expect(text[0]!.split('\t').slice(0, 4)).toEqual(['치료', '2026-11', '2026-10', '2026-09 (저장 안 됨)'])
    expect(text[1]!.split('\t').slice(0, 4)).toEqual(['도수 (DOSU)', '2.50', '', ''])
    expect(gridTsv(treatedGrid(view, 'people')).split('\n')[1]).toBe('온 환자\t100\t80\t80\t80')
  })
})

describe('REQ-21408 보고할 내용', () => {
  it('AC-21408.1 다른 칸과 같은 숫자로 말한다', () => {
    expect(talkTreated(VIEW, DOSU, YEAR)).toEqual([
      '도수 (DOSU): 2026년 11월에 10분이 받았어요. 작년 같은 달 20분보다 50.0% 줄었어요.',
      '그 달 온 환자 100명 가운데 10.0명이에요. 작년 같은 달은 16.6명이에요.',
      '건수는 작년 같은 달 40건에서 25건으로 15건 줄었어요. 나눠 보면 온 환자 수 때문에 −5건, 받은 비율 때문에 −17건, 한 분당 건수 때문에 +7건이에요.',
      '받은 분은 그 달에 평균 2.50건씩 받았고, 두 번 이상 받은 분은 60.0%예요.',
      '신환으로 온 날 받은 분은 신환 100명 가운데 10.0명이에요. 작년 같은 달은 20.0명이에요.',
      '숫자를 아는 끝난 3달 가운데 받은 분이 가장 많은 달은 2025년 11월(20분)이에요.',
    ])
  })

  it('AC-21408.1 견줄 때가 0명이거나 모르면 견주지 않고, 셀 수 없는 문장은 없다', () => {
    expect(talkTreated(VIEW, DOSU, MONTH)).toEqual([
      '도수 (DOSU): 2026년 11월에 10분이 받았어요. 앞 달에는 받은 분이 없었어요.',
      '그 달 온 환자 100명 가운데 10.0명이에요.',
      '건수는 25건이에요. 앞 달에는 없었어요.',
      '받은 분은 그 달에 평균 2.50건씩 받았고, 두 번 이상 받은 분은 60.0%예요.',
      '신환으로 온 날 받은 분은 신환 100명 가운데 10.0명이에요. 앞 달은 0.0명이에요.',
      '숫자를 아는 끝난 3달 가운데 받은 분이 가장 많은 달은 2025년 11월(20분)이에요.',
    ])
    expect(talkTreated(VIEW, LESS, YEAR)).toEqual([
      '도수만: 2026년 11월에 8분이 받았어요.',
      '그 달 온 환자 100명 가운데 8.0명이에요.',
      '두 번 이상 받은 분은 0.0%예요.',
      '신환으로 온 날 받은 분은 신환 100명 가운데 5.0명이에요.',
    ])
    expect(talkTreated(VIEW, DOSU, pairOf(SMALL, '2026-10', 'month'))).toEqual(['도수 (DOSU): 2026년 10월에는 받은 분이 없어요.'])
    expect(talkTreated(VIEW, BOTH, pairOf(SMALL, '2026-10', 'month'))).toEqual([])
    expect(talkTreated(VIEW, DOSU, pairOf(SMALL, '2026-09', 'month'))).toEqual([])
  })

  it('AC-21408.1 그대로인 숫자는 같다고 말하고, 가장 많은 달을 견준 달 수와 함께 말한다', () => {
    const same = book({ '2025-11': NOV, '2026-09': { ...OCT, rx: { DOSU: [12, 0, [12, 0, 0, 0]] }, counts: { DOSU: 12 } }, '2026-11': NOV })
    const lines = talkTreated(treatedView(same, [DOSU]), DOSU, pairOf(same, '2026-11', 'year'))
    expect(lines[0]).toBe('도수 (DOSU): 2026년 11월에 10분이 받았어요. 작년 같은 달과 같아요.')
    expect(lines[2]).toBe('건수는 작년 같은 달과 같은 25건이에요.')
    expect(lines.at(-1)).toBe('숫자를 아는 끝난 3달 가운데 받은 분이 가장 많은 달은 2026년 9월(12분)이에요.')
  })
})

describe('25달 지어낸 자료', () => {
  const YEARS = madeYears()
  const CODES = madeDaily(YEARS)
  const DEFS = [{ id: 'tdosu', codes: ['MT030', 'MT060'] }]
  const who = makeWho(toDeepDays(madeSaved(YEARS), []), '2026-12-24', madeMonths(YEARS))
  const big = makeTreated(who, madePayloads(YEARS, madeGiven(YEARS, CODES), DEFS), makeDaily(madeSaved(YEARS), treatedSpan('2026-12-24'), madeCounts(CODES), []), madeCounts(CODES))

  it('AC-21402.1 달마다 온 환자 · 신환이 하루 숫자와 맞고 모두 쓸 수 있다', () => {
    expect(big.months).toHaveLength(24)
    expect(big.months.every(({ state, counts }) => state === 'ok' && counts !== null)).toBe(true)
  })

  it('AC-21408.2 화면에는 열다섯 줄까지, 표 글에는 모두 들어간다', () => {
    const view = treatedView(big, codeItems(big))
    const pair = pairOf(big, '2026-11', 'year')
    const people = peopleView(view, pair)
    expect(people.rows).toHaveLength(15)
    expect(people.more.length).toBeGreaterThan(2)
    expect(peopleTsv(people, pair).split('\n')).toHaveLength(2 + people.rows.length + people.more.length)
    const reasons = reasonView(view, pair)
    expect(reasonsTsv(reasons, pair).split('\n')).toHaveLength(1 + reasons.rows.length + reasons.more.length)
  })
})

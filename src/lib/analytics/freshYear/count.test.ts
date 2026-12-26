import { describe, expect, it } from 'vitest'
import { addDays, addMonths, diffDays, eachDay, monthOf, monthRange } from '@/lib/analytics/dates'
import { groupMatches } from '@/lib/analytics/groupMatch'
import type { RxGroupDef } from '@/types/analysis'
import type { YearTotals } from '@/types/freshYear'
import { yearBodyOf } from './check'
import { createYearBook, MIN_FIRST, type YearPiece } from './count'
import { BANDS, passed, STEPS, yearParts, yearSpan } from './span'

// 신환 1년 셈(spec fresh-year REQ-21902). 사람 · 날 · 금액은 모두 지어낸 값이다

const SPAN = { from: '2024-12', to: '2026-11' }
const ymd = (day: string) => day.replaceAll('-', '')
const GROUPS: RxGroupDef[] = [
  { id: 'pt', codes: ['MM010'] },
  { id: 'inj', codes: ['KK061', 'KK062'], out: ['MM010'] },
]
type Visit = { who: string; day: string; fresh?: boolean; codes?: string[]; pay?: number }
/** 도우미 답의 세 줄 모양 그대로. pay는 날마다 한 줄(0원 줄은 없다) */
const pieceOf = (visits: readonly Visit[]): YearPiece => ({
  patientDays: visits.map(({ who, day, fresh }) => [who, ymd(day), 1, null, 0, fresh ? 1 : 0]),
  rows: visits.flatMap(({ who, day, codes = [] }) => codes.map((code): [string, string, string, null] => [who, ymd(day), code, null])),
  pays: visits.flatMap(({ who, day, pay = 0 }): [string, string, number][] => (pay === 0 ? [] : [[who, ymd(day), pay]])),
})
const whole = (visits: readonly Visit[], groups = GROUPS): YearTotals => {
  const book = createYearBook(SPAN, groups)
  book.add(pieceOf(visits))
  return book.finish()
}
const inParts = (visits: readonly Visit[]): YearTotals => {
  const book = createYearBook(SPAN, GROUPS)
  for (const { from, to } of yearParts(SPAN)) book.add(pieceOf(visits.filter(({ day }) => day >= from && day <= to)))
  return book.finish()
}
const month = (totals: YearTotals, key: string) => totals.months.find((one) => one.month === key)!
const people = (n: number, one: (who: string, i: number) => Visit[]) => Array.from({ length: n }, (_, i) => one(`c${i}`, i)).flat()

describe('셀 기간', () => {
  it('AC-21902.1: 어제까지 다 끝난 가장 늦은 달까지의 스물네 달이다', () => {
    expect(yearSpan('2026-12-26')).toEqual(SPAN)
    expect(yearSpan('2026-12-30')).toEqual(SPAN)
    expect(yearSpan('2026-12-31')).toEqual({ from: '2025-01', to: '2026-12' })
    expect(yearSpan('2027-01-01')).toEqual({ from: '2025-01', to: '2026-12' })
  })
  it('AC-21902.8: 여섯 달씩 네 조각이고 빈틈도 겹침도 없다', () => {
    const parts = yearParts(SPAN)
    expect(parts).toEqual([
      { from: '2024-12-01', to: '2025-05-31' },
      { from: '2025-06-01', to: '2025-11-30' },
      { from: '2025-12-01', to: '2026-05-31' },
      { from: '2026-06-01', to: '2026-11-30' },
    ])
  })
  it('AC-21902.3: 말일에 온 분까지 그만큼 지난 달만 센다. 앞 열두 달은 언제나 365일이 지났다', () => {
    expect(STEPS).toEqual([1, 30, 90, 180, 365])
    expect(STEPS.map((step) => passed('2026-11', step, SPAN.to))).toEqual([true, false, false, false, false])
    expect(STEPS.map((step) => passed('2026-10', step, SPAN.to))).toEqual([true, true, false, false, false])
    expect(STEPS.map((step) => passed('2026-08', step, SPAN.to))).toEqual([true, true, true, false, false])
    expect(STEPS.map((step) => passed('2026-01', step, SPAN.to))).toEqual([true, true, true, true, false])
    for (let end = '2026-01'; end < '2031-01'; end = addMonths(end, 1)) {
      expect(passed(addMonths(end, -12), 365, end)).toBe(true)
      expect(passed(addMonths(end, -11), 365, end)).toBe(false)
    }
  })
})

describe('처음 온 달마다', () => {
  it('AC-21902.2: 그 달에 신환 표시가 있는 서로 다른 분이고, 표시가 두 달에 있으면 두 달 모두 센다. 같은 달 두 번이면 첫날부터 한 번이다', () => {
    const totals = whole([
      { who: 'a', day: '2025-01-10', fresh: true, pay: 100 },
      { who: 'a', day: '2025-01-20', fresh: true, pay: 10 },
      { who: 'a', day: '2025-06-01', fresh: true, pay: 1 },
      { who: ' b ', day: '2025-01-05', fresh: true, pay: 1000 },
      { who: 'b', day: '2025-01-06', pay: 5000 },
      { who: 'z', day: '2025-01-07', pay: 9_000_000 },
    ])
    expect(month(totals, '2025-01')).toEqual({ month: '2025-01', n: 2, sums: [1100, 6110, 6110, 6111, 6111], days: [2, 4, 4, 5, 5], once: 0 })
    expect(month(totals, '2025-06')).toMatchObject({ n: 1, sums: [1, 1, 1, 1, 1], once: 1 })
    expect(month(totals, '2025-02')).toEqual({ month: '2025-02', n: 0, sums: [0, 0, 0, 0, 0], days: [0, 0, 0, 0, 0], once: 0 })
    expect(totals.months.map((one) => one.month)).toEqual(Array.from({ length: 24 }, (_, i) => addMonths('2024-12', i)))
  })
  it('AC-21902.3: 처음 온 날이 하루째다. 30일째까지 들고 31일째는 안 든다. 처음 온 날 앞의 수납은 세지 않는다', () => {
    const start = '2025-01-15'
    const at = (n: number, pay: number): Visit => ({ who: 'a', day: addDays(start, n - 1), pay, fresh: n === 1 })
    const totals = whole([{ who: 'a', day: '2025-01-14', pay: 7_000_000 }, at(1, 1), at(30, 10), at(31, 100), at(90, 1000), at(91, 10_000), at(180, 100_000), at(181, 1_000_000), at(365, 10_000_000), at(366, 100_000_000)])
    expect(month(totals, '2025-01')).toMatchObject({ sums: [1, 11, 1111, 111_111, 11_111_111], days: [1, 2, 4, 6, 8], once: 0 })
  })
  it('AC-21902.3: 아직 그만큼 안 지난 칸은 0이 아니라 빈칸이다', () => {
    const totals = whole([{ who: 'a', day: '2026-10-02', fresh: true, pay: 50 }])
    expect(month(totals, '2026-10')).toEqual({ month: '2026-10', n: 1, sums: [50, 50, null, null, null], days: [1, 1, null, null, null], once: null })
    expect(month(totals, '2025-12')).toMatchObject({ n: 0, sums: [0, 0, 0, 0, null], once: null })
  })
  it('AC-21902.4: 1년 매출 크기마다 분 수를 센다. 경계 값은 위 칸이고, 1년이 안 지난 신환은 안 센다', () => {
    expect(BANDS.map(({ name }) => name)).toEqual(['5만 원 미만', '5만 ~ 10만 원', '10만 ~ 30만 원', '30만 ~ 50만 원', '50만 ~ 100만 원', '100만 원 이상'])
    const pays = [0, -500, 49_999, 50_000, 99_999, 100_000, 299_999, 300_000, 499_999, 500_000, 999_999, 1_000_000]
    const visits = pays.map((pay, i): Visit => ({ who: `p${i}`, day: '2025-11-30', fresh: true, pay }))
    expect(whole([...visits, { who: 'late', day: '2025-12-01', fresh: true, pay: 100 }]).bands).toEqual([3, 2, 2, 2, 2, 1])
  })
})

describe('처음 온 날 받은 치료마다', () => {
  it('AC-21902.5: 처음 온 날 처방으로만 묶음을 정하고, 한 분이 여러 묶음에 들 수 있다. 어디에도 안 맞으면 따로 센다', () => {
    const groups: RxGroupDef[] = [...GROUPS, { id: 'xray', codes: ['G1'] }]
    const totals = whole(
      [
        ...people(20, (who) => [{ who, day: '2025-03-03', fresh: true, codes: ['mm010', 'KK061', 'G1'], pay: 100 }, { who, day: '2025-03-10', codes: ['KK061'], pay: 11 }]),
        ...people(25, (who) => [{ who: `n${who}`, day: '2025-04-01', fresh: true, codes: ['AA154'], pay: 5 }, { who: `n${who}`, day: '2026-03-31', codes: ['MM010'], pay: 6 }]),
        // 스무 명이 안 되는 치료
        ...people(19, (who) => [{ who: `i${who}`, day: '2025-05-02', fresh: true, codes: ['KK062'], pay: 1 }]),
        // 아직 1년이 안 지난 신환은 안 센다
        ...people(40, (who) => [{ who: `l${who}`, day: '2025-12-01', fresh: true, codes: ['MM010'], pay: 1 }]),
      ],
      groups,
    )
    expect(MIN_FIRST).toBe(20)
    expect(totals.first).toEqual([
      { id: 'pt', n: 20, sum: 2220, days: 40, once: 0 },
      { id: 'xray', n: 20, sum: 2220, days: 40, once: 0 },
      { id: null, n: 25, sum: 275, days: 50, once: 0 },
    ])
  })
  it('AC-21902.5: 처방이 하나도 없는 신환도 묶음에 든 처방 없음이다. 하루만 온 분을 센다', () => {
    const visits = people(21, (who, i) => [{ who, day: '2025-03-03', fresh: true, pay: 10 }, ...(i < 4 ? [{ who, day: '2025-03-04' }] : [])])
    expect(whole(visits).first).toEqual([{ id: null, n: 21, sum: 210, days: 25, once: 17 }])
  })
})

describe('매출은 누구에게서', () => {
  it('AC-21902.6: 그 달 신환 · 앞 열한 달 신환 · 그 밖의 분으로 나누고 더하면 그 달 수납의 합이다', () => {
    const totals = whole([
      { who: 'now', day: '2025-12-20', fresh: true, pay: 100 },
      { who: 'now', day: '2025-12-01', pay: 1 }, // 신환 표시 앞의 수납도 그 달 신환이다
      { who: 'edge', day: '2025-01-01', fresh: true },
      { who: 'edge', day: '2025-12-31', pay: 20 },
      { who: 'far', day: '2024-12-31', fresh: true },
      { who: 'far', day: '2025-12-31', pay: 3 },
      { who: 'old', day: '2025-12-31', pay: 4 },
      { who: 'old', day: '2026-01-02', pay: -4 },
      { who: 'both', day: '2025-03-01', fresh: true },
      { who: 'both', day: '2026-02-01', fresh: true, pay: 7 },
    ])
    expect(totals.shares).toHaveLength(12)
    expect(totals.shares.slice(0, 3)).toEqual([
      { month: '2025-12', people: [1, 1, 2], sums: [101, 20, 7] },
      { month: '2026-01', people: [0, 0, 1], sums: [0, 0, -4] },
      { month: '2026-02', people: [1, 0, 0], sums: [7, 0, 0] },
    ])
  })
  it('AC-21902.7: 최근 열두 달 매출이 0원보다 큰 분을 많은 차례로 세워 위 1 · 5 · 10 · 20 · 50%를 더한다. 5명이 안 되면 없다', () => {
    const totals = whole([
      ...Array.from({ length: 109 }, (_, i): Visit => ({ who: `t${i}`, day: '2026-03-03', pay: i + 1 })),
      { who: 'minus', day: '2026-03-03', pay: -50 },
      { who: 'before', day: '2025-11-30', pay: 9_000_000 },
    ])
    const best = (k: number) => Array.from({ length: k }, (_, i) => 109 - i).reduce((a, b) => a + b, 0)
    expect(totals.top).toEqual({
      people: 109,
      sum: best(109),
      tops: [
        { percent: 5, people: 5, sum: best(5) },
        { percent: 10, people: 10, sum: best(10) },
        { percent: 20, people: 21, sum: best(21) },
        { percent: 50, people: 54, sum: best(54) },
      ],
    })
    expect(whole([]).top).toEqual({ people: 0, sum: 0, tops: [] })
  })
})

// ── 처음부터 다른 방법으로 다시 센 것과 견주기: 사람마다 모든 줄을 그때그때 훑는다 ──
const dice = (seed: number) => () => {
  seed = (Math.imul(seed, 1_103_515_245) + 12_345) >>> 0
  return (seed >>> 8) / 2 ** 24
}
function madeUp(seed: number): Visit[] {
  const next = dice(seed)
  const days = eachDay({ from: '2024-12-01', to: '2026-11-30' })
  const visits: Visit[] = []
  for (let i = 0; i < 320; i++) {
    const known = next() < 0.25
    const start = Math.floor(next() * days.length)
    const times = 1 + Math.floor(next() ** 3 * 30)
    const seen = new Set<number>()
    for (let k = 0, at = start; k < times && at < days.length; k++, at += 1 + Math.floor(next() * 40)) {
      if (seen.has(at)) continue
      seen.add(at)
      const codes = ['MM010', 'KK061', 'KK062', 'G1'].filter(() => next() < 0.3)
      visits.push({ who: `q${i}`, day: days[at]!, fresh: !known && (k === 0 || next() < 0.02), codes, pay: next() < 0.05 ? -Math.floor(next() * 9000) - 1 : Math.floor(next() * 180_000) })
    }
  }
  return visits
}
function recount(visits: readonly Visit[]): YearTotals {
  const names = [...new Set(visits.map(({ who }) => who))]
  const of = new Map(names.map((who) => [who, visits.filter((one) => one.who === who)]))
  const months = Array.from({ length: 24 }, (_, i) => addMonths(SPAN.from, i))
  const starts = (key: string) =>
    names.flatMap((who) => {
      const flagged = of.get(who)!.filter(({ day, fresh }) => fresh && monthOf(day) === key).map(({ day }) => day).sort()
      return flagged.length === 0 ? [] : [{ who, start: flagged[0]! }]
    })
  const within = (who: string, start: string, step: number) => of.get(who)!.filter(({ day }) => day >= start && diffDays(start, day) < step)
  const paid = (list: readonly Visit[]) => list.reduce((sum, { pay = 0 }) => sum + pay, 0)
  const over = (key: string, step: number) => addDays(monthRange(key).to, step - 1) <= monthRange(SPAN.to).to
  const full = months.slice(0, 12).flatMap(starts).map(({ who, start }) => ({ first: of.get(who)!.filter(({ day }) => day === start).flatMap(({ codes = [] }) => codes), year: within(who, start, 365) }))
  const line = (id: string | null, list: typeof full) => ({ id, n: list.length, sum: list.reduce((sum, { year }) => sum + paid(year), 0), days: list.reduce((sum, { year }) => sum + year.length, 0), once: list.filter(({ year }) => year.length === 1).length })
  const lines = GROUPS.map((def) => line(def.id, full.filter(({ first }) => groupMatches(def, first)))).sort((a, b) => b.n - a.n)
  const totals = names.map((who) => paid(of.get(who)!.filter(({ day }) => day >= '2025-12-01'))).filter((sum) => sum > 0).sort((a, b) => b - a)
  const head = (k: number) => totals.slice(0, k).reduce((a, b) => a + b, 0)
  return {
    ...SPAN,
    months: months.map((key) => {
      const list = starts(key)
      const each = (pick: (visits: Visit[]) => number) => STEPS.map((step) => (over(key, step) ? list.reduce((sum, { who, start }) => sum + pick(within(who, start, step)), 0) : null))
      return { month: key, n: list.length, sums: each(paid), days: each((all) => all.length), once: over(key, 365) ? list.filter(({ who, start }) => within(who, start, 365).length === 1).length : null }
    }),
    bands: [[-Infinity, 5e4], [5e4, 1e5], [1e5, 3e5], [3e5, 5e5], [5e5, 1e6], [1e6, Infinity]].map(([from, to]) => full.filter(({ year }) => paid(year) >= from! && paid(year) < to!).length),
    first: [...lines, line(null, full.filter(({ first }) => !GROUPS.some((def) => groupMatches(def, first))))].filter(({ n }) => n >= 20),
    shares: months.slice(12).map((key) => {
      const before = Array.from({ length: 11 }, (_, i) => addMonths(key, -1 - i))
      const [counts, sums] = [[0, 0, 0], [0, 0, 0]]
      for (const who of names) {
        const lines = of.get(who)!.filter(({ day, pay = 0 }) => monthOf(day) === key && pay !== 0)
        if (lines.length === 0) continue
        const marks = of.get(who)!.filter(({ fresh }) => fresh).map(({ day }) => monthOf(day))
        const at = marks.includes(key) ? 0 : marks.some((mark) => before.includes(mark)) ? 1 : 2
        counts[at]! += 1
        sums[at]! += paid(lines)
      }
      return { month: key, people: counts as [number, number, number], sums: sums as [number, number, number] }
    }),
    top: { people: totals.length, sum: head(totals.length), tops: [1, 5, 10, 20, 50].map((percent) => ({ percent, people: Math.floor((totals.length * percent) / 100) })).filter(({ people: k }) => k >= 5).map((one) => ({ ...one, sum: head(one.people) })) },
  }
}

describe('다시 센 것과 견주기', () => {
  it.each([3, 11, 29])('AC-21902.2 ~ AC-21902.8: 지어낸 자료 %i — 한 번에 센 것 · 네 조각으로 이어 센 것 · 따로 다시 센 것이 하나까지 같다', (seed) => {
    const visits = madeUp(seed)
    const again = recount(visits)
    expect(whole(visits)).toEqual(again)
    expect(inParts(visits)).toEqual(again)
    expect(again.first.length).toBeGreaterThan(1)
    // 저장 몸 검사도 지난다
    expect(yearBodyOf({ v: 1, ...again, names: { pt: '물리치료', inj: '주사' } })).toEqual({ v: 1, ...again, names: { pt: '물리치료', inj: '주사' } })
  })
})

describe('접수 없는 수납', () => {
  it('AC-21902.3, AC-21902.6: 접수 줄이 없는 날의 수납은 매출에만 들고 온 날에는 안 든다', () => {
    const book = createYearBook(SPAN, GROUPS)
    const came = pieceOf([{ who: 'a', day: '2025-01-10', fresh: true, pay: 100 }])
    book.add({ ...came, pays: [...came.pays, ['a', '20250115', 40], ['a', '20260105', 7], ['x', '20260106', 5]] })
    const totals = book.finish()
    expect(month(totals, '2025-01')).toEqual({ month: '2025-01', n: 1, sums: [100, 140, 140, 140, 147], days: [1, 1, 1, 1, 1], once: 1 })
    expect(totals.shares[1]).toEqual({ month: '2026-01', people: [0, 0, 2], sums: [0, 0, 12] })
  })
})

describe('저장 몸 검사', () => {
  const totals = whole(madeUp(5))
  const body = { v: 1, ...totals, names: { pt: '물리치료', inj: '주사' } }
  const broken = (patch: (copy: typeof body & Record<string, unknown>) => void) => {
    const copy = structuredClone(body) as typeof body & Record<string, unknown>
    patch(copy)
    return yearBodyOf(copy)
  }
  it('AC-21903.6: 정해진 열쇠만 · 달이 이어지고 합이 맞을 때만 받는다', () => {
    expect(yearBodyOf(body)).toEqual(body)
    expect(yearBodyOf(JSON.parse(JSON.stringify(body)))).toEqual(body)
    for (const value of [null, [], 'x', {}, { ...body, v: 2 }, { ...body, chart: '1' }]) expect(yearBodyOf(value)).toBeNull()
    const changes: ((copy: typeof body & Record<string, unknown>) => void)[] = [
      (one) => (one.to = '2026-10'),
      (one) => (one.months[3]!.month = '2025-07'),
      (one) => one.months.pop(),
      (one) => (one.months[0]!.n += 1),
      (one) => (one.months[0]!.sums[4] = null),
      (one) => (one.months[23]!.sums[4] = 0),
      (one) => (one.months[0]!.sums[0] = 0.5),
      (one) => (one.months[0]!.once = 9999),
      (one) => (one.months[0]!.days[1] = 0),
      (one) => Object.assign(one.months[0]!, { chart: '1' }),
      (one) => (one.bands[0]! += 1),
      (one) => (one.first[0]!.n = 19),
      (one) => (one.first[0]!.id = 'nope'),
      (one) => one.first.push({ ...one.first[0]! }),
      (one) => (one.shares[0]!.month = '2025-11'),
      (one) => one.shares[0]!.people.push(1),
      (one) => (one.top.tops[0]!.people += 1),
      (one) => (one.top.tops[0]!.sum = one.top.sum + 1),
      (one) => (one.top.sum = -1),
      // 하루만 오신 분이 있으면 온 날의 합도 그만큼 적다 · 30일 안에는 서른 날까지다
      (one) => (one.months[0]!.days[4] = one.months[0]!.once! + (one.months[0]!.n - one.months[0]!.once!) * 365 + 1),
      (one) => (one.months[23]!.days[0]! += 1),
      (one) => (one.months[0]!.days = [one.months[0]!.n, one.months[0]!.n * 30 + 1, one.months[0]!.n * 31, one.months[0]!.n * 32, one.months[0]!.n * 33]),
      // '묶음에 든 처방 없음'과 어느 묶음은 겹칠 수 없다 → 더해서 모두보다 많을 수 없다
      (one) => (one.first.at(-1)!.n = one.bands.reduce((sum, n) => sum + n, 0)),
      (one) => (one.first[0]!.once = one.months.reduce((sum, { once }) => sum + (once ?? 0), 0) + 1),
      // 매출이 0원보다 큰 분들의 합은 모두의 합보다 작을 수 없다
      (one) => (one.top = { people: 0, sum: 0, tops: [] }),
      (one) => (one.names = { pt: '물리치료' } as never),
      (one) => (one.names = { ...one.names, x: '010-1234-5678' } as never),
    ]
    for (const [i, change] of changes.entries()) expect([i, broken((copy) => void change(copy))]).toEqual([i, null])
  })
})

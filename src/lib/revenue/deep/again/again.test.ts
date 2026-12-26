import { describe, expect, it, vi } from 'vitest'
import { eachDay } from '@/lib/analytics/dates'
import { validateDayPayload } from '@/lib/payload/validate'
import type { DayPayload } from '@/types/payload'
import { toDeepDays } from '../days'
import { closedRow, madeRow, madeYears } from '../fixture'
import { againEarly, againPair, againRange, againShown, canSee, extremes, firstMonth, freshIn, lackOf, makeAgain, monthIn, rxIn, rxLackOf, type AgainBook } from './book'
import { madeCame, madeDayRows, type Came } from './fixture'
import { monthsTsv, monthsView, stepsOf, weekdayTsv, weekdayView } from './fresh'
import { againGrid, againItems, gridTsv, rxTsv, rxView } from './rx'
import { talkAgain } from './talk'

// 재방문 셈(specs/stats-deep-again TASK-1). 큰 자료는 지어낸 26달, 작은 예는 손으로 센 것이다

// 26달치 줄을 시험 안에서 다시 만드는 것이 있어 PC가 바쁘면 5초를 넘는다
vi.setConfig({ testTimeout: 30_000 })

const LAST = '2026-12-24'
const YEARS = madeYears({ from: '2024-10-01' })
const CAME = madeCame(YEARS)
const ROWS = madeDayRows(CAME, LAST)
const DAYS = toDeepDays(YEARS, [])
const BOOK = makeAgain(DAYS, LAST, ROWS)
const ITEMS = againItems(BOOK, null)

/** 온 분 줄만으로 만든 작은 책. 안 적은 날은 쉰 날이다 */
function tiny(came: readonly Came[], { from, last, through = last }: { from: string; last: string; through?: string }): AgainBook {
  const rows = eachDay({ from, to: last }).map((date) => {
    const list = came.filter(({ day }) => day === date)
    return list.length === 0 ? closedRow(date) : madeRow(date, list.length, list.filter(({ fresh }) => fresh).length, { insurer: 0, copay: 0, noncovered: 0, other: 0 })
  })
  return makeAgain(toDeepDays(rows, []), last, madeDayRows(came, through))
}
const visit = (day: string, id: number, fresh = false, codes: readonly string[] = []): Came => ({ day, id, fresh, codes })
/** 그 날들에 처음 온 n명. back명은 gap일 뒤 다시 온다 */
const newcomers = (day: string, first: number, n: number, back: number, later: string) => [
  ...Array.from({ length: n }, (_, i) => visit(day, first + i, true)),
  ...Array.from({ length: back }, (_, i) => visit(later, first + i)),
]
const change = (day: string, over: (row: DayPayload) => DayPayload) => ROWS.map((row) => (row.day === day ? over(row) : row))

describe('지어낸 자료', () => {
  it('저장할 때 쓰는 검사를 넘고, 하루 숫자와 맞는다', () => {
    expect(ROWS.every((row) => validateDayPayload(row) !== null)).toBe(true)
    const visits = new Map(YEARS.map((row) => [row.date, row]))
    for (const { day, totals } of ROWS) expect([totals.patients, totals.newPatients]).toEqual([visits.get(day)!.visits, visits.get(day)!.newPatients])
  })
})

describe('REQ-21502 쓸 수 있는 달', () => {
  it('AC-21502.1 어제까지로 끝난 달만, 최근 13달을 보이고 26달과 그 앞 30일까지 읽는다', () => {
    expect(againRange(LAST)).toEqual({ from: '2024-09-01', to: LAST })
    expect(againRange('2026-11-30')).toEqual({ from: '2024-09-01', to: '2026-11-30' })
    // 2월이 짧아도 가장 옛 달(2024년 2월)의 앞 30일이 모두 든다
    expect(againRange('2026-04-15')).toEqual({ from: '2024-01-02', to: '2026-04-15' })
    expect(againEarly('2024-12-01', LAST)).toEqual({ from: '2024-09-01', to: '2024-11-30' })
    expect(againEarly('2024-09-01', LAST)).toBeNull()
    expect(BOOK.months.map(({ month }) => month)).toHaveLength(26)
    expect([BOOK.months[0]!.month, BOOK.months.at(-1)!.month, BOOK.running]).toEqual(['2026-11', '2024-10', '2026-12'])
    expect(againShown(BOOK)).toHaveLength(13)
    expect(makeAgain(DAYS, '2026-11-30', ROWS).running).toBeNull()
  })

  it('AC-21502.5 파일로 저장한 날이 하루라도 든 달은 다시 불러올 달이다', () => {
    const book = makeAgain(DAYS, LAST, ROWS, ['2026-09-16'])
    expect([monthIn(book, '2026-10')!, monthIn(book, '2026-09')!, monthIn(book, '2026-08')!].map((month) => lackOf(month, 30))).toEqual([null, '다시 불러올 달', null])
    expect(freshIn(monthIn(book, '2026-09'), 7)).toBeNull()
  })

  it('AC-21502.1 말일에서 고른 날 수가 어제까지로 다 지나지 않은 달은 아직이고, 언제부터 볼 수 있는지 안다', () => {
    const month = monthIn(BOOK, '2026-11')!
    expect(month.states).toEqual(['ok', 'ok', 'soon'])
    expect(lackOf(month, 30)).toBe('12월 31일부터')
    expect(lackOf(month, 14)).toBeNull()
    expect(freshIn(month, 30)).toBeNull()
    expect(monthIn(makeAgain(DAYS, '2026-12-06', madeDayRows(CAME, '2026-12-06')), '2026-11')!.states).toEqual(['soon', 'soon', 'soon'])
    expect(monthIn(makeAgain(DAYS, '2026-12-07', madeDayRows(CAME, '2026-12-07')), '2026-11')!.states).toEqual(['ok', 'soon', 'soon'])
    // 처음 볼 달: 다 지나고 숫자가 있는 가장 새 달
    expect([firstMonth(BOOK, 7), firstMonth(BOOK, 30)]).toEqual(['2026-11', '2026-10'])
  })

  it('AC-21502.2 날 숫자가 하루라도 없으면 저장 안 됨, 1이라도 다르거나 덜 끝난 날이 있으면 다시 불러올 달이다', () => {
    const at = (book: AgainBook) => monthIn(book, '2026-10')!
    expect(at(BOOK).states).toEqual(['ok', 'ok', 'ok'])
    const none = makeAgain(DAYS, LAST, ROWS.filter(({ day }) => day !== '2026-10-14'))
    expect(at(none).states).toEqual(['none', 'none', 'none'])
    expect([lackOf(at(none), 30), freshIn(at(none), 30)]).toEqual(['저장 안 됨', null])
    // 매출 줄이 없는 날도 견줄 수 없다
    expect(at(makeAgain(DAYS.filter(({ day }) => day !== '2026-10-14'), LAST, ROWS)).states[0]).toBe('none')
    const wrong = [
      change('2026-10-14', (row) => ({ ...row, totals: { ...row.totals, patients: row.totals.patients + 1 } })),
      change('2026-10-14', (row) => ({ ...row, totals: { ...row.totals, newPatients: row.totals.newPatients + 1 } })),
      change('2026-10-14', (row) => ({ ...row, partial: true })),
    ]
    for (const rows of wrong) {
      const month = at(makeAgain(DAYS, LAST, rows))
      expect(month.states).toEqual(['stale', 'stale', 'stale'])
      expect(lackOf(month, 7)).toBe('다시 불러올 달')
    }
    // 숫자가 없는 새 달은 건너뛰고 시작한다. 하나도 없으면 다 지난 가장 새 달
    expect(firstMonth(none, 30)).toBe('2026-09')
    expect(firstMonth(makeAgain(DAYS, LAST, []), 30)).toBe('2026-10')
    expect(canSee(BOOK)).toBe(true)
    expect(canSee(makeAgain(DAYS, LAST, []))).toBe(false)
  })

  it('AC-21502.2 재방문을 다 세기 전에 저장된 달은 그 날 수만 다시 불러올 달이다', () => {
    // 10월 31일에 불러온 뒤 다시 안 불러온 자료
    const early = makeAgain(DAYS, LAST, madeDayRows(CAME, '2026-11-10'))
    expect(monthIn(early, '2026-10')!.states).toEqual(['ok', 'stale', 'stale'])
    const noAgain = makeAgain(DAYS, LAST, change('2026-10-14', (row) => ({ ...row, again: undefined })))
    expect(monthIn(noAgain, '2026-10')!.states).toEqual(['stale', 'stale', 'stale'])
    const noRevisit = makeAgain(DAYS, LAST, change('2026-10-14', (row) => ({ ...row, revisit: { ...row.revisit, within30: undefined, after30: undefined } })))
    expect(monthIn(noRevisit, '2026-10')!.states).toEqual(['ok', 'ok', 'stale'])
  })

  it('AC-21502.3 나누는 수가 10명보다 적으면 비율은 없고 사람 수는 그대로다', () => {
    const nine = tiny(newcomers('2026-09-01', 1, 9, 6, '2026-09-05'), { from: '2025-09-01', last: '2026-12-24' })
    const ten = tiny(newcomers('2026-09-01', 1, 10, 6, '2026-09-05'), { from: '2025-09-01', last: '2026-12-24' })
    const row = (book: AgainBook) => monthsView(book, 'month', 30).rows.find(({ month }) => month === '2026-09')
    expect(row(nine)).toMatchObject({ fresh: 9, back: 6, rate: null })
    expect(row(ten)).toMatchObject({ fresh: 10, back: 6, rate: 60 })
  })
})

/** 그날부터 읽어 앞 30일을 못 본 채 저장한 줄(진짜로 다시 불러온 것처럼 그날 앞 방문을 모른다) */
const blindFrom = (from: string) => {
  const later = new Map(madeDayRows(CAME.filter(({ day }) => day >= from), LAST).map((row) => [row.day, row]))
  return ROWS.map((row) => (row.day >= from && row.day <= '2026-12-24' ? { ...row, again: later.get(row.day)!.again } : row))
}

describe('AC-21502.4 앞 30일을 안 읽고 저장된 달', () => {
  const blind = makeAgain(DAYS, LAST, blindFrom('2026-10-01'))
  const rate = (book: AgainBook, month: string) => rxIn(monthIn(book, month), 'MT030', 14)

  it('AC-21502.4 처방 숫자만 모름이고 신환 숫자는 그대로다. 앞 달과 다음 달은 그대로 쓴다', () => {
    expect(blind.months.filter(({ led }) => !led).map(({ month }) => month)).toEqual(['2026-10', '2024-10'])
    expect(rate(blind, '2026-10')).toEqual({ starts: null, back: null, rate: null, each: null })
    for (const month of ['2026-09', '2026-11']) expect(rate(blind, month)).toEqual(rate(BOOK, month))
    expect(freshIn(monthIn(blind, '2026-10'), 30)).toEqual(freshIn(monthIn(BOOK, '2026-10'), 30))
    expect(rxLackOf(monthIn(blind, '2026-10')!, 30)).toBe('다시 불러올 달')
    expect(lackOf(monthIn(blind, '2026-10')!, 30)).toBeNull()
    const grid = againGrid(blind, ITEMS, 'rate', 30)
    expect(grid.rows.every(({ values }) => values[1] === null)).toBe(true)
    expect(gridTsv(grid).split('\n')[0]).toContain('2026-10 (다시 불러올 달)')
    expect(monthsTsv(monthsView(blind, 'year', 30), 30)).toBe(monthsTsv(monthsView(BOOK, 'year', 30), 30))
  })

  it('AC-21502.4 볼 달이나 견줄 달이 그러면 처방 문장도 견줌도 없다', () => {
    const talk = (book: AgainBook, month: string) => talkAgain(book, ITEMS, againPair(book, month, 'month', 14))
    expect(talk(BOOK, '2026-10').some((line) => line.startsWith('또 받은 비율'))).toBe(true)
    for (const month of ['2026-10', '2026-11']) expect(talk(blind, month).some((line) => line.startsWith('또 받은 비율')), month).toBe(false)
    const view = rxView(ITEMS, againPair(blind, '2026-11', 'month', 14))
    expect(view.rows.length).toBeGreaterThan(3)
    expect(view.rows.every(({ now, ago, gap }) => now.starts !== null && now.starts > 0 && ago.starts === null && gap === null)).toBe(true)
  })

  it('AC-21502.4 달 가운데부터 읽었으면 그 뒤 30일이 걸친 달이 모두 모름이다', () => {
    const middle = makeAgain(DAYS, LAST, blindFrom('2026-09-15'))
    expect(middle.months.filter(({ led }) => !led).map(({ month }) => month)).toEqual(['2026-10', '2026-09', '2024-10'])
    const first = makeAgain(DAYS, LAST, blindFrom('2026-09-01'))
    expect(first.months.filter(({ led }) => !led).map(({ month }) => month)).toEqual(['2026-09', '2024-10'])
  })

  it('AC-21502.4 못 읽은 진료일이 앞 30일에서 벗어난 날부터는 맞는 숫자라, 연휴 뒤에 읽기 시작했어도 다음 달은 비우지 않는다', () => {
    // 9월 24일까지 열고 10월 4일에 다시 엶. 10월 1일부터 읽으면 첫 진료일은 4일이고, 9월 24일은 10월 24일까지만 앞 30일에 든다
    const codes = ['A1', 'B1']
    const came = ['2026-09-10', '2026-09-24', '2026-10-04', '2026-10-06', '2026-11-02'].flatMap((day) => Array.from({ length: 12 }, (_, i) => visit(day, i, false, codes)))
    const later = new Map(madeDayRows(came.filter(({ day }) => day >= '2026-10-01'), '2026-12-24').map((row) => [row.day, row]))
    const rows = madeDayRows(came, '2026-12-24').map((row) => later.get(row.day) ?? row)
    const days = toDeepDays(eachDay({ from: '2026-08-01', to: '2026-12-24' }).map((date) => (came.some(({ day }) => day === date) ? madeRow(date, 12, 0, { insurer: 0, copay: 0, noncovered: 0, other: 0 }) : closedRow(date))), [])
    const book = makeAgain(days, '2026-12-24', rows)
    expect(book.months.filter(({ led }) => !led).map(({ month }) => month)).toEqual(['2026-10'])
    expect(rxIn(monthIn(book, '2026-11'), 'A1', 7).starts).toBe(0)
  })

  /** came을 저장한 줄. starts에 적은 날부터는 저마다 그날부터 읽은 것처럼 앞 방문을 모른다 */
  const savedFrom = (came: readonly Came[], starts: readonly string[]) => {
    const reads = starts.map((from) => ({ from, rows: new Map(madeDayRows(came.filter(({ day }) => day >= from), LAST).map((row) => [row.day, row])) }))
    return madeDayRows(came, LAST).map((row) => ({ ...row, again: (reads.findLast(({ from }) => row.day >= from)?.rows.get(row.day) ?? row).again }))
  }
  const deepOf = (came: readonly Came[], from: string) =>
    toDeepDays(eachDay({ from, to: LAST }).map((date) => { const n = came.filter(({ day }) => day === date).length; return n === 0 ? closedRow(date) : madeRow(date, n, 0, { insurer: 0, copay: 0, noncovered: 0, other: 0 }) }), [])
  const unled = (book: AgainBook) => book.months.filter(({ led }) => !led).map(({ month }) => month)
  const group = (day: string, n: number, codes: readonly string[]) => Array.from({ length: n }, (_, i) => visit(day, i, false, codes))

  it('AC-21502.4 앞을 안 읽고 저장한 달이 잇달아 있으면 뒤 달의 첫날도 보고 다음 달까지 비운다', () => {
    // 1월 14일부터 읽어 저장한 뒤 2월부터 또 그렇게 저장: 1월 31일에 받은 분이 3월 2일에 또 받아도 시작이 아니다
    const came = ['2026-01-05', '2026-01-14', '2026-01-31', '2026-02-02', '2026-03-02'].flatMap((day) => group(day, 12, ['A1']))
    const book = makeAgain(deepOf(came, '2025-11-01'), LAST, savedFrom(came, ['2026-01-14', '2026-02-01']))
    expect(unled(book)).toEqual(['2026-03', '2026-02', '2026-01'])
    expect(unled(makeAgain(deepOf(came, '2025-11-01'), LAST, savedFrom(came, [])))).toEqual([])
    // 2월 첫 진료일에 처방이 없거나 받은 분이 적어 못 가리면 그다음 날로 가린다
    for (const first of [[visit('2026-02-01', 1)], group('2026-02-01', 3, ['B1'])]) {
      const quiet = [...came, ...first]
      expect(unled(makeAgain(deepOf(quiet, '2025-11-01'), LAST, savedFrom(quiet, ['2026-01-14', '2026-02-01'])))).toEqual(['2026-03', '2026-02', '2026-01'])
    }
  })

  it('AC-21502.4 한 처방에 재진이 10명이 안 되는 날과 파일로 저장한 날로는 가리지 않는다', () => {
    // 두 분이 다섯 가지씩 받아도 열 명이 아니다
    const two = [...group('2026-08-20', 12, ['Z9']), ...group('2026-09-15', 2, ['A1', 'B1', 'C1', 'D1', 'E1'])]
    expect(unled(makeAgain(deepOf(two, '2026-06-01'), LAST, savedFrom(two, [])))).toEqual([])
    const came = [...group('2026-09-10', 12, ['A1']), ...group('2026-09-30', 12, ['A1']), ...group('2026-10-05', 12, ['A1'])]
    const rows = savedFrom(came, ['2026-09-30']).map((row) => (row.day === '2026-10-05' ? madeDayRows(came, LAST).find(({ day }) => day === row.day)! : row))
    expect(unled(makeAgain(deepOf(came, '2026-06-01'), LAST, rows))).toEqual(['2026-10', '2026-09'])
    const file = makeAgain(deepOf(came, '2026-06-01'), LAST, rows, ['2026-09-30'])
    expect(unled(file)).toEqual([])
    expect(lackOf(monthIn(file, '2026-09')!, 30)).toBe('다시 불러올 달')
  })

  it('AC-21502.4 신환만 온 날은 모두 시작한 분인 것이 맞다', () => {
    const came = Array.from({ length: 12 }, (_, i) => visit('2026-09-01', i, true, ['AA1']))
    expect(rxIn(monthIn(tiny(came, { from: '2026-09-01', last: '2026-11-30' }), '2026-09'), 'AA1', 30).starts).toBe(12)
  })

  it('AC-21502.4 앞 30일에 한 분도 안 온 것을 알면(새로 연 의원) 모두 시작한 분인 것이 맞다', () => {
    const came = group('2026-09-01', 12, ['AA1'])
    const [opened, unknown] = [tiny(came, { from: '2026-08-01', last: '2026-11-30' }), tiny(came, { from: '2026-09-01', last: '2026-11-30' })]
    expect(rxIn(monthIn(opened, '2026-09'), 'AA1', 30).starts).toBe(12)
    expect(rxIn(monthIn(unknown, '2026-09'), 'AA1', 30).starts).toBeNull()
  })
})

describe('REQ-21503 신환이 다시 왔나', () => {
  /** 8월 신환 20명 가운데 10명, 9월 신환 30명 가운데 12명 */
  const book = tiny([...newcomers('2026-08-03', 1, 20, 10, '2026-08-06'), ...newcomers('2026-09-02', 101, 30, 12, '2026-09-22')], { from: '2026-07-01', last: '2026-12-24' })

  it('AC-21503.1 다시 온 신환이 달라진 수를 신환 수 · 다시 온 비율 둘로 나누고, 더하면 1명까지 같다', () => {
    const view = monthsView(book, 'month', 30)
    // (30−20)×(50%+40%)÷2 = 4.5 → 4, (40%−50%)×(30+20)÷2 = −2.5 → −2, 더하면 2
    expect(view.rows.find(({ month }) => month === '2026-09')).toMatchObject({ fresh: 30, back: 12, rate: 40, agoRate: 50, gap: -10, diff: 2, parts: [4, -2] })
    expect(view.rows.find(({ month }) => month === '2026-08')).toMatchObject({ fresh: 20, back: 10, agoRate: null, gap: null, diff: null, parts: null })
    const big = monthsView(BOOK, 'year', 30)
    expect(big.rows.map(({ month }) => month)).toEqual(againShown(BOOK).map(({ month }) => month))
    for (const { parts, diff, gap, rate, agoRate } of big.rows) {
      if (parts === null) continue
      expect(parts[0]! + parts[1]!).toBe(diff)
      expect(gap).toBeCloseTo(Math.floor(rate! * 10 + 1e-9) / 10 - Math.floor(agoRate! * 10 + 1e-9) / 10, 6)
    }
    expect(big.rows.filter(({ parts }) => parts !== null)).toHaveLength(12)
  })

  it('AC-21503.1 7일 안은 엿새 뒤에 온 분만 센다', () => {
    const rows = monthsView(book, 'month', 7).rows
    expect(rows.find(({ month }) => month === '2026-09')).toMatchObject({ back: 0, rate: 0 })
    expect(rows.find(({ month }) => month === '2026-08')).toMatchObject({ back: 10, rate: 50 })
  })

  it('AC-21503.2 어느 한쪽 신환이 0명이거나 견줄 달을 못 쓰면 견줌은 비운다', () => {
    const none = tiny([visit('2026-08-03', 1), ...newcomers('2026-09-02', 101, 30, 12, '2026-09-22')], { from: '2026-07-01', last: '2026-12-24' })
    expect(monthsView(none, 'month', 30).rows.find(({ month }) => month === '2026-09')).toMatchObject({ fresh: 30, agoRate: null, gap: null, diff: null, parts: null })
    expect(monthsView(book, 'year', 30).rows.every(({ diff, parts, agoRate }) => diff === null && parts === null && agoRate === null)).toBe(true)
  })

  it('AC-21503.2 볼 달 신환이 0명이어도 견줄 때 %까지 비운다', () => {
    const none = tiny([...newcomers('2026-08-03', 1, 20, 10, '2026-08-20'), visit('2026-09-02', 900)], { from: '2026-07-01', last: '2026-12-24' })
    expect(monthsView(none, 'month', 30).rows.find(({ month }) => month === '2026-09')).toMatchObject({ fresh: 0, back: 0, rate: null, agoRate: null, gap: null, diff: null, parts: null })
    expect(monthsView(none, 'month', 30).rows.find(({ month }) => month === '2026-08')).toMatchObject({ fresh: 20, back: 10, rate: 50 })
  })

  it('AC-21503.2 아는 것이 셋 이상일 때만 최고 · 최저이고, 같은 숫자로 보이면 모두, 모두 같으면 없다', () => {
    expect(extremes([40, 50.04, null, 50.01, 30])).toEqual({ high: [1, 3], low: [4] })
    expect(extremes([40, 50, null])).toEqual({ high: [], low: [] })
    expect(extremes([40, 40.02, 40.09])).toEqual({ high: [], low: [] })
    const { rows, high, low } = monthsView(BOOK, 'year', 30)
    const rates = rows.flatMap(({ rate }) => (rate === null ? [] : [rate]))
    expect(rows.find(({ month }) => month === high[0])!.rate).toBe(Math.max(...rates))
    expect(rows.find(({ month }) => month === low[0])!.rate).toBe(Math.min(...rates))
  })
})

describe('REQ-21504 며칠 만에 다시 왔나', () => {
  const came = [...Array.from({ length: 12 }, (_, i) => visit('2026-09-01', i, true)), ...[visit('2026-09-02', 0), visit('2026-09-08', 1), visit('2026-09-09', 2), visit('2026-09-15', 3), visit('2026-09-16', 4), visit('2026-10-01', 5), visit('2026-10-02', 6)]]
  const book = tiny(came, { from: '2026-08-01', last: '2026-12-24' })
  const steps = (win: 7 | 14 | 30) => stepsOf(freshIn(monthIn(book, '2026-09'), win), win)!.map(({ name, people }) => [name, people])

  it('AC-21504.1 처음 온 다음 날부터 날 수로 나누고, 모두 더하면 신환과 같다', () => {
    expect(steps(30)).toEqual([['7일 안', 2], ['8~14일', 2], ['15~30일', 2], ['30일 안에는 안 옴', 6]])
    expect(steps(14)).toEqual([['7일 안', 2], ['8~14일', 2], ['14일 안에는 안 옴', 8]])
    expect(steps(7)).toEqual([['7일 안', 2], ['7일 안에는 안 옴', 10]])
    for (const { month } of againShown(BOOK)) {
      const line = freshIn(monthIn(BOOK, month), 30)
      if (line !== null) expect(stepsOf(line, 30)!.reduce((sum, { people }) => sum + people, 0)).toBe(line.fresh)
    }
    expect(stepsOf(null, 30)).toBeNull()
  })
})

describe('REQ-21505 처음 온 요일마다', () => {
  it('AC-21505.1 다 지난 가장 최근 12달을 요일로 나누고, 더하면 전체와 같다. 신환이 없던 요일은 없다', () => {
    const view = weekdayView(BOOK, 30)
    expect([view.months[0], view.months.at(-1), view.months.length, view.compared]).toEqual(['2026-10', '2025-11', 12, true])
    expect(weekdayView(BOOK, 7).months[0]).toBe('2026-11')
    expect(view.rows.map(({ name }) => name)).toEqual(['월요일', '화요일', '수요일', '목요일', '금요일', '토요일'])
    for (const what of ['fresh', 'back'] as const) {
      expect(view.rows.reduce((sum, row) => sum + row[what], 0)).toBe(view.head[what])
      expect(view.months.reduce((sum, month) => sum + freshIn(monthIn(BOOK, month), 30)![what], 0)).toBe(view.head[what])
    }
    expect(view.head).toMatchObject({ name: '전체' })
    expect(view.head.agoRate).not.toBeNull()
  })

  it('AC-21505.2 못 쓰는 달은 빼고 몇 달인지 알며, 앞 1년에 모자란 달이 있으면 견주지 않는다', () => {
    const gone = weekdayView(makeAgain(DAYS, LAST, ROWS.filter(({ day }) => day !== '2026-03-11')), 30)
    expect([gone.months.length, gone.wanted, gone.months.includes('2026-03'), gone.compared]).toEqual([11, 12, false, true])
    const short = weekdayView(makeAgain(DAYS, LAST, ROWS.filter(({ day }) => day !== '2025-03-11')), 30)
    expect([short.months.length, short.compared]).toEqual([12, false])
    expect([short.head, ...short.rows].every(({ agoRate, gap }) => agoRate === null && gap === null)).toBe(true)
    expect(short.head.fresh).toBe(weekdayView(BOOK, 30).head.fresh)
  })

  it('AC-21505.2 토요일에 처음 온 분이 가장 덜 다시 온다(지어낸 자료)', () => {
    const { rows } = weekdayView(BOOK, 30)
    expect(rows.filter(({ mark }) => mark === 'low').map(({ name }) => name)).toEqual(['토요일'])
    expect(rows.filter(({ mark }) => mark === 'high').length).toBeGreaterThan(0)
  })
})

describe('REQ-21506 처방을 시작한 분이 또 받았나', () => {
  /** 9월에 A를 시작한 12명: 6명이 한 번, 2명은 두 번 더. 8월에 받던 한 분은 시작이 아니다 */
  const came = [
    visit('2026-08-20', 99, false, ['A']),
    visit('2026-09-10', 99, false, ['A']),
    ...Array.from({ length: 12 }, (_, i) => visit('2026-09-10', i, false, ['A'])),
    ...Array.from({ length: 8 }, (_, i) => visit('2026-09-17', i, false, ['A'])),
    ...Array.from({ length: 2 }, (_, i) => visit('2026-10-10', i, false, ['A'])),
    visit('2026-10-11', 2, false, ['A']),
    visit('2026-08-05', 50, false, ['OLD']),
  ]
  const book = tiny(came, { from: '2026-07-01', last: '2026-12-24' })
  const pair = againPair(book, '2026-09', 'month', 30)

  it('AC-21506.1 앞 30일에 안 받다가 받은 분이 시작이고, 다음 날부터 30일째까지 센다', () => {
    const { rows } = rxView(againItems(book, null), pair)
    expect(rows.map(({ key }) => key)).toEqual(['A', 'OLD'])
    expect(rows[0]).toMatchObject({ now: { starts: 12, back: 8 }, ago: { starts: 1, back: 1, rate: null, each: null } })
    expect(rows[0]!.now.rate).toBeCloseTo((8 / 12) * 100, 9)
    expect(rows[0]!.now.each).toBeCloseTo(10 / 12, 9)
    expect(rxView(againItems(book, null), againPair(book, '2026-09', 'month', 7)).rows[0]!.now).toMatchObject({ starts: 12, back: 8 })
    // 8월에만 시작한 처방도 줄이 있다
    expect(rows[1]).toMatchObject({ now: { starts: 0, back: 0, rate: null }, ago: { starts: 1 } })
  })

  it('AC-21506.1 시작한 분이 많은 차례이고 두 달 다 없는 처방은 줄이 없다', () => {
    const wide = againPair(BOOK, '2026-10', 'year', 30)
    const { rows, more } = rxView(ITEMS, wide)
    const starts = [...rows, ...more].map(({ now }) => now.starts!)
    expect(starts).toEqual([...starts].sort((a, b) => b - a))
    expect(ITEMS.some(({ key }) => key === 'NEWA1')).toBe(true)
    expect(rxView(ITEMS, againPair(BOOK, '2026-07', 'year', 30)).rows.some(({ key }) => key === 'NEWA1')).toBe(false)
    for (const { now, ago, gap } of rows) if (now.rate !== null && ago.rate !== null) expect(gap).toBeCloseTo(Math.floor(now.rate * 10 + 1e-9) / 10 - Math.floor(ago.rate * 10 + 1e-9) / 10, 6)
  })

  it('AC-21506.2 묶음에 든 처방만 볼 수 있고 대소문자는 가리지 않는다', () => {
    expect(againItems(BOOK, ['mt030', 'ESWT1', 'NOPE']).map(({ key, name }) => [key, name])).toEqual([
      ['ESWT1', '체외충격파 (ESWT1)'],
      ['MT030', '도수치료 30분 (MT030)'],
    ])
  })

  it('AC-21506.2 그 달과 앞뒤 30일에 대문자 · 소문자가 섞인 처방은 셀 수 없고, 다른 달은 그대로다', () => {
    const mixed = madeDayRows(CAME.map((one) => (one.day === '2026-09-01' ? { ...one, codes: one.codes.map((code) => (code === 'MT030' ? 'mt030' : code)) } : one)), LAST)
    const book = makeAgain(DAYS, LAST, mixed)
    const items = againItems(book, null)
    expect(items.filter(({ key }) => key === 'MT030')).toHaveLength(1)
    const starts = (month: string) => [...rxView(items, againPair(book, month, 'month', 30)).rows].find(({ key }) => key === 'MT030')?.now.starts
    // 10월은 9월 1일부터, 8월은 9월 30일까지 본다. 7월은 8월 30일까지라 그대로다
    expect(['2026-10', '2026-09', '2026-08'].map(starts)).toEqual([null, null, null])
    expect(starts('2026-07')).toBeGreaterThan(0)
  })

  it('AC-21506.2 섞여서 셀 수 없는 처방은 0명이 아니라 모르는 것이라 성적표에 줄이 남는다', () => {
    const came = [visit('2026-08-20', 1, false, ['A1']), visit('2026-09-10', 2, false, ['a1']), visit('2026-07-02', 3)]
    const book = tiny(came, { from: '2026-07-01', last: '2026-10-31' })
    const grid = againGrid(book, againItems(book, null), 'starts', 30)
    expect(grid.months.map(({ month }) => month)).toEqual(['2026-10', '2026-09', '2026-08', '2026-07'])
    expect(grid.rows.map(({ key, values }) => [key, ...values])).toEqual([['A1', null, null, null, 0]])
    // 셀 수 있는데 시작한 분이 없는 처방은 지금처럼 줄이 없다
    expect(againGrid(BOOK, [{ key: 'NOPE', name: 'NOPE' }], 'starts', 30).rows).toEqual([])
  })
})

describe('REQ-21507 또 받은 비율 성적표', () => {
  it('AC-21507.1 처방마다 13달이고, 아는 달 셋 이상에서 가장 높은 달을 모두 표시한다', () => {
    const grid = againGrid(BOOK, ITEMS, 'rate', 30)
    expect(grid.months).toEqual(againShown(BOOK))
    const row = grid.rows.find(({ key }) => key === 'MT030')!
    expect(row.values).toHaveLength(13)
    expect(row.values[0]).toBeNull()
    const known = row.values.flatMap((value) => (value === null ? [] : [value]))
    expect(row.peaks.map((i) => row.values[i])).toContain(Math.max(...known))
    // 새 처방은 9월부터: 아는 달이 셋보다 적으면 표시하지 않는다
    expect(againGrid(BOOK, ITEMS, 'rate', 30).rows.find(({ key }) => key === 'NEWA1')!.peaks).toEqual([])
    expect(againGrid(BOOK, ITEMS, 'starts', 30).rows.find(({ key }) => key === 'MT030')!.values[1]).toBe(rxView(ITEMS, againPair(BOOK, '2026-10', 'year', 30)).rows.find(({ key }) => key === 'MT030')!.now.starts)
    const each = againGrid(BOOK, ITEMS, 'each', 30).rows.find(({ key }) => key === 'MT030')!
    expect(each.values[1]).toBe(rxView(ITEMS, againPair(BOOK, '2026-10', 'year', 30)).rows.find(({ key }) => key === 'MT030')!.now.each)
  })
})

describe('AC-21508.2 처방 열다섯 줄까지', () => {
  it('AC-21508.2 열여섯 가지부터는 나머지로 세고 표 복사 글에는 모두 든다', () => {
    const codes = Array.from({ length: 18 }, (_, i) => `RX${String(i + 10)}`)
    const book = tiny(codes.flatMap((code, i) => Array.from({ length: i + 1 }, (_, id) => visit('2026-09-02', id, true, [code]))), { from: '2026-06-01', last: LAST })
    const pair = againPair(book, '2026-09', 'month', 30)
    const [view, grid] = [rxView(againItems(book, null), pair), againGrid(book, againItems(book, null), 'starts', 30)]
    for (const { rows, more } of [view, grid]) expect([rows.length, more.length, rows[0]!.key, more.at(-1)!.key]).toEqual([15, 3, 'RX27', 'RX10'])
    for (const text of [rxTsv(view, pair), gridTsv(grid)]) expect(text.trimEnd().split('\n')).toHaveLength(19)
  })
})

describe('AC-21507.1 셀 수 없는 달에만 받은 처방', () => {
  it('AC-21507.1 셀 수 있는 달이 모두 0명이어도 셀 수 없는 달에 받은 분이 있으면 줄을 남긴다', () => {
    const came = [
      ...Array.from({ length: 12 }, (_, i) => visit('2026-08-20', i, false, ['Z9'])),
      ...Array.from({ length: 12 }, (_, i) => visit('2026-09-10', i, false, ['Z9'])),
      ...Array.from({ length: 12 }, (_, i) => visit('2026-10-02', i, false, ['Z9', 'NEW1'])),
    ]
    const days = toDeepDays(eachDay({ from: '2026-06-01', to: LAST }).map((date) => (came.some(({ day }) => day === date) ? madeRow(date, 12, 0, { insurer: 0, copay: 0, noncovered: 0, other: 0 }) : closedRow(date))), [])
    const later = madeDayRows(came.filter(({ day }) => day >= '2026-10-01'), LAST)
    const book = makeAgain(days, LAST, madeDayRows(came, LAST).map((row) => later.find(({ day }) => day === row.day) ?? row))
    expect(monthIn(book, '2026-10')!.led).toBe(false)
    const row = againGrid(book, againItems(book, null), 'starts', 7).rows.find(({ key }) => key === 'NEW1')
    expect(row!.values.slice(0, 4)).toEqual([0, null, 0, 0])
    // 어느 달에도 받은 적 없는 처방은 줄이 없다
    expect(againGrid(book, [{ key: 'NONE1', name: 'NONE1' }], 'starts', 7).rows).toEqual([])
  })
})

describe('REQ-21508 글 · 표 복사 글', () => {
  it('AC-21508.1 셀 수 있는 것만 다른 칸과 같은 숫자로 말한다', () => {
    const pair = againPair(BOOK, '2026-10', 'year', 30)
    const lines = talkAgain(BOOK, ITEMS, pair)
    const row = monthsView(BOOK, 'year', 30).rows.find(({ month }) => month === '2026-10')!
    const cut = (n: number) => (Math.floor(n * 10 + 1e-9) / 10).toFixed(1)
    expect(lines[0]).toBe(`2026년 10월 신환 ${row.fresh}명 가운데 ${row.back}명(${cut(row.rate!)}%)이 30일 안에 다시 왔어요. 작년 같은 달은 ${freshIn(pair.other, 30)!.fresh}명 가운데 ${freshIn(pair.other, 30)!.back}명(${cut(row.agoRate!)}%)이에요.`)
    expect(lines[1]).toContain('나눠 보면 신환 수 때문에')
    expect(lines.some((line) => line.startsWith('7일 안에 다시 온 분은'))).toBe(true)
    expect(lines.some((line) => line.startsWith('처음 온 요일로 보면, 2025년 11월 ~ 2026년 10월에 처음 온 분이 다시 온 비율은 ') && line.includes('토요일') && line.endsWith('가장 낮아요.'))).toBe(true)
    // 지난 달을 골라도 요일은 최근 12달이라 어느 달들인지 적는다. 모르는 달이 있으면 몇 달로 셌는지 적는다
    expect(talkAgain(BOOK, ITEMS, againPair(BOOK, '2026-05', 'year', 30)).some((line) => line.includes('2025년 11월 ~ 2026년 10월에 처음 온 분이'))).toBe(true)
    const gone = makeAgain(DAYS, LAST, ROWS.filter(({ day }) => day !== '2026-03-11'))
    expect(talkAgain(gone, ITEMS, againPair(gone, '2026-10', 'year', 30)).some((line) => line.endsWith('그 가운데 숫자를 아는 11달로 셌어요.'))).toBe(true)
    expect(lines.some((line) => line.startsWith('또 받은 비율이 작년 같은 달보다 가장 많이 '))).toBe(true)
    expect(talkAgain(BOOK, ITEMS, againPair(BOOK, '2026-11', 'year', 7)).some((line) => line.startsWith('7일 안에'))).toBe(false)
    // 묶음에 든 처방만 보는 중이면 그 가운데라고 적는다
    const grouped = talkAgain(BOOK, ITEMS, pair, true)
    const moved = grouped.filter((line) => line.startsWith('또 받은 비율이'))
    expect(moved.length).toBeGreaterThan(0)
    expect(moved.every((line) => /^또 받은 비율이 작년 같은 달보다 가장 많이 (오른|내린) 처방\(묶음에 든 처방 가운데\): /.test(line))).toBe(true)
    expect(grouped.map((line) => line.replace('(묶음에 든 처방 가운데)', ''))).toEqual(lines)
    expect(lines.join(' ')).not.toMatch(/하세요|해 보세요|예상/)
  })

  it('AC-21508.1 견줄 달이 없거나 신환이 적으면 그만큼만 말한다', () => {
    const book = tiny(newcomers('2026-09-01', 1, 9, 6, '2026-09-05'), { from: '2026-09-01', last: '2026-12-24' })
    expect(talkAgain(book, againItems(book, null), againPair(book, '2026-09', 'year', 30))).toEqual(['2026년 9월 신환 9명 가운데 6명이 30일 안에 다시 왔어요.', '7일 안에 다시 온 분은 6명이에요.'])
    const none = tiny([visit('2026-09-01', 1)], { from: '2026-09-01', last: '2026-12-24' })
    expect(talkAgain(none, againItems(none, null), againPair(none, '2026-09', 'year', 30))).toEqual(['2026년 9월에는 신환이 없어요.'])
    expect(talkAgain(BOOK, ITEMS, againPair(BOOK, '2026-11', 'year', 30))).toEqual([])
  })

  it('AC-21508.2 표 글은 줄 모두이고 모르는 칸은 빈칸이다', () => {
    const lines = (text: string) => text.split('\n').map((line) => line.split('\t'))
    const months = lines(monthsTsv(monthsView(BOOK, 'year', 30), 30))
    expect(months[0]).toEqual(['달', '신환', '30일 안에 다시 온 신환', '다시 온 %', '작년 같은 달 %', '차이', '달라진 수', '신환 수', '다시 온 비율'])
    expect(months).toHaveLength(14)
    expect(months[1]).toEqual(['2026-11 (12월 31일부터)', '', '', '', '', '', '', '', ''])
    const week = weekdayView(BOOK, 30)
    expect(lines(weekdayTsv(week, 30))).toHaveLength(week.rows.length + 2)
    const pair = againPair(BOOK, '2026-10', 'year', 30)
    const table = rxView(ITEMS, pair)
    expect(lines(rxTsv(table, pair))).toHaveLength(table.rows.length + table.more.length + 1)
    const grid = againGrid(BOOK, ITEMS, 'rate', 30)
    const text = lines(gridTsv(grid))
    expect(text[0]!.slice(0, 3)).toEqual(['처방', '2026-11 (12월 31일부터)', '2026-10'])
    expect(text.every((line) => line.length === 14)).toBe(true)
  })
})

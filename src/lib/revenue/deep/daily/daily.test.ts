import { describe, expect, it } from 'vitest'
import { eachDay } from '@/lib/analytics/dates'
import type { RevenueCodeTotal, RevenueDayCounts, SavedRevenueDay } from '@/types/revenue'
import type { RxGroup } from '@/types/rxGroups'
import { closedRow, madeRow, madeYears } from '../fixture'
import { codeUnit, groupUnit, rxSpanOf } from '../rx/book'
import { madeSaved, madeTotals, RX_GROUPS, RX_NAMES } from '../rx/fixture'
import { averageTsv, averageView } from './average'
import { dailyRange, dailyView, makeDaily, orderRange, periodOf, spanText } from './book'
import { madeCounts, madeDaily } from './fixture'
import { dailyGrid, gridTsv } from './grid'
import { crowdTsv, crowdView, detailOf, weekdayTsv, weekdayView } from './spread'
import { talkDaily } from './talk'

// 하루 치료량 셈(specs/stats-deep-daily TASK-2). 숫자 · 처방 · 묶음은 모두 지어낸 값이다

// ── 손으로 센 작은 예: 2026년 11월(일요일과 23일은 쉰 날), 하루 내원과 치료 둘 ──
const WEEKDAY = ['일', '월', '화', '수', '목', '금', '토']
const nameOf = (day: string) => WEEKDAY[new Date(`${day}T00:00:00Z`).getUTCDay()]!
const paid = (day: string, visits: number | null, dayCodes = true): SavedRevenueDay => ({
  ...madeRow(day, visits ?? 1, 0, { insurer: 1000, copay: 500, noncovered: 0, other: 0 }),
  visits,
  dayCodes,
  roughTotal: null,
})
const shut = (day: string): SavedRevenueDay => ({ ...closedRow(day), dayCodes: false })
const total = (code: string, amount: number): RevenueCodeTotal => ({ code, count: 1, amount, missing: false })

/** 월 40명 · 화 30명 · 수 20명 · 목 20명 · 금 30명 · 토 10명. 도수: 월 4 · 화 3 · 수 0 · 목 2 · 금 3 · 토 1, 주사: 늘 1(16일만 9) */
const VISITS: Record<string, number> = { 월: 40, 화: 30, 수: 20, 목: 20, 금: 30, 토: 10 }
const DOSU: Record<string, number> = { 월: 4, 화: 3, 수: 0, 목: 2, 금: 3, 토: 1 }
const NOV = eachDay({ from: '2026-11-01', to: '2026-11-30' })
const open = (day: string) => nameOf(day) !== '일' && day !== '2026-11-23'
const novRow = (day: string) => (open(day) ? paid(day, VISITS[nameOf(day)]!) : shut(day))
const novCounts = (day: string): RevenueDayCounts => ({ day, counts: { DOSU: DOSU[nameOf(day)]!, JUSA: day === '2026-11-16' ? 9 : 1, _REST: 2 } })
const small = (rows = NOV.map(novRow), counts = NOV.filter(open).map(novCounts), lastDay = '2026-11-30') => {
  const span = rxSpanOf(rows, lastDay)!
  return makeDaily(rows, span, counts, [total('DOSU', 900), total('JUSA', 100), total('_REST', 5000)])
}
const EACH = codeUnit(new Map([['DOSU', '도수']]))
const near = (value: number | null, want: number) => expect(value).toBeCloseTo(want, 9)

// ── 25달 합성 자료 ──
const END = '2026-12-24'
const YEARS = madeYears()
const CODES = madeDaily(YEARS)
const SALES = madeSaved(YEARS)
function big(blank: readonly string[] = []) {
  const sales = madeSaved(YEARS, blank)
  const span = rxSpanOf(sales, END)!
  return makeDaily(sales, span, madeCounts(CODES.filter(([day]) => !blank.includes(day))), madeTotals(CODES, orderRange(span)))
}
const GROUPS = groupUnit(RX_GROUPS)
const BIG = big()

describe('AC-21302.2 · AC-21302.3 날마다 처방 건수의 바탕', () => {
  it('AC-21302.2 읽는 범위는 저장된 25달(차례를 정할 금액은 보이는 13달)이고, 진료한 날만 센다', () => {
    const span = rxSpanOf(SALES, END)!
    expect(dailyRange(span)).toEqual({ from: '2024-12-01', to: END })
    expect(orderRange(span)).toEqual({ from: '2025-12-01', to: END })
    expect(small().days.map(({ day }) => day)).toEqual(NOV.filter(open))
    expect(small().known.size).toBe(30)
  })

  it('AC-21302.2 처방 없이 저장된 날은 모르는 날이라 평균에서 빼고 며칠인지 준다. 쉰 날은 모르는 날이 아니다', () => {
    const rows = NOV.map((day) => (day === '2026-11-02' ? paid(day, 40, false) : novRow(day)))
    const book = small(rows, NOV.filter((day) => open(day) && day !== '2026-11-02').map(novCounts))
    const period = periodOf(book, 1)!
    expect(period).toMatchObject({ months: ['2026-11'], range: { from: '2026-11-01', to: '2026-11-30' }, lack: 1 })
    expect(period.at).toHaveLength(23)
    // 월요일 네 번 가운데 한 번을 빼면 도수는 52건에서 4건이 빠진다
    near(averageView(dailyView(book, EACH), period).rows[0]!.avg, 48 / 23)
  })

  it('AC-21302.2 모르는 날이 든 기간은 작년 같은 때와 견주지 않고, 그 달은 가장 높은 달로 뽑지 않는다', () => {
    const view = dailyView(big(['2026-10-07']), GROUPS)
    const period = periodOf(view.book, 3)!
    expect(period.lack).toBe(1)
    for (const row of averageView(view, period).rows) expect([row.ago, row.rate]).toEqual([null, null])
    const before = dailyView(big(['2025-10-07']), GROUPS)
    const p = periodOf(before.book, 3)!
    expect([p.lack, p.before.lack]).toEqual([0, 1])
    for (const row of averageView(before, p).rows) expect([row.ago, row.rate]).toEqual([null, null])
    const grid = dailyGrid(BIG_VIEW, 'avg')
    const best = grid.rows[0]!.peak!
    const fog = dailyGrid(dailyView(big([`${best}-10`]), GROUPS), 'avg')
    expect(fog.months.find(({ month }) => month === best)!.lack).toBe(1)
    expect(fog.rows[0]!.peak).not.toBe(best)
  })

  it('AC-21302.2 하루 처방이 300가지를 넘어 일부가 합쳐진 날은 처방을 모르는 날이다. 코드가 특이해 합친 줄만 있는 날은 아는 날이다', () => {
    const many = (kinds: number) => Object.fromEntries(Array.from({ length: kinds }, (_, i) => [`C${i}`, 1]))
    const counts = NOV.filter(open).map((day) => (day === '2026-11-02' ? { day, counts: { ...many(299), _REST: 40 } } : day === '2026-11-03' ? { day, counts: { ...many(298), _REST: 40 } } : novCounts(day)))
    const book = small(undefined, counts)
    const period = periodOf(book, 1)!
    expect([period.lack, period.at.length, book.known.has('2026-11-02'), book.known.has('2026-11-03')]).toEqual([1, 23, false, true])
  })

  it('AC-21302.3 대소문자만 다른 코드는 한 처방으로 더한다', () => {
    const mixed = NOV.filter(open).map((day) => ({ day, counts: { DOSU: 1, dosu: DOSU[nameOf(day)]! + 2 } }))
    const row = dailyView(small(undefined, mixed), EACH).rows.find(({ key }) => key === 'DOSU')!
    expect(row.name).toBe('도수 (DOSU)')
    expect(row.values).toEqual(NOV.filter(open).map((day) => DOSU[nameOf(day)]! + 3))
  })

  it('AC-21301.4 묶음에 없는 처방과 합친 처방은 줄이 없고, 처방 하나는 앞선 묶음에만 든다. 차례는 금액이 큰 것부터다', () => {
    expect(dailyView(small(), EACH).rows.map(({ key }) => key)).toEqual(['DOSU', 'JUSA'])
    const groups: RxGroup[] = [
      { id: 'b', name: '주사', codes: ['jusa', 'DOSU'], sortOrder: 2 },
      { id: 'a', name: '도수치료', codes: ['dosu'], sortOrder: 1 },
    ]
    const view = dailyView(small(), groupUnit(groups))
    expect(view.rows.map(({ name }) => name)).toEqual(['도수치료', '주사'])
    expect(view.rows[1]!.values.reduce<number>((sum, n) => sum + (n ?? 0), 0)).toBe(24 + 8)
    expect(dailyView(small(), groupUnit([groups[0]!])).rows).toHaveLength(1)
  })
})

const BIG_VIEW = dailyView(BIG, GROUPS)

describe('AC-21303.1 볼 기간', () => {
  it('AC-21303.1 끝난 달만 새 달부터 고르고, 작년 같은 때는 달마다 열두 달 앞이다', () => {
    expect(periodOf(BIG, 1)).toMatchObject({ months: ['2026-11'], range: { from: '2026-11-01', to: '2026-11-30' }, before: { range: { from: '2025-11-01', to: '2025-11-30' } } })
    expect(periodOf(BIG, 3)).toMatchObject({ range: { from: '2026-09-01', to: '2026-11-30' }, before: { range: { from: '2025-09-01', to: '2025-11-30' } } })
    expect(periodOf(BIG, 12)).toMatchObject({ range: { from: '2025-12-01', to: '2026-11-30' }, before: { range: { from: '2024-12-01', to: '2025-11-30' }, lack: 0 } })
    expect(spanText(periodOf(BIG, 1)!.months)).toBe('2026년 11월')
    expect(spanText(periodOf(BIG, 3)!.months)).toBe('2026년 9월 ~ 11월')
    expect(spanText(periodOf(BIG, 12)!.months)).toBe('2025년 12월 ~ 2026년 11월')
  })

  it('AC-21303.1 저장된 달이 모자라면 있는 만큼, 끝난 달이 없으면 없다', () => {
    expect(periodOf(small(), 12)).toMatchObject({ months: ['2026-11'], lack: 0 })
    expect(periodOf(small(), 12)!.before.lack).toBe(30)
    const part = NOV.slice(0, 20)
    expect(periodOf(small(part.map(novRow), part.filter(open).map(novCounts), '2026-11-20'), 3)).toBeNull()
  })
})

describe('REQ-21303 치료마다 하루 평균', () => {
  it('AC-21303.1 하루 평균 · 가장 많이 한 날 · 그 %. 한 건도 없던 날 — 손으로 센 값과 같다', () => {
    // 11월 진료한 날 24일: 월 4(2·9·16·30) 화 4 수 4 목 4 금 4 토 4. 도수 4×(4+3+0+2+3+1)=52
    const { head, rows, more } = averageView(dailyView(small(), EACH), periodOf(small(), 1)!)
    expect(head.name).toBe('내원')
    near(head.avg, (4 * 150) / 24)
    expect(head.best).toEqual({ day: '2026-11-30', count: 40 })
    const [dosu, jusa] = rows
    near(dosu!.avg, 52 / 24)
    expect(dosu).toMatchObject({ name: '도수 (DOSU)', ago: null, rate: null, best: { day: '2026-11-30', count: 4 }, zero: 4 })
    near(dosu!.share, (52 / 24 / 4) * 100)
    near(jusa!.avg, 32 / 24)
    expect(jusa).toMatchObject({ best: { day: '2026-11-16', count: 9 }, zero: 0 })
    expect(more).toEqual([])
  })

  it('AC-21303.1 작년 같은 때 하루 평균과 달라진 %를 준다(소수 첫째 자리 버림)', () => {
    const period = periodOf(BIG, 3)!
    const row = averageView(BIG_VIEW, period).rows.find(({ name }) => name === '도수치료')!
    const mean = (at: readonly number[]) => {
      const values = BIG_VIEW.rows.find(({ name }) => name === '도수치료')!.values
      return at.reduce((sum, i) => sum + values[i]!, 0) / at.length
    }
    near(row.avg, mean(period.at))
    near(row.ago, mean(period.before.at))
    expect(row.rate).toBe(Math.trunc(((row.avg! - row.ago!) / row.ago!) * 1000 + Math.sign(row.avg! - row.ago!) * 1e-9) / 10)
  })

  it('AC-21303.3 가장 많이 한 건수가 같은 날이 여럿이면 가장 새 날이다', () => {
    // 도수 4건은 월요일 네 번 → 30일
    expect(averageView(dailyView(small(), EACH), periodOf(small(), 1)!).rows[0]!.best!.day).toBe('2026-11-30')
  })

  it('AC-21303.2 열다섯 넘으면 금액이 큰 열다섯과 나머지, 표 복사에는 모두 들어가고, 양쪽 다 0건이면 줄이 없다', () => {
    const view = dailyView(BIG, codeUnit(RX_NAMES))
    const { rows, more } = averageView(view, periodOf(BIG, 3)!)
    expect(rows).toHaveLength(15)
    expect(more.length).toBeGreaterThan(0)
    // 옛 치료 다: 작년 9~11월에는 있었고 올해는 0건 → 줄이 있다
    expect([...rows, ...more].find(({ key }) => key === 'OLDC3')).toMatchObject({ avg: 0, best: null, share: null, rate: -100 })
    // 9월 전에는 없던 처방: 작년 0건이라 %가 없다
    expect([...rows, ...more].find(({ key }) => key === 'NEWA1')).toMatchObject({ ago: 0, rate: null })
    // 올해 0건이고 작년에 했으면, 작년에 모르는 날이 있어 견주지 못해도 줄은 있다
    const fog = dailyView(big(['2025-11-05']), codeUnit(RX_NAMES))
    const month = averageView(fog, periodOf(fog.book, 1)!)
    expect([...month.rows, ...month.more].find(({ key }) => key === 'OLDC3')).toMatchObject({ avg: 0, ago: null, rate: null, zero: 25 })
    const lines = averageTsv(averageView(view, periodOf(BIG, 3)!)).split('\n').map((line) => line.split('\t'))
    expect(lines[0]).toEqual(['치료', '하루 평균', '작년 같은 때', '달라진 %', '가장 많이 한 건수', '가장 많이 한 날', '하루 평균 ÷ 가장 많은 날 %', '한 건도 없던 날'])
    expect(lines).toHaveLength(2 + rows.length + more.length)
    expect(lines.every((line) => line.length === 8)).toBe(true)
    expect(lines.find(([name]) => name === '옛 치료 다 (OLDC3)')).toEqual(['옛 치료 다 (OLDC3)', '0.0', expect.stringMatching(/^\d+\.\d$/), '-100.0', '', '', '', String(periodOf(BIG, 3)!.at.length)])
  })
})

describe('REQ-21304 요일마다 하루 평균', () => {
  it('AC-21304.1 요일마다 진료한 날 수로 나누고, 내원 100건당은 그 요일 내원 합으로 나눈다', () => {
    const view = dailyView(small(), EACH)
    const avg = weekdayView(view, periodOf(small(), 1)!, 'avg')
    expect(avg.columns).toEqual(['월', '화', '수', '목', '금', '토'].map((name, i) => ({ weekday: i + 1, name, days: 4 })))
    expect(avg.head!.values).toEqual([40, 30, 20, 20, 30, 10])
    expect(avg.rows.map(({ values }) => values)).toEqual([[4, 3, 0, 2, 3, 1], [3, 1, 1, 1, 1, 1]])
    const per = weekdayView(view, periodOf(small(), 1)!, 'per')
    expect(per.head).toBeNull()
    expect(per.rows[0]!.values).toEqual([10, 10, 0, 10, 10, 10])
    near(per.rows[1]!.values[0]!, (12 / 160) * 100)
  })

  it('AC-21304.2 가장 많은 요일과 가장 적은 요일을 주고(같은 숫자로 보이는 요일은 모두), 모두 같으면 없다', () => {
    const view = dailyView(small(), EACH)
    const [dosu, jusa] = weekdayView(view, periodOf(small(), 1)!, 'avg').rows
    expect([dosu!.high, dosu!.low]).toEqual([[0], [2]])
    expect([jusa!.high, jusa!.low]).toEqual([[0], [1, 2, 3, 4, 5]])
    const flat = small(undefined, NOV.filter(open).map((day) => ({ day, counts: { DOSU: 2 } })))
    const row = weekdayView(dailyView(flat, EACH), periodOf(flat, 1)!, 'avg').rows[0]!
    expect([row.high, row.low]).toEqual([[], []])
    // 한 달에 한 번뿐이라 어느 요일도 0.1건이 안 된다: 화면에는 모두 0.0이라 표시가 없다
    const long = dailyView(BIG, codeUnit(RX_NAMES))
    const once = { ...long, rows: [{ key: 'ONE', name: '드문 치료', values: BIG.days.map(({ day }) => (day === '2026-05-06' ? 1 : 0)) }] }
    const rare = weekdayView(once, periodOf(BIG, 12)!, 'avg').rows[0]!
    expect(rare.values[2]).toBeGreaterThan(0)
    expect([rare.high, rare.low]).toEqual([[], []])
    expect(dailyGrid(once, 'avg').rows[0]!.peak).toBeNull()
    expect(talkDaily(once, 'ONE', periodOf(BIG, 12)!).join(' ')).not.toMatch(/0\.0건\).*0\.0건\)|가장 높은 달/)
  })

  it('AC-21304.1 내원을 모르는 날이 든 요일은 내원 100건당이 없고, 내원 평균은 아는 날로만 센다', () => {
    const rows = NOV.map((day) => (day === '2026-11-03' ? paid(day, null) : novRow(day)))
    const book = small(rows)
    const period = periodOf(book, 1)!
    const view = dailyView(book, EACH)
    expect(weekdayView(view, period, 'per').rows[0]!.values).toEqual([10, null, 0, 10, 10, 10])
    expect(weekdayView(view, period, 'avg').head!.values[1]).toBe(30)
    expect(weekdayView(view, period, 'avg').rows[0]!.values[1]).toBe(3)
  })

  it('AC-21304.1 일요일에 진료했으면 일요일도 있고, 표 글은 보이는 숫자와 같다', () => {
    const rows = NOV.map((day) => (day === '2026-11-08' ? paid(day, 5) : novRow(day)))
    const book = small(rows, [...NOV.filter(open).map(novCounts), { day: '2026-11-08', counts: { DOSU: 1 } }].sort((a, b) => (a.day < b.day ? -1 : 1)))
    const grid = weekdayView(dailyView(book, EACH), periodOf(book, 1)!, 'avg')
    expect(grid.columns.at(-1)).toEqual({ weekday: 7, name: '일', days: 1 })
    expect(weekdayTsv(grid).split('\n')).toEqual([
      '치료\t월 (4일)\t화 (4일)\t수 (4일)\t목 (4일)\t금 (4일)\t토 (4일)\t일 (1일)',
      '내원\t40.0\t30.0\t20.0\t20.0\t30.0\t10.0\t5.0',
      '도수 (DOSU)\t4.0\t3.0\t0.0\t2.0\t3.0\t1.0\t1.0',
      'JUSA\t3.0\t1.0\t1.0\t1.0\t1.0\t1.0\t0.0',
    ])
  })
})

describe('REQ-21305 환자가 몰리는 날', () => {
  it('AC-21305.1 내원 수로 네 묶음, 치료마다 하루 평균과 붐비는 날 ÷ 한산한 날', () => {
    // 내원 24일: 10×4 20×8 30×8 40×4 → 경계 20 · 30 · 30
    const crowd = crowdView(dailyView(small(), EACH), periodOf(small(), 1)!)!
    expect(crowd.groups).toEqual([
      { name: '한산한 날', min: 10, max: 10, days: 4 },
      { name: '보통보다 적은 날', min: 20, max: 20, days: 8 },
      { name: '붐비는 날', min: 30, max: 40, days: 12 },
    ])
    near(crowd.head.values[2]!, 400 / 12)
    near(crowd.head.times, 400 / 12 / 10)
    const [dosu, jusa] = crowd.rows
    expect(dosu!.values).toEqual([1, 1, 40 / 12])
    near(dosu!.times, 40 / 12)
    near(jusa!.times, 20 / 12)
    expect(crowdTsv(crowd).split('\n')).toEqual([
      '치료\t한산한 날 (10건, 4일)\t보통보다 적은 날 (20건, 8일)\t붐비는 날 (30~40건, 12일)\t붐비는 날 ÷ 한산한 날',
      '내원\t10.0\t20.0\t33.3\t3.3',
      '도수 (DOSU)\t1.0\t1.0\t3.3\t3.3',
      'JUSA\t1.0\t1.0\t1.6\t1.6',
    ])
  })

  it('AC-21305.2 내원이 모두 같거나 날이 적으면 나누지 않고, 내원을 모르는 날은 뺀다', () => {
    const same = small(NOV.map((day) => (open(day) ? paid(day, 20) : shut(day))))
    expect(crowdView(dailyView(same, EACH), periodOf(same, 1)!)).toBeNull()
    const none = small(NOV.map((day) => (open(day) ? paid(day, null) : shut(day))))
    expect(crowdView(dailyView(none, EACH), periodOf(none, 1)!)).toBeNull()
    const some = small(NOV.map((day) => (day === '2026-11-30' ? paid(day, null) : novRow(day))))
    const crowd = crowdView(dailyView(some, EACH), periodOf(some, 1)!)!
    expect(crowd.groups.reduce((sum, { days }) => sum + days, 0)).toBe(23)
  })

  it('AC-21305.1 한산한 날에 한 건도 없던 치료는 배수가 없다', () => {
    const book = small(undefined, NOV.filter(open).map((day) => ({ day, counts: { DOSU: nameOf(day) === '토' ? 0 : 1 } })))
    expect(crowdView(dailyView(book, EACH), periodOf(book, 1)!)!.rows[0]!.times).toBeNull()
  })
})

describe('REQ-21306 하루 치료량 성적표', () => {
  it('AC-21306.1 새 달부터 13달, 덜 끝난 달은 며칠까지인지, 숫자 셋', () => {
    const avg = dailyGrid(BIG_VIEW, 'avg')
    expect(avg.months.map(({ month }) => month)).toEqual(['2026-12', '2026-11', '2026-10', '2026-09', '2026-08', '2026-07', '2026-06', '2026-05', '2026-04', '2026-03', '2026-02', '2026-01', '2025-12'])
    expect(avg.months[0]).toMatchObject({ partial: true, until: 24, lack: 0 })
    expect(avg.months[1]).toMatchObject({ partial: false, lack: 0 })
    expect(avg.head!.name).toBe('내원')
    const zero = dailyGrid(BIG_VIEW, 'zero')
    expect(zero.head).toBeNull()
    expect(zero.rows.every(({ peak }) => peak === null)).toBe(true)
    const best = dailyGrid(BIG_VIEW, 'best')
    const dosu = best.rows.find(({ name }) => name === '도수치료')!
    expect(dosu.values.every((n) => Number.isInteger(n))).toBe(true)
    const small1 = dailyGrid(dailyView(small(), EACH), 'zero')
    expect(small1.rows.map(({ values }) => values)).toEqual([[4], [0]])
    expect(dailyGrid(dailyView(small(), EACH), 'best').rows.map(({ values }) => values)).toEqual([[4], [9]])
  })

  it('AC-21306.1 하루도 모르는 달은 모름이고 표 글에서는 빈칸이다', () => {
    const blank = eachDay({ from: '2026-10-01', to: '2026-10-31' }).filter((day) => nameOf(day) !== '일')
    const grid = dailyGrid(dailyView(big(blank), GROUPS), 'avg')
    const at = grid.months.findIndex(({ month }) => month === '2026-10')
    expect(grid.months[at]!.lack).toBe(blank.length)
    expect(grid.rows.every(({ values }) => values[at] === null)).toBe(true)
    // 하루도 모르는 기간은 0일이 아니라 모름이다(표 글에서는 빈칸)
    const dark = dailyView(big(eachDay({ from: '2026-11-01', to: '2026-11-30' }).filter((day) => nameOf(day) !== '일')), GROUPS)
    const none = averageView(dark, periodOf(dark.book, 1)!)
    expect(none.head).toMatchObject({ avg: null, best: null, share: null, zero: null })
    expect(averageTsv(none).split('\n')[1]).toBe(`내원${'\t'.repeat(7)}`)
    const lines = gridTsv(grid).split('\n').map((line) => line.split('\t'))
    expect(lines[0]!.slice(0, 4)).toEqual(['치료', '2026-12 (24일까지)', '2026-11', `2026-10 (모르는 날 ${blank.length}일)`])
    expect(lines[1]![3]).toBe('')
    expect(lines[1]![2]).toMatch(/^\d+\.\d$/)
  })

  it('AC-21306.2 빠짐없이 아는 끝난 달이 셋 이상이면 가장 높은 달을 주고, 덜 끝난 달은 뽑지 않는다', () => {
    const grid = dailyGrid(BIG_VIEW, 'avg')
    for (const { values, peak } of [grid.head!, ...grid.rows]) {
      const whole = values.slice(1) as number[]
      expect(peak).toBe(grid.months[1 + whole.indexOf(Math.max(...whole))]!.month)
    }
    expect(dailyGrid(dailyView(small(), EACH), 'avg').rows[0]!.peak).toBeNull()
  })
})

describe('REQ-21307 하루에 몇 건 했나', () => {
  it('AC-21307.1 0건은 따로, 나머지는 같은 너비 여덟 칸까지이고 더하면 진료한 날 수다', () => {
    const period = periodOf(small(), 1)!
    const dosu = detailOf(dailyView(small(), EACH), 'DOSU', period)
    expect(dosu.bins).toEqual([
      { from: 0, to: 0, days: 4 },
      { from: 1, to: 1, days: 4 },
      { from: 2, to: 2, days: 4 },
      { from: 3, to: 3, days: 8 },
      { from: 4, to: 4, days: 4 },
    ])
    const jusa = detailOf(dailyView(small(), EACH), 'JUSA', period)
    expect(jusa.bins).toEqual([
      { from: 0, to: 0, days: 0 },
      { from: 1, to: 2, days: 23 },
      { from: 3, to: 4, days: 0 },
      { from: 5, to: 6, days: 0 },
      { from: 7, to: 8, days: 0 },
      { from: 9, to: 10, days: 1 },
    ])
    const long = periodOf(BIG, 12)!
    for (const { key } of BIG_VIEW.rows) {
      const { bins, days } = detailOf(BIG_VIEW, key, long)
      expect(bins.length).toBeLessThanOrEqual(9)
      expect(days).toBe(long.at.length)
      expect(bins.reduce((sum, bin) => sum + bin.days, 0)).toBe(long.at.length)
    }
  })

  it('AC-21307.2 가장 많이 한 다섯 날, 같으면 새 날부터, 0건인 날은 없다', () => {
    const period = periodOf(small(), 1)!
    const { top } = detailOf(dailyView(small(), EACH), 'DOSU', period)
    expect(top).toEqual([
      { day: '2026-11-30', count: 4, visits: 40 },
      { day: '2026-11-16', count: 4, visits: 40 },
      { day: '2026-11-09', count: 4, visits: 40 },
      { day: '2026-11-02', count: 4, visits: 40 },
      { day: '2026-11-27', count: 3, visits: 30 },
    ])
    const few = small(undefined, NOV.filter(open).map((day) => ({ day, counts: { DOSU: day === '2026-11-04' ? 2 : 0 } })))
    expect(detailOf(dailyView(few, EACH), 'DOSU', periodOf(few, 1)!)).toMatchObject({ top: [{ day: '2026-11-04', count: 2, visits: 20 }], bins: [{ from: 0, days: 23 }, { from: 1, to: 1, days: 0 }, { from: 2, to: 2, days: 1 }] })
  })
})

describe('REQ-21308 보고할 내용', () => {
  const lines = (book = small(), key = 'DOSU', count: 1 | 3 | 12 = 1) => talkDaily(dailyView(book, EACH), key, periodOf(book, count)!)

  it('AC-21308.1 셀 수 있는 것만 문장으로, 숫자는 다른 칸과 같다', () => {
    expect(lines()).toEqual([
      '도수 (DOSU): 2026년 11월 하루 평균 2.1건이에요.',
      '가장 많이 한 날은 11월 30일(월) 4건이에요. 하루 평균은 그 54.1%예요.',
      '하루 평균이 가장 많은 요일은 월요일(4.0건), 가장 적은 요일은 수요일(0.0건)이에요.',
      '환자가 몰리는 날은 한산한 날보다 내원이 3.3배, 이 치료는 3.3배예요.',
      '진료한 24일 가운데 한 건도 없던 날은 4일이에요.',
    ])
  })

  it('AC-21308.1 작년 같은 때 · 가장 높은 달까지 말하고, 권하는 말 · 예상은 없다', () => {
    const row = averageView(BIG_VIEW, periodOf(BIG, 3)!).rows[0]!
    const said = talkDaily(BIG_VIEW, row.key, periodOf(BIG, 3)!)
    expect(said[0]).toMatch(/^도수치료: 2026년 9월 ~ 11월 하루 평균 \d+\.\d건이에요\. 작년 같은 때 \d+\.\d건보다 \d+\.\d% (늘었어요|줄었어요)\.$/)
    const { peak, values } = dailyGrid(BIG_VIEW, 'avg').rows[0]!
    const at = dailyGrid(BIG_VIEW, 'avg').months.findIndex(({ month }) => month === peak)
    expect(said.at(-1)).toBe(`빠짐없이 저장된 끝난 12달 가운데 하루 평균이 가장 높은 달은 ${peak!.slice(0, 4)}년 ${Number(peak!.slice(5))}월(${(Math.trunc(values[at]! * 10) / 10).toFixed(1)}건)이에요.`)
    expect(said.join(' ')).not.toMatch(/하세요|좋겠|예상|늘리|줄이/)
    // 모르는 날이 든 달은 견준 달 수에도 들지 않는다
    const fog = dailyView(big(['2026-05-06', '2026-07-07']), GROUPS)
    expect(talkDaily(fog, row.key, periodOf(fog.book, 3)!).at(-1)).toContain('빠짐없이 저장된 끝난 10달 가운데')
  })

  it('AC-21308.1 가장 많은 · 가장 적은 요일이 여럿이면 모두 말한다', () => {
    const book = small(undefined, NOV.filter(open).map((day) => ({ day, counts: { DOSU: '월화수'.includes(nameOf(day)) ? 2 : 0 } })))
    expect(lines(book)).toContain('하루 평균이 가장 많은 요일은 월 · 화 · 수요일(2.0건), 가장 적은 요일은 목 · 금 · 토요일(0.0건)이에요.')
  })

  it('AC-21308.1 모르는 날을 뺐으면 그렇게 말하고, 한 건도 없는 기간은 그 말만 한다', () => {
    const rows = NOV.map((day) => (day === '2026-11-02' ? paid(day, 40, false) : novRow(day)))
    const fog = small(rows, NOV.filter((day) => open(day) && day !== '2026-11-02').map(novCounts))
    expect(lines(fog)[0]).toBe('도수 (DOSU): 2026년 11월 하루 평균 2.0건이에요(모르는 날 1일을 뺀 값).')
    const none = small(undefined, NOV.filter(open).map((day) => ({ day, counts: { DOSU: 0, JUSA: 1 } })))
    expect(lines(none)).toEqual(['도수 (DOSU): 2026년 11월에는 한 건도 없었어요.'])
    const gone = small(rows, NOV.filter((day) => open(day) && day !== '2026-11-02').map((day) => ({ day, counts: { DOSU: 0, JUSA: 1 } })))
    expect(lines(gone)).toEqual(['도수 (DOSU): 2026년 11월에는 한 건도 없었어요(모르는 날 1일은 뺐어요).'])
  })
})

describe('AC-21308.2 표 글', () => {
  it('AC-21308.2 치료 이름에 줄바꿈이나 탭이 들어 있어도 칸이 밀리지 않는다', () => {
    const names = codeUnit(new Map([['DOSU', '도수\n치료\t30분']]))
    const view = dailyView(small(), names)
    const period = periodOf(small(), 1)!
    const texts = [averageTsv(averageView(view, period)), weekdayTsv(weekdayView(view, period, 'avg')), crowdTsv(crowdView(view, period)!), gridTsv(dailyGrid(view, 'avg'))]
    for (const text of texts) {
      const table = text.split('\n').map((line) => line.split('\t'))
      expect(table).toHaveLength(4)
      expect(new Set(table.map((line) => line.length)).size).toBe(1)
      expect(table[2]![0]).toBe('도수 치료 30분 (DOSU)')
    }
  })
})

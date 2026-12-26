import { describe, expect, it } from 'vitest'
import type { RevenueCodeTotal, RevenueDayCodeRow } from '@/types/revenue'
import { eachDay } from '@/lib/analytics/dates'
import { groupTreatments } from '../../treatments'
import { diffDays } from '../check'
import { madeRow, madeYears } from '../fixture'
import { codeUnit, groupUnit, lackOf, linesIn, makeBook, regroup, REST_CODE_NAME, rxRanges, rxSpanOf, visitsIn, type RxBook, type RxSum } from './book'
import { madeDayCodes, madeSaved, madeTotals, RX_GROUPS, RX_NAMES } from './fixture'
import { moverRanges, moversOf, splitChange } from './movers'
import { priceOf } from './price'
import { shareOf } from './share'
import { peakOf, rxTable, rxTsv, valueOf } from './table'
import { talkRx } from './talk'
import { startedOf, stoppedOf } from './turnover'

// 처방 보기 셈(specs/stats-deep-rx TASK-1). 숫자 · 처방 이름은 모두 지어낸 값이다

const END = '2026-12-24'
const YEARS = madeYears()
const CODES = madeDayCodes(YEARS)
const won = (n: number) => `${String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',')}원`
const some = (count: number, amount: number, blind = false): RxSum => ({ count, won: blind ? 0 : amount, priced: blind ? 0 : count, blind })

function bookOf(rows = YEARS, codes: readonly RevenueDayCodeRow[] = CODES, blank: readonly string[] = [], lastDay = END): RxBook {
  const sales = madeSaved(rows, blank)
  const span = rxSpanOf(sales, lastDay)!
  return makeBook(sales, span, new Map(rxRanges(span).map((range) => [range, madeTotals(codes, range)])))
}
const BOOK = bookOf()
const byCode = codeUnit(RX_NAMES)
const byGroup = groupUnit(RX_GROUPS)

describe('처방 숫자 규칙 (REQ-21102)', () => {
  it('AC-21101.2 읽을 범위는 저장된 달마다(25달까지) 하나와, 덜 끝난 달을 견줄 같은 날까지 둘이다', () => {
    const ranges = rxRanges({ end: END, first: '2024-12' })
    expect(ranges).toHaveLength(27)
    expect(ranges[0]).toEqual({ from: '2026-12-01', to: END })
    expect(ranges[24]).toEqual({ from: '2024-12-01', to: '2024-12-31' })
    expect(ranges.slice(25)).toEqual([
      { from: '2025-12-01', to: '2025-12-24' },
      { from: '2026-11-01', to: '2026-11-24' },
    ])
    expect(rxRanges({ end: '2026-11-30', first: '2020-01' })).toHaveLength(25)
    expect(rxRanges({ end: END, first: '2026-11' })).toEqual([
      { from: '2026-12-01', to: END },
      { from: '2026-11-01', to: '2026-11-30' },
      { from: '2026-11-01', to: '2026-11-24' },
    ])
  })

  it('AC-21102.1 대문자 · 소문자만 다른 코드는 한 처방으로 합치고, 합은 저장된 줄의 합과 같다', () => {
    const range = { from: '2026-11-01', to: '2026-11-30' }
    const raw = madeTotals(CODES, range)
    const [big, small] = [raw.find(({ code }) => code === 'MM051')!, raw.find(({ code }) => code === 'mm051')!]
    const lines = linesIn(BOOK, range)
    expect(lines.get('MM051')).toEqual(some(big.count + small.count, big.amount + small.amount))
    expect(lines.has('mm051')).toBe(false)
    const all = [...lines.values()]
    expect(all.reduce((sum, { won: n }) => sum + n, 0)).toBe(raw.reduce((sum, { amount }) => sum + amount, 0))
    expect(byCode.nameOf('MM051')).toBe('견인 치료 (MM051)')
    expect(byCode.nameOf('ZZZ')).toBe('ZZZ')
    expect(byCode.nameOf('_REST')).toBe(REST_CODE_NAME)
  })

  it('AC-21102.2 묶음은 치료별 매출 카드와 같은 숫자이고, 모두 더하면 처방 하나씩의 합과 같다', () => {
    const range = { from: '2026-11-01', to: '2026-11-30' }
    const lines = regroup(linesIn(BOOK, range), byGroup)
    const card = groupTreatments(madeTotals(CODES, range).map((row) => ({ ...row, name: null })), [...RX_GROUPS])
    expect(card.map(({ name }) => name).toSorted()).toEqual(['그 밖 처방', '도수치료', '주사', '충격파'])
    for (const { name, amount, count, rest } of card) {
      const key = [...lines.keys()].find((one) => (rest ? one === byGroup.aside : byGroup.nameOf(one) === name))!
      expect(lines.get(key), name).toEqual(some(count, amount))
    }
    expect(byGroup.nameOf(byGroup.aside!)).toBe('묶음에 없는 처방')
    const sum = (map: ReadonlyMap<string, RxSum>) => [...map.values()].reduce((n, one) => n + one.won, 0)
    expect(sum(lines)).toBe(sum(linesIn(BOOK, range)))
  })

  it('AC-21102.3 날 줄이 없거나 처방 줄 없이 저장된 진료한 날은 모르는 날이다. 쉰 날은 처방 줄이 없어도 아는 날이다', () => {
    const book = bookOf(YEARS.filter(({ date }) => date !== '2026-11-04'), CODES, ['2026-11-05', '2026-11-08'])
    expect(lackOf(book, { from: '2026-11-01', to: '2026-11-30' })).toBe(2)
    expect(lackOf(book, { from: '2026-10-01', to: '2026-10-31' })).toBe(0)
    const view = moversOf(book, moverRanges('2026-11', 'year', END), byCode)
    expect(view).toEqual({ absent: false, lack: 2 })
    expect(peakOf(rxTable(book, byCode), rxTable(book, byCode).rows[0]!, 'count')).not.toBe('2026-11')
  })

  it('AC-21102.4 금액을 모르는 줄이 든 처방은 건수만 세고 금액 견줌에서 빼며 몇 가지인지 알려 준다', () => {
    const codes = CODES.map((row): RevenueDayCodeRow => (row[1] === 'CRYO' && row[0] === '2026-12-02' ? [row[0], row[1], row[2], null, 1] : row))
    const book = bookOf(YEARS, codes)
    const table = rxTable(book, byCode)
    const row = [...table.rows, ...table.more].find(({ key }) => key === 'CRYO')!
    expect(valueOf(row.sums[0]!, 100, 'won')).toBeNull()
    expect(valueOf(row.sums[0]!, 100, 'price')).toBeNull()
    expect(valueOf(row.sums[0]!, 100, 'count')).toBeGreaterThan(0)
    expect(table.blind).toBe(1)
    const view = moversOf(book, moverRanges('2026-12', 'year', END), byCode)
    if ('lack' in view) throw new Error('견줄 수 있어야 한다')
    expect(view.blind).toBe(1)
    expect(view.moves.some(({ key }) => key === 'CRYO')).toBe(false)
  })

  // 묶음 '주사' 안의 C-arm 하나가 금액을 모른다
  const foggy = (day: string) => CODES.map((row): RevenueDayCodeRow => (row[1] === 'CARM1' && row[0] === day ? [row[0], row[1], row[2], null, 1] : row))
  const month = (from: string, to: string, code: string) => CODES.filter((row) => row[1] === code && row[0] >= from && row[0] <= to)
  const total = (rows: readonly RevenueDayCodeRow[]) => ({ count: rows.reduce((n, row) => n + row[2], 0), won: rows.reduce((n, row) => n + row[3]!, 0) })

  it('AC-21102.2 · AC-21102.4 금액을 모르는 처방이 묶음 안에 있어도 그 처방만 빠지고, 묶음으로 더한 금액은 처방 하나씩과 같다', () => {
    const book = bookOf(YEARS, foggy('2026-12-02'))
    const [each, grouped] = [rxTable(book, byCode), rxTable(book, byGroup)]
    expect(grouped.all.sums).toEqual(each.all.sums)
    expect([each.blind, grouped.blind]).toEqual([1, 1])
    const shot = grouped.rows.find(({ name }) => name === '주사')!.sums[0]!
    const [carm, rest] = [total(month('2026-12-01', END, 'CARM1')), total([...month('2026-12-01', END, 'LA222'), ...month('2026-12-01', END, 'NEWA1')])]
    expect(shot).toEqual({ count: carm.count + rest.count, won: rest.won, priced: rest.count, blind: false })
    // 한 건 값은 금액을 아는 건수로만 나눈다
    expect(valueOf(shot, 100, 'price')).toBe(Math.floor(rest.won / rest.count))
    const [a, b] = [byCode, byGroup].map((unit) => moversOf(book, moverRanges('2026-12', 'year', END), unit))
    if ('lack' in a! || 'lack' in b!) throw new Error('견줄 수 있어야 한다')
    expect([b!.before, b!.now, b!.blind]).toEqual([a!.before, a!.now, 1])
    expect(a!.now).toBe(each.all.sums[0]!.won)
  })

  it('AC-21102.4 금액을 모르는 처방뿐인 묶음은 금액이 –이고, 그런 달은 금액 최고로 뽑지 않는다', () => {
    const only = CODES.map((row): RevenueDayCodeRow => (row[1] === 'ESWT1' && row[0] === '2025-12-03' ? [row[0], row[1], row[2], null, 1] : row))
    const table = rxTable(bookOf(YEARS, only), byGroup)
    const row = table.rows.find(({ name }) => name === '충격파')!
    expect(valueOf(row.sums[12]!, 100, 'won')).toBeNull()
    expect(peakOf(rxTable(BOOK, byGroup), rxTable(BOOK, byGroup).all, 'won')).not.toBeNull()
    const best = peakOf(rxTable(BOOK, byGroup), rxTable(BOOK, byGroup).all, 'won')!
    const day = CODES.find((one) => one[1] === 'CARM1' && one[0].startsWith(best))![0]
    expect(peakOf(rxTable(bookOf(YEARS, foggy(day)), byGroup), rxTable(bookOf(YEARS, foggy(day)), byGroup).all, 'won')).not.toBe(best)
  })

  it('AC-21102.1 저장된 첫 달보다 앞은 달이 없고, 끝 날은 저장된 마지막 날과 끝난 날 가운데 이른 날이다', () => {
    const sales = madeSaved(YEARS.filter(({ date }) => date >= '2026-10-15'))
    expect(rxSpanOf(sales, END)).toEqual({ end: END, first: '2026-10' })
    expect(rxSpanOf(sales, '2026-12-10')).toEqual({ end: '2026-12-10', first: '2026-10' })
    expect(rxSpanOf([], END)).toBeNull()
    const book = bookOf(YEARS.filter(({ date }) => date >= '2026-10-15'))
    expect(book.months).toEqual(['2026-12', '2026-11', '2026-10'])
    expect(lackOf(book, { from: '2026-10-01', to: '2026-10-31' })).toBe(14)
  })
})

describe('늘고 준 처방 (REQ-21103)', () => {
  it('AC-21103.2 건수 몫과 값 몫의 합은 금액 차이와 1원까지 같다', () => {
    expect(splitChange(some(120, 4_200_001), some(150, 5_430_000))).toEqual({ byCount: 1_050_000, byPrice: 179_999, won: 1_229_999 })
    expect(splitChange(some(7, 100), some(6, 101))).toEqual({ byCount: -14, byPrice: 15, won: 1 })
    expect(splitChange(some(0, 0), some(3, 900))).toEqual({ byCount: 900, byPrice: 0, won: 900 })
    expect(splitChange(some(3, 900), some(0, 0))).toEqual({ byCount: -900, byPrice: 0, won: -900 })
    expect(Object.is(splitChange(some(9, 1), some(8, 1)).byCount, -0)).toBe(false)
  })

  it('AC-21103.1 덜 끝난 달은 같은 날까지, 끝난 달은 달끼리 견준다', () => {
    expect(moverRanges('2026-12', 'year', END)).toEqual({ before: { from: '2025-12-01', to: '2025-12-24' }, now: { from: '2026-12-01', to: END } })
    expect(moverRanges('2026-12', 'month', END)).toEqual({ before: { from: '2026-11-01', to: '2026-11-24' }, now: { from: '2026-12-01', to: END } })
    expect(moverRanges('2026-10', 'month', END)).toEqual({ before: { from: '2026-09-01', to: '2026-09-30' }, now: { from: '2026-10-01', to: '2026-10-31' } })
  })

  it.each([
    ['처방 하나씩', byCode],
    ['묶음', byGroup],
  ])('AC-21103.3 보이는 줄과 그 밖을 모두 더하면 처방 금액 차이와 같다 — %s', (_, unit) => {
    for (const back of ['year', 'month'] as const) {
      const ranges = moverRanges('2026-12', back, END)
      const view = moversOf(BOOK, ranges, unit)
      if ('lack' in view) throw new Error('견줄 수 있어야 한다')
      const amount = (range: typeof ranges.now) => madeTotals(CODES, range).reduce((sum, row) => sum + row.amount, 0)
      expect([view.before, view.now]).toEqual([amount(ranges.before), amount(ranges.now)])
      expect(view.up.length).toBeLessThanOrEqual(6)
      expect(view.up.every(({ won: n }, i) => n > 0 && (i === 0 || n <= view.up[i - 1]!.won))).toBe(true)
      expect(view.down.every(({ won: n }, i) => n < 0 && (i === 0 || n >= view.down[i - 1]!.won))).toBe(true)
      expect([...view.up, ...view.down].reduce((sum, one) => sum + one.won, 0) + view.rest.won).toBe(view.now - view.before)
      expect(view.up.length + view.down.length + view.rest.kinds).toBe(view.moves.length)
      expect(view.total.won).toBe(view.now - view.before)
      for (const one of [view.total, view.rest]) expect(one.byCount + one.byPrice).toBe(one.won)
      expect([...view.up, ...view.down].reduce((sum, one) => sum + one.byCount, view.rest.byCount)).toBe(view.total.byCount)
    }
  })

  it('AC-21103.1 도수 30분이 가장 많이 줄고 새 주사가 늘어난 것이 보인다. 앞에 없던 처방은 앞 건수가 0이다', () => {
    const view = moversOf(BOOK, moverRanges('2026-12', 'year', END), byCode)
    if ('lack' in view) throw new Error('견줄 수 있어야 한다')
    expect(view.down[0]!.key).toBe('MT030')
    expect(view.up.find(({ key }) => key === 'NEWA1')!.from.count).toBe(0)
    expect(moversOf(BOOK, moverRanges('2024-12', 'year', END), byCode)).toEqual({ absent: true, lack: 0 })
  })

  it('AC-21102.3 저장된 첫 달보다 앞은 모르는 날로 세지 않고 달 자체가 없는 것으로 본다', () => {
    const young = bookOf(YEARS.filter(({ date }) => date >= '2026-11-01'))
    expect(moversOf(young, moverRanges('2026-12', 'year', END), byCode)).toEqual({ absent: true, lack: 0 })
    expect('lack' in moversOf(young, moverRanges('2026-12', 'month', END), byCode)).toBe(false)
  })
})

describe('처방 성적표 (REQ-21104)', () => {
  const table = rxTable(BOOK, byCode)

  it('AC-21104.1 최근 13달 금액이 큰 열다섯과 그 밖 · 모두 줄이고, 모두 줄은 달마다 처방 금액의 합이다', () => {
    expect(table.months.map(({ month }) => month)).toEqual(['2026-12', '2026-11', '2026-10', '2026-09', '2026-08', '2026-07', '2026-06', '2026-05', '2026-04', '2026-03', '2026-02', '2026-01', '2025-12'])
    expect(table.months.map(({ partial }) => partial)).toEqual([true, ...Array.from({ length: 12 }, () => false)])
    expect(table.rows).toHaveLength(15)
    expect(table.more).toHaveLength(22 - 15)
    table.months.forEach(({ range }, i) => {
      const raw = madeTotals(CODES, range)
      expect(table.all.sums[i]).toEqual(some(raw.reduce((n, row) => n + row.count, 0), raw.reduce((n, row) => n + row.amount, 0)))
      const shown = [...table.rows, table.rest!].reduce((n, { sums }) => n + sums[i]!.won, 0)
      expect(shown).toBe(table.all.sums[i]!.won)
    })
    expect(table.rest!.name).toBe('그 밖 7가지')
  })

  it('AC-21104.1 묶음으로 보면 묶음에 없는 처방이 맨 뒤 한 줄이고 그 밖은 없다', () => {
    const groups = rxTable(BOOK, byGroup)
    expect(groups.rows.at(-1)!.name).toBe('묶음에 없는 처방')
    expect(groups.rows).toHaveLength(4)
    expect(groups.rest).toBeNull()
  })

  it('AC-21104.1 한 건 값은 금액 ÷ 건수(버림), 내원 100건당은 건수 ÷ 내원 × 100이다', () => {
    expect(valueOf(some(3, 100), 50, 'price')).toBe(33)
    expect(valueOf(some(0, 0), 50, 'price')).toBeNull()
    expect(valueOf(some(3, 100), 50, 'per')).toBe(6)
    expect(valueOf(some(3, 100), null, 'per')).toBeNull()
    expect(valueOf(some(3, 100), 0, 'per')).toBeNull()
    expect(table.months[1]!.visits).toBe(YEARS.filter(({ date }) => date.startsWith('2026-11')).reduce((n, { visits }) => n + visits!, 0))
    expect(visitsIn(bookOf(YEARS.map((row) => (row.date === '2026-11-03' ? { ...row, visits: null } : row))), { from: '2026-11-01', to: '2026-11-30' })).toBeNull()
  })

  it('AC-21104.2 최고는 빠짐없이 아는 끝난 달 셋 이상에서만 있고, 값이 모두 같으면 없다', () => {
    const row = table.rows.find(({ key }) => key === 'MT030')!
    const counts = row.sums.slice(1).map(({ count }) => count)
    expect(peakOf(table, row, 'count')).toBe(table.months[1 + counts.indexOf(Math.max(...counts))]!.month)
    const short = rxTable(bookOf(YEARS.filter(({ date }) => date >= '2026-10-01')), byCode)
    expect(peakOf(short, short.rows[0]!, 'won')).toBeNull()
    expect(peakOf(table, table.rows.find(({ key }) => key === 'CARM1')!, 'price')).toBeNull()
  })

  it('AC-21104.1 처방을 하루도 모르는 달은 0이 아니라 빈칸이다', () => {
    const blank = eachDay({ from: '2026-10-01', to: '2026-10-31' })
    const holed = rxTable(bookOf(YEARS.filter(({ date }) => !date.startsWith('2026-10')), CODES.filter(([day]) => !day.startsWith('2026-10')), blank), byCode)
    expect(holed.months[2]).toMatchObject({ month: '2026-10', empty: true })
    expect(rxTsv(holed, 'count').split('\n').slice(1).every((line) => line.split('\t')[3] === '')).toBe(true)
    expect(holed.months.filter(({ empty }) => empty)).toHaveLength(1)
  })

  it('AC-21104.3 표 복사 글은 처방 모두이고 금액은 원 단위 정수, 모르는 칸은 빈칸이다', () => {
    const lines = rxTsv(table, 'won').split('\n').map((line) => line.split('\t'))
    expect(lines[0]).toEqual(['처방', '2026-12 (24일까지)', ...table.months.slice(1).map(({ month }) => month)])
    expect(lines).toHaveLength(1 + 22 + 1)
    const cell = lines.find(([name]) => name === '도수치료 30분 (MT030)')!
    expect(cell.slice(1)).toEqual(table.rows.find(({ key }) => key === 'MT030')!.sums.map(({ won: n }) => String(n)))
    expect(lines.at(-1)![0]).toBe('모두')
    const price = rxTsv(table, 'price').split('\n').map((line) => line.split('\t'))
    expect(price.find(([name]) => name === '새 검사 나 (NEWB2)')!.slice(1, 5)).toEqual(['30000', '30000', '', ''])
    expect(rxTsv(table, 'per').split('\n')[1]!.split('\t')[1]).toMatch(/^\d+\.\d$/)
  })
})

describe('새로 시작한 · 안 하게 된 처방 (REQ-21105)', () => {
  it('AC-21105.1 최근 여섯 달에 처음 나온 처방을 금액 차례로 센다', () => {
    const count = (code: string) => CODES.filter((row) => row[1] === code).reduce((n, row) => n + row[2], 0)
    expect(startedOf(BOOK)).toEqual([
      { key: 'NEWA1', month: '2026-09', count: count('NEWA1'), won: count('NEWA1') * 90_000 },
      { key: 'NEWB2', month: '2026-11', count: count('NEWB2'), won: count('NEWB2') * 30_000 },
    ])
  })

  it('AC-21105.2 석 달 넘게 없고 그 앞 12달에 12건 이상이던 처방을 센다', () => {
    const list = CODES.filter((row) => row[1] === 'OLDC3' && row[0] >= '2025-09-01')
    const count = list.reduce((n, row) => n + row[2], 0)
    expect(stoppedOf(BOOK)).toEqual([{ key: 'OLDC3', month: '2026-07', count, won: count * 25_000 }])
    const few = CODES.filter((row) => row[1] !== 'OLDC3' || row[0] < '2025-09-04')
    expect(stoppedOf(bookOf(YEARS, few))).toEqual([])
  })

  it('AC-21105.3 앞 달이 모자라거나 모르는 날이 있으면 말하지 않는다', () => {
    expect(startedOf(bookOf(YEARS.filter(({ date }) => date >= '2025-08-01')))).toBeNull()
    expect(startedOf(bookOf(YEARS.filter(({ date }) => date >= '2025-07-01')))).toHaveLength(2)
    expect(startedOf(bookOf(YEARS, CODES, ['2025-03-04']))).toBeNull()
    expect(stoppedOf(bookOf(YEARS, CODES, ['2025-03-04']))).toHaveLength(1)
    expect(stoppedOf(bookOf(YEARS, CODES, ['2026-10-06']))).toBeNull()
    expect(stoppedOf(bookOf(YEARS.filter(({ date }) => date >= '2025-10-01')))).toBeNull()
  })
})

describe('몇 가지 처방에 몰렸나 (REQ-21106)', () => {
  it('AC-21106.1 큰 처방 1 · 3 · 5 · 10가지의 금액, 절반을 채우는 수, 쓴 가짓수', () => {
    const { now, before, five } = shareOf(BOOK)!
    const raw = madeTotals(CODES, { from: '2025-12-01', to: '2026-11-30' })
    const each = new Map<string, number>()
    for (const { code, amount } of raw) each.set(code.toUpperCase(), (each.get(code.toUpperCase()) ?? 0) + amount)
    const all = [...each.values()].reduce((n, one) => n + one, 0)
    each.delete('_REST')
    const sorted = [...each.values()].sort((a, b) => b - a)
    expect(now.won).toBe(all)
    expect(now.tops.map(({ n, won: sum }) => [n, sum])).toEqual([1, 3, 5, 10].map((n) => [n, sorted.slice(0, n).reduce((sum, one) => sum + one, 0)]))
    const half = sorted.findIndex((_, i) => sorted.slice(0, i + 1).reduce((sum, one) => sum + one, 0) * 2 >= all) + 1
    expect(now.half).toBe(half)
    expect(now.kinds).toBe(each.size)
    expect(before!.kinds).toBe(19)
    expect(five).toHaveLength(5)
    expect(five[0]!.won).toBe(sorted[0])
    expect(five[0]!.beforeWon).toBeGreaterThan(0)
  })

  it('AC-21106.2 끝난 12달이 모자라면 없고, 그 앞 12달만 모자라면 이번 것만 있다', () => {
    expect(shareOf(bookOf(YEARS.filter(({ date }) => date >= '2026-01-01')))).toBeNull()
    expect(shareOf(bookOf(YEARS, CODES, ['2026-05-06']))).toBeNull()
    expect(shareOf(bookOf(YEARS, CODES, ['2025-05-07']))!.before).toBeNull()
  })
})

describe('한 건 값이 달라진 처방 (REQ-21107)', () => {
  it('AC-21107.1 석 달과 작년 같은 석 달의 한 건 값이 3% 이상 달라진 처방을 금액 몫이 큰 차례로', () => {
    const { lines: list, blind } = priceOf(BOOK)!
    expect(blind).toBe(0)
    expect(list.map(({ key }) => key)).toEqual(['ESWT1', 'AA157', 'AA154'])
    const { from, to, pct, byPrice } = list[0]!
    expect(from.won / from.count).toBe(60_000)
    expect(to.won / to.count).toBeGreaterThan(63_000)
    expect(pct).toBeCloseTo(((to.won / to.count - from.won / from.count) / (from.won / from.count)) * 100, 9)
    expect(byPrice).toBe(splitChange(from, to).byPrice)
  })

  it('AC-21107.1 정확히 3%는 들어가고 30건보다 적으면 빠진다', () => {
    const totals = (code: string, count: number, amount: number): RevenueCodeTotal => ({ code, count, amount, missing: false })
    const sales = madeSaved()
    const span = rxSpanOf(sales, END)!
    const book = makeBook(sales, span, new Map(rxRanges(span).map((range) => {
      const now = range.from >= '2026-09-01' && range.from <= '2026-11-01'
      return [range, [totals('A', 10, now ? 10_300 : 10_000), totals('B', 10, now ? 10_299 : 10_000), totals('C', 9, now ? 9_900 : 9_000)]]
    })))
    expect(priceOf(book)!.lines.map(({ key }) => key)).toEqual(['A'])
  })

  it('AC-21107.2 작년 석 달이 모자라거나 모르는 날이 있으면 없다', () => {
    expect(priceOf(bookOf(YEARS.filter(({ date }) => date >= '2025-10-01')))).toBeNull()
    expect(priceOf(bookOf(YEARS, CODES, ['2025-10-14']))).toBeNull()
    expect(priceOf(bookOf(YEARS, CODES, ['2025-08-12']))).not.toBeNull()
  })
})

describe('원장님께 보고할 내용 (REQ-21108)', () => {
  it('AC-21108.1 문장의 숫자는 다른 칸과 같고 권하는 말이 없다', () => {
    const lines = talkRx({ book: BOOK, unit: byCode, names: byCode, won })
    const view = moversOf(BOOK, moverRanges('2026-12', 'year', END), byCode)
    if ('lack' in view) throw new Error('견줄 수 있어야 한다')
    expect(lines).toHaveLength(5)
    expect(lines[0]).toContain(`12월 1~24일 처방 금액은 ${won(view.now)}이에요. 작년 같은 때 ${won(view.before)}보다 `)
    const up = view.moves.find(({ key, won: n }) => n > 0 && key !== '_REST')!
    expect(lines[1]).toBe(`가장 많이 늘어난 처방 — ${byCode.nameOf(up.key)}: ${up.from.count}건에서 ${up.to.count}건이 됐고 금액은 ${won(up.won)} 늘었어요.`)
    expect(lines[2]).toBe(`가장 많이 줄어든 처방 — 도수치료 30분 (MT030): ${view.down[0]!.from.count}건에서 ${view.down[0]!.to.count}건이 됐고 금액은 ${won(-view.down[0]!.won)} 줄었어요.`)
    expect(lines[3]).toBe('최근 여섯 달에 새로 시작한 처방은 2가지예요(금액이 큰 차례로 새 주사 가 (NEWA1), 새 검사 나 (NEWB2)).')
    expect(lines[4]).toMatch(/^금액이 큰 처방 다섯 가지가 최근 12달 처방 금액의 \d+\.\d%예요\. 그 앞 12달은 \d+\.\d%였어요\.$/)
    expect(lines.join(' ')).not.toMatch(/하세요|좋겠|예상|추천/)
  })

  it('AC-21108.1 묶음으로 보면 묶음으로 말하고 묶음에 없는 처방은 말하지 않는다. 셀 수 없으면 그 문장이 없다', () => {
    const lines = talkRx({ book: BOOK, unit: byGroup, names: byCode, won })
    expect(lines[2]).toMatch(/^가장 많이 줄어든 묶음 — 도수치료: /)
    expect(lines.join(' ')).not.toContain('묶음에 없는 처방')
    const young = bookOf(YEARS.filter(({ date }) => date >= '2026-11-01'))
    expect(talkRx({ book: young, unit: byCode, names: byCode, won })).toEqual([`12월 1~24일 처방 금액은 ${won([...linesIn(young, { from: '2026-12-01', to: END }).values()].reduce((n, one) => n + one.won, 0))}이에요.`])
  })
})

describe('금액을 모르는 처방과 보고할 내용 (REQ-21108)', () => {
  it('AC-21108.1 이번 달에 금액을 모르는 처방이 있으면 합계 문장에 몇 가지를 뺀 값인지 적는다', () => {
    const codes = CODES.map((row): RevenueDayCodeRow => (row[1] === 'CARM1' && row[0] === '2026-12-02' ? [row[0], row[1], row[2], null, 1] : row))
    const book = bookOf(YEARS, codes)
    for (const unit of [byCode, byGroup]) expect(talkRx({ book, unit, names: byCode, won })[0]).toBe(`12월 1~24일 처방 금액은 ${won(rxTable(book, unit).all.sums[0]!.won)}이에요(금액을 모르는 처방 1가지를 뺀 값).`)
  })

  it('AC-21102.4 몰림은 두 12달에서 저마다 뺀 수를, 한 건 값은 견주지 못한 수를 센다. 뺀 것이 있는 비중은 말하지 않는다', () => {
    const lost = (code: string, day: string) => bookOf(YEARS, CODES.map((row): RevenueDayCodeRow => (row[1] === code && row[0] === day ? [row[0], row[1], row[2], null, 1] : row)))
    const share = (book: RxBook) => [shareOf(book)!.now.blind, shareOf(book)!.before!.blind]
    const said = (book: RxBook) => talkRx({ book, unit: byCode, names: byCode, won }).find((line) => line.startsWith('금액이 큰 처방 다섯'))
    const [early, late] = [lost('MT030', '2025-03-04'), lost('ESWT1', '2026-10-07')]
    expect([share(BOOK), share(early), share(late)]).toEqual([[0, 0], [0, 1], [1, 0]])
    expect(said(early)).toMatch(/^금액이 큰 처방 다섯 가지가 최근 12달 처방 금액의 \d+\.\d%예요\.$/)
    expect(said(late)).toBeUndefined()
    expect(priceOf(late)).toMatchObject({ blind: 1 })
    expect(priceOf(late)!.lines.map(({ key }) => key)).toEqual(['AA157', 'AA154'])
    expect(priceOf(early)).toMatchObject({ blind: 0 })
  })

  it('AC-21108.1 작년 처방 하나만 금액을 몰라도 이번 달 금액은 성적표의 모두와 같고, 작년과 견준 말은 하지 않는다', () => {
    const codes = CODES.map((row): RevenueDayCodeRow => (row[1] === 'CARM1' && row[0] === '2025-12-03' ? [row[0], row[1], row[2], null, 1] : row))
    const book = bookOf(YEARS, codes)
    for (const unit of [byCode, byGroup]) expect(talkRx({ book, unit, names: byCode, won })[0]).toBe(`12월 1~24일 처방 금액은 ${won(rxTable(book, unit).all.sums[0]!.won)}이에요.`)
  })
})

describe('비트와 맞춰 보기에 처방까지 (REQ-21109)', () => {
  const range = { from: '2026-12-01', to: '2026-12-03' }
  const days = [madeRow('2026-12-01', 50, 5, { insurer: 1, copay: 1, noncovered: 1, other: 0 }), madeRow('2026-12-02', 40, 4, { insurer: 2, copay: 1, noncovered: 1, other: 0 }), madeRow('2026-12-03', 0, 0, { insurer: 0, copay: 0, noncovered: 0, other: 0 })]
  const bit: RevenueDayCodeRow[] = [['2026-12-01', 'A1', 3, 300, 3], ['2026-12-01', 'B1', 1, null, 1], ['2026-12-02', 'A1', 2, 200, 2]]
  const saved: RevenueDayCodeRow[] = bit.map(([day, code, count, amount]) => [day, code, count, amount])

  it('AC-21109.1 처방 건수 · 금액이 모두 같으면 같은 날이고, 총투여량만 다른 것은 보지 않는다', () => {
    expect(diffDays(days, days, range, { saved, bit, blank: new Set() })).toEqual({ days: 3, saved: 3, diffs: [], unread: [], unsure: [] })
  })

  it('AC-21109.1 하나라도 다르거나 한쪽에만 있으면 처방 몇 가지가 다른지 알려 준다', () => {
    const other: RevenueDayCodeRow[] = [['2026-12-01', 'A1', 3, 301], ['2026-12-01', 'B1', 2, null], ['2026-12-01', 'C1', 1, 10], ['2026-12-02', 'A1', 2, 200]]
    expect(diffDays(days, days, range, { saved: other, bit, blank: new Set() }).diffs).toEqual([{ day: '2026-12-01', missing: false, changes: [{ name: '처방', from: null, to: 3, rx: 'differ' }] }])
  })

  it('AC-21109.1 대문자 · 소문자만 다른 코드는 한 처방으로 합쳐 견준다', () => {
    const mixed: RevenueDayCodeRow[] = [['2026-12-01', 'a1', 1, 100], ['2026-12-01', 'A1', 2, 200], ['2026-12-01', 'b1', 1, null], ['2026-12-02', 'a1', 2, 200]]
    expect(diffDays(days, days, range, { saved: mixed, bit, blank: new Set() }).diffs).toEqual([])
    const off = mixed.with(3, ['2026-12-02', 'a1', 2, 201])
    expect(diffDays(days, days, range, { saved: off, bit, blank: new Set() }).diffs).toEqual([{ day: '2026-12-02', missing: false, changes: [{ name: '처방', from: null, to: 1, rx: 'differ' }] }])
  })

  it('AC-21109.1 저장된 처방 금액이 비트에서는 비어 있으면 덮지 않고 견주지 않은 날로 센다', () => {
    const known: RevenueDayCodeRow[] = [['2026-12-01', 'A1', 3, 300], ['2026-12-01', 'B1', 1, 50], ['2026-12-02', 'A1', 2, 200]]
    expect(diffDays(days, days, range, { saved: known, bit, blank: new Set() })).toEqual({ days: 2, saved: 2, diffs: [], unread: [], unsure: ['2026-12-01'] })
  })

  it('AC-21109.2 처방 줄 없이 저장된 진료한 날은 접수 · 금액이 같아도 다른 날이고, 쉰 날은 아니다', () => {
    const blank = new Set(['2026-12-01', '2026-12-03'])
    expect(diffDays(days, days, range, { saved: saved.slice(2), bit, blank }).diffs).toEqual([{ day: '2026-12-01', missing: false, changes: [{ name: '처방', from: null, to: 2, rx: 'fill' }] }])
  })

  it('AC-21109.1 처방 줄을 주지 않으면 지금처럼 날 줄만 견준다', () => {
    expect(diffDays(days, days, range).diffs).toEqual([])
  })
})

import { describe, expect, it } from 'vitest'
import type { RevenueDayCodeRow } from '@/types/revenue'
import { madeYears } from '../fixture'
import { codeUnit, groupUnit, rxSpanOf, type RxUnit } from '../rx/book'
import { madeSaved, madeTotals, RX_GROUPS, RX_NAMES } from '../rx/fixture'
import { averageView } from './average'
import { dailyView, makeDaily, orderRange, periodOf } from './book'
import { madeCounts, madeDaily } from './fixture'
import { dailyGrid } from './grid'
import { crowdView, detailOf, weekdayView } from './spread'

// 다시 세기(spec stats-deep-daily AC-21309.1): 이 폴더의 셈을 쓰지 않고 날마다 처방 줄에서 바로 다시 센 값과 여섯 칸 숫자가 모두 같다.
// 실제 비트 값으로 하는 같은 견줌은 배포 전에 저장소 밖에서 한다(숫자는 저장소에 넣지 않는다)

const END = '2026-12-24'
const YEARS = madeYears()
const CODES = madeDaily(YEARS)
const span = rxSpanOf(madeSaved(YEARS), END)!
const BOOK = makeDaily(madeSaved(YEARS), span, madeCounts(CODES), madeTotals(CODES, orderRange(span)))

const OPEN = YEARS.filter((row) => row.visits !== 0).map((row) => ({ day: row.date, visits: row.visits! }))
const weekday = (day: string) => new Date(`${day}T12:00:00Z`).getUTCDay() || 7
const codesOf = (key: string, unit: RxUnit): readonly string[] => {
  if (unit.by === 'code') return [key]
  const taken = new Set<string>()
  const lists = [...RX_GROUPS].sort((a, b) => a.sortOrder - b.sortOrder).map(({ codes }) => codes.map((code) => code.toUpperCase()).filter((code) => !taken.has(code) && taken.add(code)))
  return lists[Number(key)]!
}
/** 그 치료의 그날 건수(줄을 하나하나 더한다) */
const tally = new Map<string, number>()
for (const [day, code, count] of CODES as readonly RevenueDayCodeRow[]) tally.set(`${day} ${code.toUpperCase()}`, (tally.get(`${day} ${code.toUpperCase()}`) ?? 0) + count)
const onDay = (codes: readonly string[], day: string) => codes.reduce((sum, code) => sum + (tally.get(`${day} ${code}`) ?? 0), 0)

const SPANS = { 1: ['2026-11-01', '2026-11-30', '2025-11-01', '2025-11-30'], 3: ['2026-09-01', '2026-11-30', '2025-09-01', '2025-11-30'], 12: ['2025-12-01', '2026-11-30', '2024-12-01', '2025-11-30'] } as const
const daysIn = (from: string, to: string) => OPEN.filter(({ day }) => day >= from && day <= to)
const sum = (list: readonly number[]) => list.reduce((a, b) => a + b, 0)

for (const [name, unit] of [['묶음', groupUnit(RX_GROUPS)], ['처방 하나씩', codeUnit(RX_NAMES)]] as const) {
  const view = dailyView(BOOK, unit)
  describe.each([1, 3, 12] as const)(`AC-21309.1 ${name} · 끝난 %i달`, (count) => {
    const [from, to, agoFrom, agoTo] = SPANS[count]
    const days = daysIn(from, to)
    const ago = daysIn(agoFrom, agoTo)
    const period = periodOf(BOOK, count)!
    const list = (key: string, on = days) => on.map(({ day }) => onDay(codesOf(key, unit), day))

    it('AC-21309.1 치료마다 하루 평균 · 작년 · 가장 많이 한 날 · 한 건도 없던 날', () => {
      const { head, rows, more } = averageView(view, period)
      expect(head.avg).toBeCloseTo(sum(days.map(({ visits }) => visits)) / days.length, 9)
      expect(head.ago).toBeCloseTo(sum(ago.map(({ visits }) => visits)) / ago.length, 9)
      const all = [...rows, ...more]
      expect(all.length).toBeGreaterThan(2)
      for (const row of all) {
        const mine = list(row.key)
        const most = Math.max(...mine)
        expect(row.avg, row.name).toBeCloseTo(sum(mine) / days.length, 9)
        expect(row.ago, row.name).toBeCloseTo(sum(list(row.key, ago)) / ago.length, 9)
        expect(row.zero, row.name).toBe(mine.filter((n) => n === 0).length)
        expect(row.best, row.name).toEqual(most === 0 ? null : { day: days[mine.lastIndexOf(most)]!.day, count: most })
      }
      // 빠뜨린 치료가 없다: 줄마다 더한 건수 = 날마다 줄의 합
      const wanted = CODES.filter(([day, code]) => day >= from && day <= to && code !== '_REST' && (unit.by === 'code' || RX_GROUPS.some(({ codes }) => codes.some((one) => one.toUpperCase() === code.toUpperCase()))))
      expect(sum(all.map(({ avg }) => avg! * days.length))).toBeCloseTo(sum(wanted.map(([, , n]) => n)), 6)
    })

    it('AC-21309.1 요일마다(하루 평균 · 내원 100건당)', () => {
      for (const measure of ['avg', 'per'] as const) {
        const { columns, rows, more } = weekdayView(view, period, measure)
        for (const row of [...rows, ...more])
          columns.forEach((column, i) => {
            const mine = days.filter(({ day }) => weekday(day) === column.weekday)
            expect(column.days).toBe(mine.length)
            const done = sum(list(row.key, mine))
            expect(row.values[i], `${row.name} ${column.name}`).toBeCloseTo(measure === 'avg' ? done / mine.length : (done / sum(mine.map(({ visits }) => visits))) * 100, 9)
          })
        expect(sum(columns.map((column) => column.days))).toBe(days.length)
      }
    })

    it('AC-21309.1 환자가 몰리는 날 · 하루에 몇 건 했나', () => {
      const { groups, head, rows, more } = crowdView(view, period)!
      const parts = groups.map(({ min, max }) => days.filter(({ visits }) => visits >= min && visits <= max))
      expect(parts.map((part) => part.length)).toEqual(groups.map((group) => group.days))
      expect(sum(parts.map((part) => part.length))).toBe(days.length)
      parts.forEach((part, i) => expect(head.values[i]).toBeCloseTo(sum(part.map(({ visits }) => visits)) / part.length, 9))
      for (const row of [...rows, ...more]) {
        parts.forEach((part, i) => expect(row.values[i], row.name).toBeCloseTo(sum(list(row.key, part)) / part.length, 9))
        const { bins, top } = detailOf(view, row.key, period)
        for (const bin of bins) expect(bin.days, row.name).toBe(list(row.key).filter((n) => n >= bin.from && n <= bin.to).length)
        expect(top.map((one) => one.count)).toEqual(list(row.key).filter((n) => n > 0).sort((a, b) => b - a).slice(0, 5))
        for (const one of top) expect([one.count, one.visits]).toEqual([onDay(codesOf(row.key, unit), one.day), days.find(({ day }) => day === one.day)!.visits])
      }
    })
  })

  it(`AC-21309.1 ${name} · 13달 성적표`, () => {
    for (const measure of ['avg', 'best', 'zero'] as const) {
      const { months, rows, more } = dailyGrid(view, measure)
      expect(months).toHaveLength(13)
      for (const row of [...rows, ...more])
        months.forEach(({ month }, i) => {
          const mine = OPEN.filter(({ day }) => day.startsWith(month)).map(({ day }) => onDay(codesOf(row.key, unit), day))
          const want = measure === 'avg' ? sum(mine) / mine.length : measure === 'best' ? Math.max(...mine) : mine.filter((n) => n === 0).length
          expect(row.values[i], `${row.name} ${month}`).toBeCloseTo(want, 9)
        })
    }
  })
}

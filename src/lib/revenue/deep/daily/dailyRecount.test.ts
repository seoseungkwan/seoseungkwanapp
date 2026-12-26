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
import { talkDaily } from './talk'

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
const mean = (list: readonly number[]) => sum(list) / list.length
/** 소수 첫째 자리에서 버린 글자(0 이상) */
const tenth = (n: number) => (Math.floor(n * 10 + 1e-9) / 10).toFixed(1)
/** 달라진 %: 버린 글자에 부호 */
const moved = (now: number, ago: number) => (ago === 0 ? null : Number(tenth((Math.abs(now - ago) / ago) * 100)) * (now < ago ? -1 : 1))
/** 그 글자로 보이는 칸들 */
const showing = (list: readonly number[], n: number) => list.flatMap((one, i) => (tenth(one) === tenth(n) ? [i] : []))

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
      const came = days.map(({ visits }) => visits)
      expect(head.avg).toBeCloseTo(mean(came), 9)
      expect(head.ago).toBeCloseTo(mean(ago.map(({ visits }) => visits)), 9)
      expect(head).toMatchObject({ rate: moved(mean(came), mean(ago.map(({ visits }) => visits))), zero: 0, best: { day: days[came.lastIndexOf(Math.max(...came))]!.day, count: Math.max(...came) } })
      const all = [...rows, ...more]
      expect(all.length).toBeGreaterThan(2)
      for (const row of all) {
        const mine = list(row.key)
        const most = Math.max(...mine)
        expect(row.avg, row.name).toBeCloseTo(sum(mine) / days.length, 9)
        expect(row.ago, row.name).toBeCloseTo(sum(list(row.key, ago)) / ago.length, 9)
        expect(row.rate, row.name).toBe(moved(mean(mine), mean(list(row.key, ago))))
        if (most === 0) expect(row.share, row.name).toBeNull()
        else expect(tenth(row.share!), row.name).toBe(tenth((mean(mine) / most) * 100))
        expect(row.zero, row.name).toBe(mine.filter((n) => n === 0).length)
        expect(row.best, row.name).toEqual(most === 0 ? null : { day: days[mine.lastIndexOf(most)]!.day, count: most })
      }
      // 빠뜨린 치료가 없다: 줄마다 더한 건수 = 날마다 줄의 합
      const wanted = CODES.filter(([day, code]) => day >= from && day <= to && code !== '_REST' && (unit.by === 'code' || RX_GROUPS.some(({ codes }) => codes.some((one) => one.toUpperCase() === code.toUpperCase()))))
      expect(sum(all.map(({ avg }) => avg! * days.length))).toBeCloseTo(sum(wanted.map(([, , n]) => n)), 6)
    })

    it('AC-21309.1 요일마다(하루 평균 · 내원 100건당)', () => {
      for (const measure of ['avg', 'per'] as const) {
        const { columns, head, rows, more } = weekdayView(view, period, measure)
        const came = columns.map((column) => mean(days.filter(({ day }) => weekday(day) === column.weekday).map(({ visits }) => visits)))
        if (measure === 'per') expect(head).toBeNull()
        else head!.values.forEach((value, i) => expect(value).toBeCloseTo(came[i]!, 9))
        for (const row of [...(head === null ? [] : [head]), ...rows, ...more]) {
          const values = row.values as number[]
          const flat = tenth(Math.max(...values)) === tenth(Math.min(...values))
          expect([row.high, row.low], row.name).toEqual(flat ? [[], []] : [showing(values, Math.max(...values)), showing(values, Math.min(...values))])
        }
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
      // 넷으로 나누는 경계를 따로 만든다: 내원이 적은 날부터 줄 세워 1/4 · 2/4 · 3/4 자리 값부터 다음 묶음
      const line = days.map(({ visits }) => visits).sort((a, b) => a - b)
      const cuts = [1, 2, 3].map((n) => line[Math.floor((line.length * n) / 4)]!)
      const names = ['한산한 날', '보통보다 적은 날', '보통보다 많은 날', '붐비는 날']
      const all = names.map((name, i) => ({ name, list: days.filter(({ visits }) => cuts.filter((cut) => visits >= cut).length === i) })).filter((part) => part.list.length > 0)
      const parts = all.map((part) => part.list)
      expect(groups).toEqual(all.map(({ name, list }) => ({ name, min: Math.min(...list.map(({ visits }) => visits)), max: Math.max(...list.map(({ visits }) => visits)), days: list.length })))
      expect(sum(parts.map((part) => part.length))).toBe(days.length)
      const timesOf = (values: readonly number[]) => (values[0] === 0 ? null : values.at(-1)! / values[0]!)
      const heads = parts.map((part) => mean(part.map(({ visits }) => visits)))
      heads.forEach((value, i) => expect(head.values[i]).toBeCloseTo(value, 9))
      expect(head.times).toBeCloseTo(timesOf(heads)!, 9)
      for (const row of [...rows, ...more]) {
        parts.forEach((part, i) => expect(row.values[i], row.name).toBeCloseTo(sum(list(row.key, part)) / part.length, 9))
        const times = timesOf(parts.map((part) => mean(list(row.key, part))))
        if (times === null) expect(row.times, row.name).toBeNull()
        else expect(row.times, row.name).toBeCloseTo(times, 9)
        const { bins, top } = detailOf(view, row.key, period)
        for (const bin of bins) expect(bin.days, row.name).toBe(list(row.key).filter((n) => n >= bin.from && n <= bin.to).length)
        expect(top.map((one) => one.count)).toEqual(list(row.key).filter((n) => n > 0).sort((a, b) => b - a).slice(0, 5))
        for (const one of top) expect([one.count, one.visits]).toEqual([onDay(codesOf(row.key, unit), one.day), days.find(({ day }) => day === one.day)!.visits])
      }
    })
  })

  it(`AC-21309.1 · AC-21308.1 ${name} · 보고할 내용의 숫자`, () => {
    const [from, to, agoFrom, agoTo] = SPANS[3]
    const [days, ago] = [daysIn(from, to), daysIn(agoFrom, agoTo)]
    const quiet = [...new Set(OPEN.map(({ day }) => day.slice(0, 7)))].sort().reverse().slice(1, 13)
    for (const row of view.rows) {
      const on = (list: typeof days) => list.map(({ day }) => onDay(codesOf(row.key, unit), day))
      const [mine, was] = [on(days), on(ago)]
      const said = talkDaily(view, row.key, periodOf(BOOK, 3)!)
      if (sum(mine) === 0) {
        expect(said).toEqual([`${row.name}: 2026년 9월 ~ 11월에는 한 건도 없었어요.`])
        continue
      }
      const rate = moved(mean(mine), mean(was))
      expect(said[0]).toBe(`${row.name}: 2026년 9월 ~ 11월 하루 평균 ${tenth(mean(mine))}건이에요.${rate === null ? '' : ` 작년 같은 때 ${tenth(mean(was))}건${rate === 0 ? said[0]!.split(/작년 같은 때 [\d.]+건/)[1] : `보다 ${tenth(Math.abs(rate))}% ${rate > 0 ? '늘었어요.' : '줄었어요.'}`}`}`)
      const most = Math.max(...mine)
      const [, month, date] = days[mine.lastIndexOf(most)]!.day.split('-').map(Number)
      expect(said[1]).toContain(`${month}월 ${date}일(`)
      expect(said[1]).toContain(`${most}건이에요. 하루 평균은 그 ${tenth((mean(mine) / most) * 100)}%예요.`)
      const zero = mine.filter((n) => n === 0).length
      expect(said.some((line) => line === `진료한 ${days.length}일 가운데 한 건도 없던 날은 ${zero}일이에요.`)).toBe(zero > 0)
      const months = quiet.map((one) => ({ one, avg: mean(on(OPEN.filter(({ day }) => day.startsWith(one)))) }))
      const top = months.reduce((a, b) => (b.avg > a.avg ? b : a))
      const flat = months.every(({ avg }) => tenth(avg) === tenth(top.avg))
      expect(said.at(-1)!.startsWith('빠짐없이')).toBe(!flat)
      if (!flat) expect(said.at(-1)).toBe(`빠짐없이 저장된 끝난 12달 가운데 하루 평균이 가장 높은 달은 ${top.one.slice(0, 4)}년 ${Number(top.one.slice(5))}월(${tenth(top.avg)}건)이에요.`)
    }
  })

  it(`AC-21309.1 ${name} · 13달 성적표`, () => {
    for (const measure of ['avg', 'best', 'zero'] as const) {
      const { months, head, rows, more } = dailyGrid(view, measure)
      expect(months).toHaveLength(13)
      if (measure === 'zero') expect(head).toBeNull()
      else
        months.forEach(({ month }, i) => {
          const came = OPEN.filter(({ day }) => day.startsWith(month)).map(({ visits }) => visits)
          expect(head!.values[i], `내원 ${month}`).toBeCloseTo(measure === 'avg' ? mean(came) : Math.max(...came), 9)
        })
      // 가장 높은 달: 끝난 열두 달에서, 화면에 모두 같은 숫자로 보이면 없다
      for (const row of [...(head === null ? [] : [head]), ...rows, ...more]) {
        const whole = row.values.slice(1) as number[]
        const max = Math.max(...whole)
        expect(row.peak, row.name).toBe(measure === 'zero' || whole.every((one) => tenth(one) === tenth(max)) ? null : months[1 + whole.indexOf(max)]!.month)
      }
      for (const row of [...rows, ...more])
        months.forEach(({ month }, i) => {
          const mine = OPEN.filter(({ day }) => day.startsWith(month)).map(({ day }) => onDay(codesOf(row.key, unit), day))
          const want = measure === 'avg' ? sum(mine) / mine.length : measure === 'best' ? Math.max(...mine) : mine.filter((n) => n === 0).length
          expect(row.values[i], `${row.name} ${month}`).toBeCloseTo(want, 9)
        })
    }
  })
}

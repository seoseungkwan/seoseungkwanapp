import { describe, expect, it } from 'vitest'
import type { RevenueDayCodeRow, RevenueDayRow } from '@/types/revenue'
import { madeYears } from '../fixture'
import { codeUnit, groupUnit, makeBook, rxRanges, rxSpanOf, type RxUnit } from './book'
import { madeDayCodes, madeSaved, madeTotals, RX_GROUPS, RX_NAMES } from './fixture'
import { moverRanges, moversOf } from './movers'
import { priceOf } from './price'
import { shareOf } from './share'
import { peakOf, rxTable, valueOf, type RxMeasure } from './table'
import { startedOf, stoppedOf } from './turnover'

// 처방 보기 여섯 칸을 저장소 셈 없이 날마다 처방 줄에서 처음부터 다시 센다(specs/stats-deep-rx AC-21109.3).
// 아래 '다시 세기'는 날짜도 Date로만 다루고 lib의 셈을 부르지 않는다. 자료는 모두 지어낸 값이다

const DAY = 86_400_000
const text = (ms: number) => new Date(ms).toISOString().slice(0, 10)
const dates = (from: string, to: string) => {
  const list: string[] = []
  for (let ms = Date.parse(`${from}T00:00:00Z`); ms <= Date.parse(`${to}T00:00:00Z`); ms += DAY) list.push(text(ms))
  return list
}
const back = (month: string, n: number) => new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)) - 1 - n, 1)).toISOString().slice(0, 7)
const lastOf = (month: string) => new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 0)).toISOString().slice(0, 10)
const GROUP_OF: Record<string, string> = { MT030: '도수치료', MT060: '도수치료', ESWT1: '충격파', CARM1: '주사', LA222: '주사', NEWA1: '주사' }

type Tally = Map<string, { n: number; won: number }>

function recount(rows: readonly RevenueDayRow[], codes: readonly RevenueDayCodeRow[], blank: readonly string[], end: string) {
  const rowOf = new Map(rows.map((row) => [row.date, row]))
  const first = rows.map(({ date }) => date).sort()[0]!.slice(0, 7)
  const last = (month: string) => (lastOf(month) < end ? lastOf(month) : end)
  const months = Array.from({ length: 25 }, (_, i) => back(end.slice(0, 7), i)).filter((month) => month >= first)
  const tally = (from: string, to: string, name: (code: string) => string = (code) => code.toUpperCase()): Tally => {
    const sum: Tally = new Map()
    for (const [day, code, n, won] of codes) {
      if (day < from || day > to) continue
      const key = name(code)
      const was = sum.get(key) ?? { n: 0, won: 0 }
      sum.set(key, { n: was.n + n, won: was.won + won! })
    }
    return sum
  }
  const lost = (from: string, to: string) => dates(from, to).filter((day) => {
    const row = rowOf.get(day)
    return row === undefined || (blank.includes(day) && row.visits !== 0)
  }).length
  const seen = (from: string, to: string) => dates(from, to).filter((day) => rowOf.has(day) && !(blank.includes(day) && rowOf.get(day)!.visits !== 0)).reduce((n, day) => n + rowOf.get(day)!.visits!, 0)
  const full = months.filter((month) => last(month) === lastOf(month))
  return { months, full, last, tally, lost, seen }
}

const YEARS = madeYears()
const LEAP = madeYears({ from: '2026-02-01', to: '2028-02-29', dipFrom: '2027-06-01', seed: 11 })
const CASES = [
  { name: '보통 2년', rows: YEARS, blank: [] as string[], end: '2026-12-24' },
  { name: '윤년 2월 29일에 끝남', rows: LEAP, blank: [] as string[], end: '2028-02-29' },
  { name: '빠진 날 · 처방 줄 없는 날이 섞임', rows: YEARS.filter(({ date }) => date >= '2024-12-16' && date !== '2025-04-09' && date !== '2026-03-10'), blank: ['2025-07-08', '2026-06-04'], end: '2026-12-24' },
]
const cut = (n: number) => Math.trunc(n * 10 + Math.sign(n) * 1e-7) / 10

describe.each(CASES)('AC-21109.3 따로 센 값과 같다 — $name', ({ rows, blank, end }) => {
  // 처방 줄 없이 저장된 날에는 저장된 줄도 없다
  const codes = madeDayCodes(rows).filter(([day]) => !blank.includes(day))
  const sales = madeSaved(rows, blank)
  const span = rxSpanOf(sales, end)!
  const book = makeBook(sales, span, new Map(rxRanges(span).map((range) => [range, madeTotals(codes, range)])))
  const re = recount(rows, codes, blank, end)
  const units: [string, RxUnit, (code: string) => string][] = [
    ['하나씩', codeUnit(RX_NAMES), (code) => code.toUpperCase()],
    ['묶음', groupUnit(RX_GROUPS), (code) => GROUP_OF[code.toUpperCase()] ?? '묶음에 없는 처방'],
  ]

  it.each(units)('AC-21109.3 늘고 준 처방: 달마다 작년 · 지난달과 — %s', (kind, unit, name) => {
    let shown = 0
    for (const month of re.months.slice(0, 13))
      for (const [id, n] of [['year', 12], ['month', 1]] as const) {
        const other = back(month, n)
        const [from, to] = [`${month}-01`, re.last(month)]
        const same = to === lastOf(month) || to.slice(8) > lastOf(other).slice(8) ? lastOf(other) : `${other}-${to.slice(8)}`
        const lack = re.lost(from, to) + (other < re.months.at(-1)! ? dates(`${other}-01`, same).length : re.lost(`${other}-01`, same))
        const view = moversOf(book, moverRanges(month, id, end), unit)
        if (lack > 0) {
          expect(view, `${month} ${id}`).toEqual({ lack })
          continue
        }
        if ('lack' in view) throw new Error(`${month} ${id}`)
        shown++
        const [was, now] = [re.tally(`${other}-01`, same, name), re.tally(from, to, name)]
        for (const key of new Set([...was.keys(), ...now.keys()])) {
          const [a, b] = [was.get(key) ?? { n: 0, won: 0 }, now.get(key) ?? { n: 0, won: 0 }]
          const got = view.moves.find((one) => (kind === '묶음' ? unit.nameOf(one.key) : one.key) === key)!
          expect([got.from.count, got.from.won, got.to.count, got.to.won, got.won], key).toEqual([a.n, a.won, b.n, b.won, b.won - a.won])
          const byCount = a.n === 0 || b.n === 0 ? b.won - a.won : Number((BigInt(b.n - a.n) * BigInt(a.won)) / BigInt(a.n))
          expect([got.byCount, got.byPrice], key).toEqual([byCount, b.won - a.won - byCount])
        }
      }
    expect(shown).toBeGreaterThan(8)
  })

  it.each(units)('AC-21109.3 성적표 13달 × 네 숫자와 최고 달 — %s', (kind, unit, name) => {
    const table = rxTable(book, unit)
    const tallies = table.months.map(({ month }) => re.tally(`${month}-01`, re.last(month), name))
    table.months.forEach(({ month, lack, visits }) => {
      expect(lack, month).toBe(re.lost(`${month}-01`, re.last(month)))
      expect(visits, month).toBe(re.seen(`${month}-01`, re.last(month)))
    })
    const all = [...table.rows, ...table.more]
    expect(all).toHaveLength(new Set(tallies.flatMap((one) => [...one.keys()])).size)
    for (const row of all) {
      const key = kind === '묶음' ? row.name : row.key
      const want = (i: number, measure: RxMeasure) => {
        const { n, won } = tallies[i]!.get(key) ?? { n: 0, won: 0 }
        const visits = re.seen(`${table.months[i]!.month}-01`, re.last(table.months[i]!.month))
        return measure === 'count' ? n : measure === 'won' ? won : measure === 'price' ? (n === 0 ? null : Math.floor(won / n)) : cut((n / visits) * 100)
      }
      for (const measure of ['count', 'won', 'price', 'per'] as const) {
        const got = row.sums.map((sum, i) => valueOf(sum, table.months[i]!.visits, measure))
        expect(got.map((n) => (n === null || measure !== 'per' ? n : cut(n))), `${key} ${measure}`).toEqual(row.sums.map((_, i) => want(i, measure)))
        if (measure === 'per') continue
        const sure = table.months.flatMap(({ month, partial, lack }, i) => (partial || lack > 0 || want(i, measure) === null ? [] : [{ month, value: want(i, measure)! }]))
        const max = Math.max(...sure.map(({ value }) => value))
        const flat = sure.every(({ value }) => value === max)
        expect(peakOf(table, row, measure), `${key} ${measure}`).toBe(sure.length < 3 || flat ? null : sure.find(({ value }) => value === max)!.month)
      }
    }
  })

  it('AC-21109.3 새로 시작한 · 안 하게 된 처방', () => {
    const each = re.months.map((month) => re.tally(`${month}-01`, re.last(month)))
    const loss = re.months.map((month) => re.lost(`${month}-01`, re.last(month)))
    const keys = [...new Set(each.flatMap((one) => [...one.keys()]))].filter((key) => key !== '_REST')
    const sum = (key: string, from: number, to: number) => each.slice(from, to).reduce((s, one) => ({ n: s.n + (one.get(key)?.n ?? 0), won: s.won + (one.get(key)?.won ?? 0) }), { n: 0, won: 0 })
    const started = startedOf(book)
    if (loss.some((n) => n > 0)) expect(started).toBeNull()
    else
      expect(Object.fromEntries(started!.map(({ key, month, count, won }) => [key, [month, count, won]]))).toEqual(
        Object.fromEntries(keys.filter((key) => sum(key, 6, 25).n === 0).map((key) => [key, [re.months.filter((_, i) => each[i]!.has(key)).at(-1), sum(key, 0, 6).n, sum(key, 0, 6).won]])),
      )
    const stopped = stoppedOf(book)
    if (loss.slice(0, 16).some((n) => n > 0)) expect(stopped).toBeNull()
    else
      expect(Object.fromEntries(stopped!.map(({ key, month, count, won }) => [key, [month, count, won]]))).toEqual(
        Object.fromEntries(keys.filter((key) => sum(key, 0, 4).n === 0 && sum(key, 4, 16).n >= 12).map((key) => [key, [re.months.find((_, i) => i >= 4 && each[i]!.has(key)), sum(key, 4, 16).n, sum(key, 4, 16).won]])),
      )
  })

  it('AC-21109.3 몰림과 한 건 값', () => {
    const year = (skip: number) => {
      const list = re.full.slice(skip, skip + 12)
      if (list.length < 12 || re.lost(`${list.at(-1)}-01`, lastOf(list[0]!)) > 0) return null
      return re.tally(`${list.at(-1)}-01`, lastOf(list[0]!))
    }
    const facts = (one: Tally) => {
      const whole = [...one.values()].reduce((n, { won }) => n + won, 0)
      const sorted = [...one].filter(([key]) => key !== '_REST').map(([, { won }]) => won).sort((a, b) => b - a)
      let run = 0
      const half = sorted.findIndex((won) => (run += won) * 2 >= whole) + 1
      return { won: whole, kinds: sorted.length, half, tops: [1, 3, 5, 10].map((n) => ({ n, won: sorted.slice(0, n).reduce((s, one2) => s + one2, 0) })) }
    }
    const [now, before] = [year(0), year(12)]
    const share = shareOf(book)
    if (now === null) expect(share).toBeNull()
    else {
      expect(share!.now).toEqual(facts(now))
      expect(share!.before).toEqual(before === null ? null : facts(before))
      expect(share!.five.map(({ key, won, beforeWon }) => [key, won, beforeWon])).toEqual(
        [...now].filter(([key]) => key !== '_REST').sort((a, b) => b[1].won - a[1].won).slice(0, 5).map(([key, { won }]) => [key, won, before === null ? null : (before.get(key)?.won ?? 0)]),
      )
    }

    const quarter = (skip: number) => {
      const list = re.full.slice(skip, skip + 3)
      return list.length < 3 || re.lost(`${list.at(-1)}-01`, lastOf(list[0]!)) > 0 ? null : re.tally(`${list.at(-1)}-01`, lastOf(list[0]!))
    }
    const [q1, q0] = [quarter(0), quarter(12)]
    const price = priceOf(book)
    if (q1 === null || q0 === null) expect(price).toBeNull()
    else {
      const want = [...q1].flatMap(([key, b]) => {
        const a = q0.get(key)
        if (key === '_REST' || a === undefined || a.n < 30 || b.n < 30 || a.won === 0) return []
        const pct = ((b.won / b.n - a.won / a.n) / (a.won / a.n)) * 100
        return Math.abs(pct) < 3 - 1e-9 ? [] : [[key, [a.n, a.won, b.n, b.won, cut(pct)]] as const]
      })
      expect(Object.fromEntries(price!.map(({ key, from, to, pct }) => [key, [from.count, from.won, to.count, to.won, cut(pct)]]))).toEqual(Object.fromEntries(want))
    }
  })
})

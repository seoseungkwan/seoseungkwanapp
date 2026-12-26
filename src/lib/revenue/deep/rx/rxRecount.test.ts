import { describe, expect, it } from 'vitest'
import type { RevenueDayCodeRow, RevenueDayRow } from '@/types/revenue'
import { madeYears } from '../fixture'
import { codeUnit, groupUnit, makeBook, rxRanges, rxSpanOf, type RxUnit } from './book'
import { madeDayCodes, madeSaved, madeTotals, RX_GROUPS, RX_NAMES } from './fixture'
import { moverRanges, moversOf } from './movers'
import { priceOf } from './price'
import { shareOf } from './share'
import { peakOf, rxTable, valueOf, type RxMeasure } from './table'
import { talkRx } from './talk'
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

/** n = 건수, won = 금액을 아는 처방의 금액, sure = 그 건수, fog = 금액을 모르는 처방 코드들 */
type Cell = { n: number; won: number; sure: number }
type Tally = Map<string, Cell> & { fog?: Set<string> }
const NONE: Cell = { n: 0, won: 0, sure: 0 }

function recount(rows: readonly RevenueDayRow[], codes: readonly RevenueDayCodeRow[], blank: readonly string[], end: string) {
  const rowOf = new Map(rows.map((row) => [row.date, row]))
  const first = rows.map(({ date }) => date).sort()[0]!.slice(0, 7)
  const last = (month: string) => (lastOf(month) < end ? lastOf(month) : end)
  const months = Array.from({ length: 25 }, (_, i) => back(end.slice(0, 7), i)).filter((month) => month >= first)
  /** 그 기간에 금액이 빈 줄이 하나라도 있는 처방 */
  const fogOf = (from: string, to: string) => new Set(codes.filter(([day, , , won]) => day >= from && day <= to && won === null).map(([, code]) => code.toUpperCase()))
  /** skip = 건수까지 아예 빼고 셀 처방 */
  const tally = (from: string, to: string, name: (code: string) => string = (code) => code.toUpperCase(), skip: ReadonlySet<string> = new Set()): Tally => {
    const sum: Tally = new Map()
    const fog = fogOf(from, to)
    for (const [day, code, n, won] of codes) {
      if (day < from || day > to || skip.has(code.toUpperCase())) continue
      const key = name(code)
      const was = sum.get(key) ?? NONE
      const known = !fog.has(code.toUpperCase())
      sum.set(key, { n: was.n + n, won: was.won + (known ? won! : 0), sure: was.sure + (known ? n : 0) })
    }
    return sum
  }
  const lost = (from: string, to: string) => dates(from, to).filter((day) => {
    const row = rowOf.get(day)
    return row === undefined || (blank.includes(day) && row.visits !== 0)
  }).length
  const seen = (from: string, to: string) => dates(from, to).filter((day) => rowOf.has(day) && !(blank.includes(day) && rowOf.get(day)!.visits !== 0)).reduce((n, day) => n + rowOf.get(day)!.visits!, 0)
  const full = months.filter((month) => last(month) === lastOf(month))
  return { months, full, last, tally, lost, seen, fogOf }
}

const YEARS = madeYears()
const LEAP = madeYears({ from: '2026-02-01', to: '2028-02-29', dipFrom: '2027-06-01', seed: 11 })
type Case = { name: string; rows: RevenueDayRow[]; blank: string[]; end: string; fog?: (row: RevenueDayCodeRow) => boolean }
const CASES: Case[] = [
  { name: '보통 2년', rows: YEARS, blank: [] as string[], end: '2026-12-24' },
  { name: '윤년 2월 29일에 끝남', rows: LEAP, blank: [] as string[], end: '2028-02-29' },
  { name: '빠진 날 · 처방 줄 없는 날이 섞임', rows: YEARS.filter(({ date }) => date >= '2024-12-16' && date !== '2025-04-09' && date !== '2026-03-10'), blank: ['2025-07-08', '2026-06-04'], end: '2026-12-24' },
  // 주사 묶음의 하나 · 소문자로 적힌 줄 · 합친 줄에 금액이 빈 날이 하나씩 있다
  { name: '금액을 모르는 줄이 섞임', rows: YEARS, blank: [], end: '2026-12-24', fog: ([day, code]) => `${day} ${code}` === '2026-12-02 CARM1' || `${day} ${code}` === '2026-05-04 mm051' || `${day} ${code}` === '2025-12-09 _REST' },
]
const cut = (n: number) => Math.trunc(n * 10 + Math.sign(n) * 1e-7) / 10

describe.each(CASES)('AC-21109.3 따로 센 값과 같다 — $name', ({ rows, blank, end, fog }) => {
  // 처방 줄 없이 저장된 날에는 저장된 줄도 없다
  const codes = madeDayCodes(rows)
    .filter(([day]) => !blank.includes(day))
    .map((row): RevenueDayCodeRow => (fog?.(row) ? [row[0], row[1], row[2], null, 1] : row))
  const fogged = codes.filter((row) => row[3] === null).length
  const sales = madeSaved(rows, blank)
  const span = rxSpanOf(sales, end)!
  const book = makeBook(sales, span, new Map(rxRanges(span).map((range) => [range, madeTotals(codes, range)])))
  const re = recount(rows, codes, blank, end)
  const units: [string, RxUnit, (code: string) => string][] = [
    ['하나씩', codeUnit(RX_NAMES), (code) => code.toUpperCase()],
    ['묶음', groupUnit(RX_GROUPS), (code) => GROUP_OF[code.toUpperCase()] ?? '묶음에 없는 처방'],
  ]

  it('AC-21109.3 금액이 빈 줄은 정해 둔 자료에만 있다', () => {
    expect(fogged).toBe(fog === undefined ? 0 : 3)
  })

  it.each(units)('AC-21109.3 늘고 준 처방: 달마다 작년 · 지난달과 — %s', (kind, unit, name) => {
    let shown = 0
    for (const month of re.months.slice(0, 13))
      for (const [id, n] of [['year', 12], ['month', 1]] as const) {
        const other = back(month, n)
        const [from, to] = [`${month}-01`, re.last(month)]
        const same = to === lastOf(month) || to.slice(8) > lastOf(other).slice(8) ? lastOf(other) : `${other}-${to.slice(8)}`
        const absent = other < re.months.at(-1)!
        const lack = re.lost(from, to) + (absent ? 0 : re.lost(`${other}-01`, same))
        const view = moversOf(book, moverRanges(month, id, end), unit)
        if (absent || lack > 0) {
          expect(view, `${month} ${id}`).toEqual({ absent, lack })
          continue
        }
        if ('lack' in view) throw new Error(`${month} ${id}`)
        shown++
        const skip = new Set([...re.fogOf(`${other}-01`, same), ...re.fogOf(from, to)])
        const [was, now] = [re.tally(`${other}-01`, same, name, skip), re.tally(from, to, name, skip)]
        const whole = (one: Tally) => [...one.values()].reduce((n, { won }) => n + won, 0)
        expect([view.before, view.now, view.blind], `${month} ${id}`).toEqual([whole(was), whole(now), skip.size])
        expect(view.moves).toHaveLength(new Set([...was.keys(), ...now.keys()]).size)
        for (const key of new Set([...was.keys(), ...now.keys()])) {
          const [a, b] = [was.get(key) ?? NONE, now.get(key) ?? NONE]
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
        const { n, won, sure } = tallies[i]!.get(key) ?? NONE
        const visits = re.seen(`${table.months[i]!.month}-01`, re.last(table.months[i]!.month))
        return measure === 'count' ? n : measure === 'won' ? (n > 0 && sure === 0 ? null : won) : measure === 'price' ? (sure === 0 ? null : Math.floor(won / sure)) : cut((n / visits) * 100)
      }
      for (const measure of ['count', 'won', 'price', 'per'] as const) {
        const got = row.sums.map((sum, i) => valueOf(sum, table.months[i]!.visits, measure))
        expect(got.map((n) => (n === null || measure !== 'per' ? n : cut(n))), `${key} ${measure}`).toEqual(row.sums.map((_, i) => want(i, measure)))
        if (measure === 'per') continue
        const foggy = (i: number) => measure !== 'count' && (tallies[i]!.get(key) ?? NONE).n !== (tallies[i]!.get(key) ?? NONE).sure
        const sure = table.months.flatMap(({ month, partial, lack }, i) => (partial || lack > 0 || foggy(i) || want(i, measure) === null ? [] : [{ month, value: want(i, measure)! }]))
        const max = Math.max(...sure.map(({ value }) => value))
        const flat = sure.every(({ value }) => value === max)
        expect(peakOf(table, row, measure), `${key} ${measure}`).toBe(sure.length < 3 || flat ? null : sure.find(({ value }) => value === max)!.month)
      }
    }
  })

  it.each(units)('AC-21109.3 성적표의 모두 줄은 나누는 법과 상관없이 같다 — %s', (_, unit) => {
    const { all, months } = rxTable(book, unit)
    months.forEach(({ month }, i) => {
      const list = [...re.tally(`${month}-01`, re.last(month)).values()]
      const add = (pick: (one: Cell) => number) => list.reduce((n, one) => n + pick(one), 0)
      expect([all.sums[i]!.count, all.sums[i]!.won, valueOf(all.sums[i]!, null, 'price')], month).toEqual([add(({ n }) => n), add(({ won }) => won), Math.floor(add(({ won }) => won) / add(({ sure }) => sure))])
    })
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
      const blind = [...one.values()].filter(({ sure }) => sure === 0).length
      const whole = [...one.values()].reduce((n, { won }) => n + won, 0)
      const sorted = [...one].filter(([key, { sure }]) => key !== '_REST' && sure > 0).map(([, { won }]) => won).sort((a, b) => b - a)
      let run = 0
      const half = sorted.findIndex((won) => (run += won) * 2 >= whole) + 1
      return { won: whole, kinds: [...one.keys()].filter((key) => key !== '_REST').length, half, tops: [1, 3, 5, 10].map((n) => ({ n, won: sorted.slice(0, n).reduce((s, one2) => s + one2, 0) })), blind }
    }
    const [now, before] = [year(0), year(12)]
    const share = shareOf(book)
    if (now === null) expect(share).toBeNull()
    else {
      expect(share!.now).toEqual(facts(now))
      expect(share!.before).toEqual(before === null ? null : facts(before))
      expect(share!.five.map(({ key, won, beforeWon }) => [key, won, beforeWon])).toEqual(
        [...now].filter(([key, { sure }]) => key !== '_REST' && sure > 0).sort((a, b) => b[1].won - a[1].won).slice(0, 5).map(([key, { won }]) => [key, won, before === null || before.get(key)?.sure === 0 ? null : (before.get(key)?.won ?? 0)]),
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
        if (key === '_REST' || a === undefined || a.n < 30 || b.n < 30 || a.sure === 0 || b.sure === 0 || a.won === 0) return []
        const pct = ((b.won / b.n - a.won / a.n) / (a.won / a.n)) * 100
        return Math.abs(pct) < 3 - 1e-9 ? [] : [[key, [a.n, a.won, b.n, b.won, cut(pct)]] as const]
      })
      expect(Object.fromEntries(price!.lines.map(({ key, from, to, pct }) => [key, [from.count, from.won, to.count, to.won, cut(pct)]]))).toEqual(Object.fromEntries(want))
    }
  })

  it.each(units)('AC-21109.3 보고할 내용의 숫자 — %s', (kind, unit, name) => {
    const money = (n: number) => `${n}원`
    const lines = talkRx({ book, unit, names: codeUnit(RX_NAMES), won: money })
    const [month, year] = [re.months[0]!, back(re.months[0]!, 12)]
    const to = re.last(month)
    const same = to === lastOf(month) || to.slice(8) > lastOf(year).slice(8) ? lastOf(year) : `${year}-${to.slice(8)}`
    const skip = new Set([...re.fogOf(`${year}-01`, same), ...re.fogOf(`${month}-01`, to)])
    const whole = (one: Tally) => [...one.values()].reduce((n, { won }) => n + won, 0)
    const total = whole(re.tally(`${month}-01`, to))
    const [was, now] = [re.tally(`${year}-01`, same, name, skip), re.tally(`${month}-01`, to, name, skip)]
    const fogNow = re.fogOf(`${month}-01`, to).size
    expect(lines[0]).toContain(`처방 금액은 ${total}원이에요${fogNow === 0 ? '' : `(금액을 모르는 처방 ${fogNow}가지를 뺀 값)`}.`)
    if (skip.size > 0) expect(lines[0]).not.toContain('작년')
    else {
      const rate = Math.abs(cut((whole(now) / whole(was) - 1) * 100)).toFixed(1)
      expect(lines[0]).toContain(`작년 같은 때 ${whole(was)}원보다 ${rate}% `)
    }
    const gaps = [...new Set([...was.keys(), ...now.keys()])]
      .filter((key) => key !== '묶음에 없는 처방' && key !== '_REST')
      .map((key) => ({ key, a: was.get(key) ?? NONE, b: now.get(key) ?? NONE }))
      .map((one) => ({ ...one, gap: one.b.won - one.a.won }))
      .sort((x, y) => y.gap - x.gap)
    const label = (key: string) => (kind === '묶음' ? key : `${RX_NAMES.get(key)} (${key})`)
    const [up, down] = [gaps[0]!, gaps.at(-1)!]
    const what = kind === '묶음' ? '묶음' : '처방'
    const said = (one: typeof up, word: string, done: string) => `가장 많이 ${word} ${what} — ${label(one.key)}: ${one.a.n}건에서 ${one.b.n}건이 됐고 금액은 ${Math.abs(one.gap)}원 ${done}.`.replace(/\d{4,}(?=건)/g, (n) => Number(n).toLocaleString('en-US'))
    expect(lines.some((line) => line.startsWith('가장 많이 늘어난'))).toBe(up.gap > 0)
    if (up.gap > 0) expect(lines).toContain(said(up, '늘어난', '늘었어요'))
    expect(lines.some((line) => line.startsWith('가장 많이 줄어든'))).toBe(down.gap < 0)
    if (down.gap < 0) expect(lines).toContain(said(down, '줄어든', '줄었어요'))
    const list = re.full.slice(0, 12)
    const told = lines.find((line) => line.startsWith('금액이 큰 처방 다섯 가지가'))
    if (list.length < 12 || re.lost(`${list.at(-1)}-01`, lastOf(list[0]!)) > 0 || re.fogOf(`${list.at(-1)}-01`, lastOf(list[0]!)).size > 0) expect(told).toBeUndefined()
    else {
      const one = re.tally(`${list.at(-1)}-01`, lastOf(list[0]!))
      const five = [...one].filter(([key]) => key !== '_REST').map(([, { won }]) => won).sort((a, b) => b - a).slice(0, 5).reduce((n, won) => n + won, 0)
      expect(told).toContain(`처방 금액의 ${cut((five / whole(one)) * 100).toFixed(1)}%예요.`)
    }
  })
})

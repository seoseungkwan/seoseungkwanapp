import { describe, expect, it } from 'vitest'
import type { RevenueDayRow } from '@/types/revenue'
import { calendarOf, rankOf } from './calendar'
import { deepEnd, matchRange, monthPart, toDeepDays, valueOf, yearOf, type Measure } from './days'
import { closedRow, madeYears } from './fixture'
import { crowdOf, thirdsOf } from './groups'
import { BASE_COLUMNS, extremeOf, MONEY_COLUMNS, monthRows } from './months'
import { rollOf, shiftOf } from './shift'
import { feeOf, nonPayRate, perDay, sumDeep } from './sum'
import { talkOf } from './talk'
import { whyOf } from './why'

// 깊이 보기 아홉 칸을 저장소 셈 없이 처음부터 다시 센다(specs/stats-deep AC-20909.3). 아래 '다시 세기'는 날짜도 Date로만 다루고 lib의 셈을 부르지 않는다.
// 자료는 모두 지어낸 값이다: ① 보통 2년, ② 윤년 2월 29일에 끝남, ③ 달 가운데 저장이 시작되고 빠진 날 · 모르는 날이 섞임

// ── 다시 세기 ───────────────────────────────────────────────
type Row = RevenueDayRow
const DAY = 86_400_000
const at = (day: string) => Date.parse(`${day}T00:00:00Z`)
const text = (ms: number) => new Date(ms).toISOString().slice(0, 10)
const plus = (day: string, n: number) => text(at(day) + n * DAY)
const dates = (from: string, to: string) => Array.from({ length: Math.max(0, (at(to) - at(from)) / DAY + 1) }, (_, i) => plus(from, i))
const monthBack = (month: string, n: number) => new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)) - 1 - n, 1)).toISOString().slice(0, 7)
const lastOf = (month: string) => new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 0)).toISOString().slice(0, 10)
const wonOf = (r: Row) => r.total ?? r.roughTotal ?? null
const worked = (r: Row) => r.visits !== 0 || [r.total, r.insurer, r.noncovered, r.copay, r.otherTotal, r.cash, r.card, r.transfer, r.receivableIn].some((n) => n !== 0)
/** 급여 · 비급여로 나눌 수 있는 날: 칸이 다 있고 음수(환불)가 없음(지금 통계와 같은 규칙) */
const splits = (r: Row) => [r.total, r.insurer, r.copay, r.noncovered, r.otherTotal].every((n) => n !== null && n >= 0)
const total = (list: (number | null)[]) => list.reduce<number>((s, n) => s + (n ?? 0), 0)
const cut1 = (n: number) => Math.trunc(n * 10 + Math.sign(n) * 1e-7) / 10

function recount(rows: readonly Row[], end: string) {
  const byDay = new Map(rows.map((r) => [r.date, r]))
  const inside = (from: string, to: string) => dates(from, to).flatMap((d) => byDay.get(d) ?? [])
  const count = (from: string, to: string) => {
    const list = inside(from, to)
    const open = list.filter(worked)
    const lost = dates(from, to).length - list.length
    const seenVisits = list.every((r) => r.visits !== null)
    const seenFresh = list.every((r) => r.newPatients !== null)
    const seenWon = list.every((r) => wonOf(r) !== null)
    const paired = list.filter((r) => wonOf(r) !== null && r.visits !== null)
    const parted = list.filter(splits)
    const whole = lost === 0 && open.length > 0
    return {
      list, open, lost, parted,
      visits: total(list.map((r) => r.visits)),
      fresh: total(list.map((r) => r.newPatients)),
      won: total(list.map(wonOf)),
      fee: total(paired.map((r) => r.visits)) === 0 ? null : total(paired.map(wonOf)) / total(paired.map((r) => r.visits)),
      both: seenVisits && seenFresh,
      ok: { visits: whole && seenVisits, fresh: whole && seenFresh, revenue: whole && seenWon, fee: whole && seenWon && seenVisits, both: whole && seenVisits && seenFresh, split: whole && parted.length === list.length, paid: whole && list.every((r) => r.card !== null) },
    }
  }
  type Count = ReturnType<typeof count>
  const of = (c: Count, m: Measure) => (m === 'visits' ? c.visits : m === 'fresh' ? c.fresh : m === 'revenue' ? c.won : c.fee === null ? null : Math.floor(c.fee))
  return { byDay, inside, count, of }
}

/** 진료한 날 하루 평균: 그 숫자를 아는 날로만 */
const mean = (open: readonly Row[], pick: (r: Row) => number | null) => {
  const known = open.map(pick).filter((n): n is number => n !== null)
  return known.length === 0 ? null : total(known) / known.length
}
const close = (a: number | null, b: number | null, what: string) => {
  if (a === null || b === null) expect([what, a]).toEqual([what, b])
  else expect(Math.abs(a - b), `${what}: ${a} ≠ ${b}`).toBeLessThan(1e-6)
}
const orders = (list: number[]): number[][] => (list.length === 0 ? [[]] : list.flatMap((one) => orders(list.filter((n) => n !== one)).map((rest) => [one, ...rest])))

// ── 자료 ────────────────────────────────────────────────────
const plain = madeYears()
const leap = madeYears({ from: '2026-02-01', to: '2028-02-29', dipFrom: '2027-09-06', seed: 21 })
const torn = madeYears({ from: '2025-03-12', seed: 5 })
  .filter(({ date }) => !['2025-08-11', '2026-05-19', '2026-05-20'].includes(date))
  .map((row): Row => {
    if (row.date === '2026-02-10') return { ...row, newPatients: null, returnVisits: null }
    if (row.date === '2026-04-14') return { ...row, visits: null, newPatients: null, returnVisits: null }
    if (row.date === '2026-07-07') return { ...row, total: null, insurer: null, copay: null, noncovered: null, otherTotal: null, cash: null, card: null, transfer: null, receivableIn: null, unconfirmed: true, roughTotal: null }
    if (row.date === '2025-12-26') return { ...closedRow(row.date), total: -30_000, insurer: 0, noncovered: -30_000 } // 환불만 있던 날
    return row
  })
const CASES = [
  { name: '보통 2년', rows: plain, end: '2026-12-24' },
  { name: '윤년 2월 29일', rows: leap, end: '2028-02-29' },
  { name: '빠진 날 · 모르는 날', rows: torn, end: '2026-12-24' },
]
const MEASURES: Measure[] = ['visits', 'fresh', 'revenue', 'fee']

describe.each(CASES)('AC-20909.3 따로 센 값과 같다 — $name', ({ rows, end }) => {
  const days = toDeepDays(rows, [])
  const again = recount(rows, end)
  const month = end.slice(0, 7)
  const first = rows[0]!.date.slice(0, 7)
  const months = Array.from({ length: 13 }, (_, i) => monthBack(month, i)).filter((m) => m >= first)
  const table = monthRows(days, end, true)
  const upTo = (m: string) => (lastOf(m) < end ? lastOf(m) : end)
  /** 견줄 달의 끝: 끝난 달은 말일, 덜 끝난 달은 같은 날(없으면 말일) */
  const matchTo = (m: string, other: string) => (upTo(m) === lastOf(m) ? lastOf(other) : [`${other}${upTo(m).slice(7)}`, lastOf(other)].sort()[0]!)
  const yearFrom = plus(`${Number(end.slice(0, 4)) - 1}${end.slice(4) === '-02-29' ? '-02-28' : end.slice(4)}`, 1)

  it('AC-20909.3 하루 숫자 · 기간', () => {
    expect(deepEnd(days, end)).toBe(end)
    expect(yearOf(end)).toEqual({ from: yearFrom, to: end })
    for (const day of days) {
      const row = again.byDay.get(day.day)!
      expect([day.visits, day.fresh, day.revenue, day.work]).toEqual([row.visits, row.newPatients, wonOf(row), worked(row)])
    }
  })

  it('AC-20909.3 성적표 스물두 칸과 최고 · 최저', () => {
    expect(table.map((r) => r.month)).toEqual(months)
    const plainRows = months.map((m) => {
      const c = again.count(`${m}-01`, upTo(m))
      const last = monthBack(m, 12)
      const ago = again.count(`${last}-01`, matchTo(m, last))
      const change = (id: 'visits' | 'revenue', now: number, before: number) => (c.ok[id] && ago.ok[id] && before > 0 ? cut1(((now - before) / before) * 100) || 0 : null)
      const part = (pick: (r: Row) => number | null) => (c.parted.length === 0 ? null : total(c.parted.map(pick)))
      const rate = (a: number, b: number) => (b === 0 ? null : (a / b) * 100)
      const floor = (n: number | null) => (n === null ? null : Math.floor(n))
      const base = [
        c.open.length, c.visits, change('visits', c.visits, ago.visits), mean(c.open, (r) => r.visits), c.fresh,
        c.both ? rate(c.fresh, c.visits) : null, c.both ? c.visits - c.fresh : null, c.both && c.fresh > 0 ? c.visits / c.fresh : null,
        c.won, change('revenue', c.won, ago.won), floor(mean(c.open, wonOf)), floor(c.fee), rate(part((r) => r.noncovered)!, part((r) => r.total)!),
      ]
      const money = [c.won, part((r) => r.insurer), part((r) => r.copay), part((r) => r.noncovered), part((r) => r.otherTotal), total(c.list.map((r) => r.card)), total(c.list.map((r) => r.transfer)), total(c.list.map((r) => r.cash)), total(c.list.map((r) => r.receivableIn))]
      return { m, whole: upTo(m) === lastOf(m), base, money, ok: c.ok }
    })
    table.forEach((row, i) => {
      BASE_COLUMNS.forEach((column, k) => close(column.of(row), plainRows[i]!.base[k]!, `${row.month} ${column.name}`))
      MONEY_COLUMNS.forEach((column, k) => close(column.of(row), plainRows[i]!.money[k]!, `${row.month} ${column.name}`))
    })
    const need = { base: ['visits', 'visits', 'visits', 'visits', 'fresh', 'both', 'both', 'both', 'revenue', 'revenue', 'revenue', 'fee', 'split'], money: ['revenue', 'split', 'split', 'split', 'split', 'paid', 'paid', 'paid', 'paid'] } as const
    for (const [kind, columns] of [['base', BASE_COLUMNS], ['money', MONEY_COLUMNS]] as const)
      columns.forEach((column, k) => {
        const list = plainRows.filter((r) => r.whole && r.ok[need[kind][k]!] && r[kind][k] !== null).map((r) => ({ m: r.m, n: r[kind][k]! }))
        const sorted = [...list].sort((a, b) => a.n - b.n || (a.m < b.m ? 1 : -1))
        const top = [...list].sort((a, b) => b.n - a.n || (a.m < b.m ? 1 : -1))
        const none = list.length < 3 || sorted[0]!.n === top[0]!.n
        expect([column.name, extremeOf(table, column)]).toEqual([column.name, none ? { high: null, low: null } : { high: top[0]!.m, low: sorted[0]!.m }])
      })
  })

  it.each(MEASURES)('AC-20909.3 달력 · 가장 많았던 날 · 적었던 날 (%s)', (measure) => {
    const value = (r: Row) => (measure === 'visits' ? r.visits : measure === 'fresh' ? r.newPatients : measure === 'revenue' ? wonOf(r) : wonOf(r) === null || !r.visits ? null : Math.floor(wonOf(r)! / r.visits))
    const monday = plus(end, -((new Date(at(end)).getUTCDay() + 6) % 7))
    const start = plus(monday, -52 * 7)
    const real = again.inside(start, end).filter(worked).flatMap((r) => value(r) ?? []).sort((a, b) => a - b)
    const edges = [1, 2, 3, 4].map((k) => real[Math.floor((real.length * k) / 5)]!)
    const cells = calendarOf(days, end, measure, true).weeks.flatMap((w) => w.cells)
    expect(cells.map((c) => c.day)).toEqual(dates(start, plus(monday, 6)))
    for (const cell of cells) {
      const row = again.byDay.get(cell.day)
      const kind = cell.day > end ? 'future' : row === undefined ? 'none' : worked(row) ? 'work' : 'off'
      const n = kind === 'work' ? value(row!) : null
      expect([cell.day, cell.kind, cell.value, cell.level]).toEqual([cell.day, kind, n, n === null ? 0 : 1 + edges.filter((e) => n >= e).length])
    }
    const year = again.inside(yearFrom, end).filter(worked).flatMap((r) => (value(r) === null ? [] : [{ day: r.date, n: value(r)! }]))
    const newer = (a: { day: string }, b: { day: string }) => (a.day < b.day ? 1 : -1)
    const got = rankOf(days, yearOf(end), measure, 5)
    expect(got.top.map((r) => [r.day.day, r.value])).toEqual([...year].sort((a, b) => b.n - a.n || newer(a, b)).slice(0, 5).map((r) => [r.day, r.n]))
    expect(got.bottom.map((r) => [r.day.day, r.value])).toEqual([...year].sort((a, b) => a.n - b.n || newer(a, b)).slice(0, 5).map((r) => [r.day, r.n]))
    expect(days.filter((d) => d.day >= yearFrom).map((d) => valueOf(d, measure))).toEqual(again.inside(yearFrom, end).map(value))
  })

  it.each(MEASURES)('AC-20909.3 언제부터 달라졌나 · 계절을 뺀 흐름 (%s)', (measure) => {
    const sunday = plus(end, -(new Date(at(end)).getUTCDay() % 7))
    const weeks = Array.from({ length: 52 }, (_, i) => {
      const start = plus(sunday, -6 - 7 * (51 - i))
      const c = again.count(start, plus(start, 6))
      const [top, bottom] = measure === 'fee' ? [c.won, c.visits] : [measure === 'visits' ? c.visits : measure === 'fresh' ? c.fresh : c.won, c.open.length]
      return { start, top, bottom, value: c.ok[measure] && bottom > 0 ? top / bottom : null }
    })
    const got = shiftOf(days, end, measure, true)
    expect(got.weeks.map((w) => w.start)).toEqual(weeks.map((w) => w.start))
    got.weeks.forEach((w, i) => close(w.value, weeks[i]!.value, w.start))
    const real = weeks.filter((w) => w.value !== null)
    const scored = real.map((w, cut) => {
      if (cut < 4 || real.length - cut < 4) return { start: w.start, cut, t: 0 }
      const [a, b] = [real.slice(0, cut), real.slice(cut)].map((side) => {
        const m = total(side.map((x) => x.value)) / side.length
        return { m, n: side.length, spread: total(side.map((x) => (x.value! - m) ** 2)) }
      })
      return { start: w.start, cut, t: Math.abs(b!.m - a!.m) / Math.sqrt(((a!.spread + b!.spread) / (real.length - 2)) * (1 / a!.n + 1 / b!.n)) }
    })
    const best = scored.reduce((x, y) => (y.t > x.t ? y : x))
    const side = (list: typeof real) => total(list.map((w) => w.top)) / total(list.map((w) => w.bottom))
    const [before, after] = [side(real.slice(0, best.cut)), side(real.slice(best.cut))]
    const pct = ((after - before) / before) * 100
    if (real.length < 12 || best.t < 4 || Math.abs(pct) < 10) expect(got.found).toBeNull()
    else {
      expect(got.found!.week).toBe(best.start)
      close(got.found!.before, before, '앞')
      close(got.found!.after, after, '뒤')
      close(got.found!.pct, pct, '%')
    }

    const lastFull = lastOf(month) === end ? month : monthBack(month, 1)
    const points = Array.from({ length: 13 }, (_, i) => {
      const m = monthBack(lastFull, 12 - i)
      const c = again.count(`${monthBack(m, 11)}-01`, lastOf(m))
      return { month: m, value: c.ok[measure] ? again.of(c, measure) : null }
    })
    const roll = rollOf(days, end, measure, true)
    expect(roll.points).toEqual(points)
    const seen = points.filter((p) => p.value !== null)
    if (seen.length < 2) expect(roll.change).toBeNull()
    else expect([roll.change!.from, roll.change!.to]).toEqual([seen[0]!.value, seen.at(-1)!.value])
  })

  it('AC-20909.3 까닭 네 몫(스물네 차례를 모두 해 본 평균)', () => {
    for (const m of months)
      for (const other of [monthBack(m, 1), monthBack(m, 12)]) {
        const [c, p] = [again.count(`${m}-01`, upTo(m)), again.count(`${other}-01`, matchTo(m, other))]
        const got = whyOf(sumDeep(days, monthPart(m, end), true), sumDeep(days, matchRange(m, other, end), true))
        if (!(c.ok.fee && c.ok.both && p.ok.fee && p.ok.both && c.visits > 0 && p.visits > 0)) {
          expect(got, `${m} ${other}`).toHaveProperty('why')
          continue
        }
        if ('why' in got) throw new Error(`${m} ${other}: ${got.why}`)
        const factors = (x: typeof c) => [x.open.length, x.fresh / x.open.length, (x.visits - x.fresh) / x.open.length, x.won / x.visits]
        const [to, from] = [factors(c), factors(p)]
        const money = (f: number[]) => f[0]! * (f[1]! + f[2]!) * f[3]!
        const share = [0, 0, 0, 0]
        for (const order of orders([0, 1, 2, 3])) {
          const now = [...from]
          for (const k of order) {
            const was = money(now)
            now[k] = to[k]!
            share[k]! += (money(now) - was) / 24
          }
        }
        expect(got.total).toBe(c.won - p.won)
        expect(total(got.parts.map((x) => x.won))).toBe(c.won - p.won)
        got.parts.forEach((x, k) => {
          expect(Math.abs(x.won - share[k]!), `${m} ${other} ${x.name}`).toBeLessThan(5) // 원 미만을 버린 나머지는 가장 큰 몫이 진다
          close(x.from, from[k]!, x.name)
          close(x.to, to[k]!, x.name)
        })
      }
  })

  it('AC-20909.3 월초 · 중순 · 월말과 붐비는 날 · 한산한 날', () => {
    const year = again.inside(yearFrom, end).filter(worked)
    const same = (sum: ReturnType<typeof sumDeep>, list: Row[], name: string) => {
      expect([name, sum.workDays, sum.visits ?? 0, sum.fresh ?? 0, sum.revenue ?? 0]).toEqual([name, list.length, total(list.map((r) => r.visits)), total(list.map((r) => r.newPatients)), total(list.map(wonOf))])
      close(perDay(sum, 'visits'), mean(list, (r) => r.visits), name)
      close(perDay(sum, 'fresh'), mean(list, (r) => r.newPatients), name)
      close(perDay(sum, 'revenue'), mean(list, wonOf), name)
      const paired = list.filter((r) => r.visits !== null && wonOf(r) !== null)
      expect(feeOf(sum)).toBe(Math.floor(total(paired.map(wonOf)) / total(paired.map((r) => r.visits))))
      const parted = list.filter(splits)
      close(nonPayRate(sum), (total(parted.map((r) => r.noncovered)) / total(parted.map((r) => r.total))) * 100, name)
    }
    const date = (r: Row) => Number(r.date.slice(8))
    const thirds = [year.filter((r) => date(r) <= 10), year.filter((r) => date(r) > 10 && date(r) <= 20), year.filter((r) => date(r) > 20)]
    thirdsOf(days, yearOf(end)).forEach((group, i) => same(group.sum, thirds[i]!, group.name))

    const seen = year.filter((r) => r.visits !== null)
    const sorted = seen.map((r) => r.visits!).sort((a, b) => a - b)
    const edges = [1, 2, 3].map((k) => sorted[Math.floor((sorted.length * k) / 4)]!)
    const boxes = [0, 1, 2, 3].map((k) => seen.filter((r) => edges.filter((e) => r.visits! >= e).length === k)).filter((list) => list.length > 0)
    const crowd = crowdOf(days, yearOf(end))
    expect(crowd).toHaveLength(boxes.length)
    crowd.forEach((group, i) => {
      same(group.sum, boxes[i]!, group.name)
      expect([group.min, group.max]).toEqual([Math.min(...boxes[i]!.map((r) => r.visits!)), Math.max(...boxes[i]!.map((r) => r.visits!))])
    })
  })

  it('AC-20909.3 보고할 내용의 숫자', () => {
    const won = (n: number) => `${n}원`
    const lines = talkOf({ days, end, gaps: true, won })
    const last = monthBack(month, 12)
    const [c, ago] = [again.count(`${month}-01`, end), again.count(`${last}-01`, matchTo(month, last))]
    const rate = (now: number, before: number) => Math.abs(cut1(((now - before) / before) * 100)).toFixed(1)
    expect(lines[0]).toContain(`매출은 ${won(c.won)}`)
    if (ago.ok.revenue) expect(lines[0]).toContain(`${won(ago.won)}보다 ${rate(c.won, ago.won)}%`)
    const fresh = lines.find((l) => l.includes('신환은'))!
    expect(fresh).toContain(`${c.fresh}명`)
    if (ago.ok.fresh && rate(c.fresh, ago.fresh) !== '0.0') expect(fresh).toContain(`${ago.fresh}명보다 ${rate(c.fresh, ago.fresh)}%`)
    const best = again.inside(yearFrom, end).filter((r) => r.visits !== null).sort((a, b) => b.visits! - a.visits! || (a.date < b.date ? 1 : -1))[0]!
    expect(lines.at(-1)).toContain(`${Number(best.date.slice(5, 7))}월 ${Number(best.date.slice(8))}일`)
    expect(lines.at(-1)).toContain(`${best.visits}건`)
  })
})

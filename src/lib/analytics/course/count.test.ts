import { describe, expect, it } from 'vitest'
import { addDays, diffDays } from '@/lib/analytics/dates'
import { groupMatches } from '@/lib/analytics/groupMatch'
import type { RxGroupDef } from '@/types/analysis'
import { countCourse, middleOf, MIN_PEOPLE, RX_KEEP } from './count'
import { courseSpan } from './span'

// 우리 의원 경험 셈(spec dx-course REQ-21802). 사람 · 상병 · 날은 모두 지어낸 값이다

type Dx = [string, string, string, 0 | 1]
type Row = [string, string, string]
const SPAN = { from: '2025-10-01', to: '2026-09-30' }
const ymd = (day: string) => day.replaceAll('-', '')
const GROUPS: RxGroupDef[] = [
  { id: 'pt', codes: ['MM010'] },
  { id: 'inj', codes: ['KK061', 'KK062'], out: ['MM010'] },
]
const people = (n: number, one: (chart: string, i: number) => Dx[]) => Array.from({ length: n }, (_, i) => one(`c${i}`, i)).flat()
const count = (dx: Dx[], rows: Row[] = [], groups = GROUPS) => countCourse({ dx, rows, span: SPAN, groups })
const of = (code: string, dx: Dx[], rows: Row[] = []) => count(dx, rows).dx.find((one) => one.code === code)

describe('셀 기간', () => {
  it('AC-21802.1: 말일에서 83일 뒤까지 다 지난 가장 늦은 달까지의 열두 달, 읽는 기간은 앞 90일 · 뒤 83일', () => {
    expect(courseSpan('2026-12-26')).toEqual({ span: { from: '2025-10-01', to: '2026-09-30' }, read: { from: '2025-07-03', to: '2026-12-22' } })
    // 9월 30일의 83일 뒤는 12월 22일이다: 그날까지 끝나야 9월이 든다
    expect(courseSpan('2026-12-22').span.to).toBe('2026-09-30')
    expect(courseSpan('2026-12-21').span).toEqual({ from: '2025-09-01', to: '2026-08-31' })
    expect(courseSpan('2026-03-01').span).toEqual({ from: '2024-12-01', to: '2025-11-30' })
    for (let day = '2027-01-01'; day < '2029-01-01'; day = addDays(day, 17)) {
      const { span, read } = courseSpan(day)
      expect(diffDays(read.from, read.to) + 1).toBeLessThanOrEqual(800)
      expect(addDays(span.to, 83) <= day).toBe(true)
      expect(read).toEqual({ from: addDays(span.from, -90), to: addDays(span.to, 83) })
    }
  })
})

describe('새로 오신 분', () => {
  it('AC-21802.2: 대표 상병으로 적힌 날 가운데 앞 90일에 그 상병이 어느 자리에도 없던 첫날이 시작이다', () => {
    // 90일 앞에 곁들여 적힌 분은 새로 오신 분이 아니고, 91일 앞이면 새로 오신 분이다
    const base = '2026-03-02'
    const near = people(30, (c) => [[c, ymd(addDays(base, -90)), 'M750', 0], [c, ymd(base), 'M750', 1]])
    expect(of('M75', near)).toBeUndefined()
    const far = people(30, (c) => [[c, ymd(addDays(base, -91)), 'M750', 0], [c, ymd(base), 'M750', 1]])
    expect(of('M75', far)).toMatchObject({ n: 30, visits: [30] })
    // 곁들여만 적힌 병은 시작이 아니다
    expect(count(people(30, (c) => [[c, ymd(base), 'M750', 0], [c, ymd(base), 'M545', 1]])).dx.map((one) => one.code)).toEqual(['M54', 'M545'])
  })
  it('AC-21802.2: 한 분은 상병마다 열두 달 안의 첫 시작 한 번만 세고, 기간 밖 시작은 세지 않는다', () => {
    const twice = people(25, (c) => [[c, '20251002', 'S934', 1], [c, '20251005', 'S934', 1], [c, '20260601', 'S934', 1]])
    expect(of('S93', twice)).toMatchObject({ n: 25, visits: [0, 25] })
    expect(count(people(25, (c) => [[c, '20250930', 'S934', 1]])).dx).toEqual([])
    expect(count(people(25, (c) => [[c, '20261001', 'S934', 1]])).dx).toEqual([])
    // 기간 앞에 시작한 분은 기간 첫 주에 와도 새로 오신 분이 아니다
    expect(count(people(25, (c) => [[c, '20250920', 'S934', 1], [c, '20251003', 'S934', 1]])).dx).toEqual([])
  })
  it('AC-21802.2: 같은 날 접수 · 상병 줄이 여럿이어도 하루이고, 앞 세 자리와 네 자리를 따로 센다', () => {
    const dx = people(20, (c, i) => [[c, '20260105', 'M750', 1], [c, '20260105', 'M751', 0], [c, '20260105', 'M750', 0], [c, '20260112', i < 10 ? 'M751' : 'M7500', 0]])
    const { dx: list } = count(dx)
    expect(list.map(({ code, n, visits }) => ({ code, n, visits }))).toEqual([
      { code: 'M75', n: 20, visits: [0, 20] },
      { code: 'M750', n: 20, visits: [10, 10] }, // M751만 적힌 날은 M750으로 온 날이 아니다
    ])
  })
  it('AC-21802.2, AC-21802.6: 앞뒤 공백만 다른 차트번호는 같은 분이다', () => {
    const dx = people(20, (c) => [[c, '20260302', 'M750', 1], [` ${c} `, '20260309', 'M750', 1]])
    const rows = Array.from({ length: 20 }, (_, i): Row => [`c${i}  `, '20260302', 'MM010'])
    expect(of('M750', dx, rows)).toMatchObject({ n: 20, visits: [0, 20], rx: [{ id: 'pt', people: 20, days: 1 }] })
  })
  it('AC-21802.2: 상병 코드 모양이 아닌 것은 세지 않고, 나머지는 그대로 저장할 수 있다', () => {
    const odd = people(20, (c) => [[c, '20260302', '9990', 1], [c, '20260302', 'M7-0', 1], [c, '20260302', 'M750', 1], [c, '20260302', 'AB', 1]])
    expect(count(odd).dx.map(({ code }) => code)).toEqual(['M75', 'M750'])
  })
  it('AC-21802.7: 20명이 안 되는 상병은 없다', () => {
    expect(MIN_PEOPLE).toBe(20)
    expect(count(people(19, (c) => [[c, '20260105', 'M750', 1]])).dx).toEqual([])
    expect(count(people(20, (c) => [[c, '20260105', 'M750', 1]])).dx.map((one) => one.code)).toEqual(['M75', 'M750'])
  })
})

describe('몇 번 · 언제까지 · 치료', () => {
  const start = '2026-02-02'
  const on = (offset: number) => ymd(addDays(start, offset))
  it('AC-21802.3, AC-21802.4: 84일 동안 적힌 날 수와 마지막 주. 83일 뒤까지 들고 84일 뒤는 안 든다', () => {
    const at = (offsets: number[]) => people(20, (c) => offsets.map((o): Dx => [c, on(o), 'M171', o === 0 ? 1 : 0]))
    expect(of('M17', at([0, 6]))).toMatchObject({ visits: [0, 20], weeks: [20, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] })
    expect(of('M17', at([0, 7]))!.weeks[1]).toBe(20)
    expect(of('M17', at([0, 40, 83]))).toMatchObject({ visits: [0, 0, 20], weeks: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 20] })
    expect(of('M17', at([0, 40, 84]))).toMatchObject({ visits: [0, 20], weeks: [0, 0, 0, 0, 0, 20, 0, 0, 0, 0, 0, 0] })
  })
  it('AC-21802.5, AC-21802.9: 두 번째까지 날 수의 가운데 값은 실제로 있는 값이고, 두 번 온 분이 없으면 null이다', () => {
    const dx = people(24, (c, i) => (i < 20 ? [[c, on(0), 'M171', 1], [c, on(i < 10 ? 3 : 8), 'M171', 1], [c, on(50), 'M171', 1]] : [[c, on(0), 'M171', 1]]))
    expect(of('M17', dx)!.gap).toBe(3) // 10명이 3일, 10명이 8일: 절반에 처음 닿는 값
    expect(of('M17', people(20, (c) => [[c, on(0), 'M171', 1]]))!.gap).toBeNull()
    expect([0.25, 0.5, 0.75].map((share) => middleOf([4, 0, 3, 1], share))).toEqual([1, 1, 3])
    expect(middleOf([5, 5], 0.5)).toBe(1)
    expect(middleOf([4, 5], 0.5)).toBe(2)
  })
  it('AC-21802.6: 그 상병이 적힌 날에 받은 묶음만 센다. 빼는 처방 규칙을 그대로 쓰고, 날 수는 가운데 값이다', () => {
    const dx = people(20, (c) => [[c, on(0), 'M171', 1], [c, on(3), 'M171', 0], [c, on(5), 'M545', 1], [c, on(9), 'M171', 1]])
    const rows: Row[] = []
    for (let i = 0; i < 20; i += 1) {
      const c = `c${i}`
      rows.push([c, on(0), 'kk061'], [c, on(3), 'MM010'], [c, on(3), 'KK061'], [c, on(5), 'KK062'], [c, on(90), 'KK062'])
      if (i < 8) rows.push([c, on(9), 'MM010'], [c, on(9), 'MM010'])
      if (i < 5) rows.push([c, on(9), 'KK061'])
    }
    // inj: 3일째 · 9일째는 MM010이 있어 빠지고, 5일째는 다른 병 날이라 안 센다. 같은 수면 묶음 차례
    expect(of('M17', dx, rows)!.rx).toEqual([
      { id: 'pt', people: 20, days: 1 },
      { id: 'inj', people: 20, days: 1 },
    ])
    expect(of('M17', dx)!.rx).toEqual([])
    // 받은 분이 많은 묶음 열둘까지만
    const many: RxGroupDef[] = Array.from({ length: 15 }, (_, g) => ({ id: `g${g}`, codes: [`C${g}`] }))
    const got = Array.from({ length: 20 }, (_, i) => many.flatMap((_g, g): Row[] => (i <= g ? [[`c${i}`, on(0), `C${g}`]] : []))).flat()
    expect(count(dx, got, many).dx.find(({ code }) => code === 'M17')!.rx.map(({ id }) => id)).toEqual(many.map(({ id }) => id).reverse().slice(0, RX_KEEP))
  })
})

describe('다시 세기', () => {
  // 이 폴더 셈을 쓰지 않고 정의 그대로 하나씩 세는 느린 셈
  function slow(dx: Dx[], rows: Row[]) {
    const day = (text: string) => `${text.slice(0, 4)}-${text.slice(4, 6)}-${text.slice(6)}`
    const codes = [...new Set(dx.flatMap(([, , code]) => [code.slice(0, 3), code.slice(0, 4)]))]
    return codes.flatMap((code) => {
      const mine = dx.filter((line) => line[2].startsWith(code))
      const each = [...new Set(mine.map(([chart]) => chart))].flatMap((chart) => {
        const own = mine.filter((line) => line[0] === chart)
        const days = [...new Set(own.map((line) => day(line[1])))].sort()
        const first = days.find((d) => d >= SPAN.from && d <= SPAN.to && own.some((line) => day(line[1]) === d && line[3] === 1) && !days.some((e) => e < d && e >= addDays(d, -90)))
        if (first === undefined) return []
        const came = days.filter((d) => d >= first && d <= addDays(first, 83))
        const got = GROUPS.map((def) => came.filter((d) => groupMatches(def, rows.filter((row) => row[0] === chart && day(row[1]) === d).map((row) => row[2]))).length)
        return [{ came, got }]
      })
      const middle = (list: number[]) => [...list].sort((a, b) => a - b)[Math.ceil(list.length / 2) - 1] ?? null
      if (each.length < 20) return []
      const most = Math.max(...each.map(({ came }) => came.length))
      return [
        {
          code,
          n: each.length,
          visits: Array.from({ length: most }, (_, i) => each.filter(({ came }) => came.length === i + 1).length),
          weeks: Array.from({ length: 12 }, (_, w) => each.filter(({ came }) => Math.floor(diffDays(came[0]!, came.at(-1)!) / 7) === w).length),
          gap: middle(each.flatMap(({ came }) => (came.length > 1 ? [diffDays(came[0]!, came[1]!)] : []))),
          rx: GROUPS.flatMap(({ id }, g) => {
            const some = each.map(({ got }) => got[g]!).filter((n) => n > 0)
            return some.length === 0 ? [] : [{ id, people: some.length, days: middle(some)! }]
          }),
        },
      ]
    })
  }
  it('AC-21802.8: 지어낸 150분의 14달 자료를 정의 그대로 따로 세어도 모두 같다', () => {
    let seed = 7
    const roll = (n: number) => (seed = (seed * 1103515245 + 12345) % 2147483648) % n
    const names = ['M750', 'M751', 'M7512', 'M545', 'M542', 'M171', 'S934']
    const dx: Dx[] = []
    const rows: Row[] = []
    for (let i = 0; i < 150; i += 1) {
      let at = addDays('2025-07-03', roll(430))
      for (let k = roll(12); k >= 0 && at <= '2026-12-22'; k -= 1) {
        const main = names[roll(names.length)]!
        dx.push([`p${i}`, ymd(at), main, 1])
        for (let e = roll(3); e > 0; e -= 1) dx.push([`p${i}`, ymd(at), names[roll(names.length)]!, 0])
        for (const code of ['MM010', 'KK061', 'KK062', 'ZZ999']) if (roll(3) === 0) rows.push([`p${i}`, ymd(at), code])
        at = addDays(at, 1 + roll(roll(4) === 0 ? 120 : 14))
      }
    }
    const made = count(dx, rows)
    expect(made.dx.length).toBeGreaterThan(5)
    const order = (list: typeof made.dx) => [...list].map((one) => ({ ...one, rx: [...one.rx].sort((a, b) => (a.id < b.id ? -1 : 1)) })).sort((a, b) => (a.code < b.code ? -1 : 1))
    expect(order(made.dx)).toEqual(order(slow(dx, rows)))
    const { dx: list } = made
    for (const one of list) {
      expect(one.visits.reduce((a, b) => a + b, 0)).toBe(one.n)
      expect(one.weeks.reduce((a, b) => a + b, 0)).toBe(one.n)
      expect(one.rx.map((rx) => rx.people)).toEqual(one.rx.map((rx) => rx.people).sort((a, b) => b - a))
    }
    expect(list.map((one) => one.n)).toEqual(list.map((one) => one.n).sort((a, b) => b - a))
  })
})

import { describe, expect, it } from 'vitest'
import type { RevenueDayRow } from '@/types/revenue'
import { toDeepDays } from '../days'
import { madeYears } from '../fixture'
import { makeWho, type SavedSections } from './book'
import { madeMonths, madeSections, SAVED_AT } from './fixture'
import { ageGrid, doctorGrid, timeGrid } from './grid'
import { ageMoves, peopleRows } from './people'
import { talkWho } from './talk'

// 환자 보기 여섯 칸을 이 기능의 셈 없이 처음부터 다시 센다(specs/stats-deep-who AC-21209.1).
// 아래 '다시 세기'는 달을 글자로만 다루고 lib의 셈을 부르지 않는다. 자료는 모두 지어낸 값이다

const END = '2026-12-24'
const back = (month: string, n: number) => new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)) - 1 - n, 1)).toISOString().slice(0, 7)
const cut = (n: number, digits: number) => (Math.trunc(Math.abs(n) * 10 ** digits + 1e-9) / 10 ** digits).toFixed(digits)
const total = (list: readonly number[]) => list.reduce((a, b) => a + b, 0)
const comma = (n: number) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',')

/** 저장에 구멍이 있는 자료: 빠진 달 · 하루가 빈 달 · 접수가 다른 달 · 금액을 모르는 달 · 옛 셈으로 저장된 원장님 */
function rough(): { rows: RevenueDayRow[]; saved: SavedSections[] } {
  const rows = madeYears({ from: '2024-11-01', seed: 31 }).filter(({ date }) => date !== '2026-03-10')
  const fog = rows.map((row) => (row.date === '2026-07-07' ? { ...row, total: null, roughTotal: null, insurer: null, copay: null, noncovered: null, otherTotal: null, unconfirmed: true } : row))
  const saved = madeMonths(fog).flatMap((one): SavedSections[] => {
    if (one.month === '2026-01') return []
    if (one.month === '2026-04') return [{ ...one, savedAt: '2026-11-30T00:00:00+00:00' }]
    if (one.month === '2025-10') return [{ ...one, sections: { ...one.sections!, hours: { ...one.sections!.hours, weekdays: one.sections!.hours.weekdays.map((n, i) => (i === 2 ? n + 1 : n)) } } }]
    return [one]
  })
  return { rows: fog, saved }
}

function recount({ rows, saved }: { rows: readonly RevenueDayRow[]; saved: readonly SavedSections[] }) {
  const months = Array.from({ length: 25 }, (_, i) => back('2026-11', i))
  const of = (month: string) => {
    const days = rows.filter(({ date }) => date.startsWith(month))
    const size = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 0)).getUTCDate()
    const one = saved.find((row) => row.month === month)
    const s = one?.sections
    if (!s || days.length !== size || total([...s.hours.weekdays, s.hours.unknown]) !== total(days.map(({ visits }) => visits ?? 0))) return null
    const won = days.some(({ total: sure, roughTotal }) => sure === null && roughTotal === null) ? null : total(days.map((row) => row.total ?? row.roughTotal!))
    const visits = total(days.map(({ visits }) => visits!))
    return { ...s, won, visits, doctors: s.doctors.length > 1 && one!.savedAt >= '2026-12-10' ? s.doctors : null }
  }
  return { months, shown: months.slice(0, 13), of }
}

describe.each([
  ['빠짐없는 자료', { rows: madeYears({ from: '2024-11-01' }), saved: madeMonths(madeYears({ from: '2024-11-01' })) }],
  ['구멍 난 자료', rough()],
])('AC-21209.1 따로 다시 센 값과 여섯 칸이 모두 같다: %s', (_, input) => {
  const book = makeWho(toDeepDays(input.rows, []), END, input.saved)
  const again = recount(input)
  const values = (pick: (s: NonNullable<ReturnType<typeof again.of>>) => number | null) => again.shown.map((month) => { const s = again.of(month); return s === null ? null : pick(s) })

  it('AC-21209.1 쓸 수 있는 달', () => {
    expect(book.months.map(({ month, state }) => [month, state === 'ok'])).toEqual(again.months.map((month) => [month, again.of(month) !== null]))
    expect(book.months.filter(({ state }) => state !== 'ok').length).toBe(input.saved.length === 26 ? 0 : 3)
  })

  it('AC-21209.1 환자 한 분', () => {
    const rows = peopleRows(book)
    expect(rows.map(({ people }) => people)).toEqual(values((s) => s.mix.people))
    expect(rows.map(({ times }) => times)).toEqual(values((s) => s.visits / s.mix.people))
    expect(rows.map(({ won }) => won)).toEqual(values((s) => (s.won === null ? null : Math.trunc(s.won / s.mix.people))))
    rows.forEach(({ month, peopleRate }) => {
      const [now, ago] = [again.of(month), again.of(back(month, 12))]
      if (now === null || ago === null) return expect(peopleRate).toBeNull()
      const pct = (now.mix.people / ago.mix.people - 1) * 100
      expect(cut(peopleRate!, 1)).toBe(cut(pct, 1))
      expect(Math.sign(peopleRate!)).toBe(cut(pct, 1) === '0.0' ? 0 : Math.sign(pct))
    })
  })

  it('AC-21209.1 나이대 · 요일 · 시간 성적표', () => {
    for (const [i, row] of ageGrid(book, 'people').rows.entries()) expect(row.values, `나이 ${i}`).toEqual(values((s) => s.mix.age.find(({ name }) => name === row.name)!.people))
    for (const row of ageGrid(book, 'share').rows) row.values.forEach((value, i) => { const s = again.of(again.shown[i]!); expect(value).toBe(s === null ? null : (s.mix.age.find(({ name }) => name === row.name)!.people / s.mix.people) * 100) })
    for (const row of timeGrid(book, 'weekday', 'day').rows) {
      const at = '월화수목금토일'.indexOf(row.name[0]!)
      expect(row.values).toEqual(values((s) => (s.hours.openDays[at] === 0 ? null : s.hours.weekdays[at]! / s.hours.openDays[at]!)))
    }
    for (const row of timeGrid(book, 'hour', 'day').rows) expect(row.values).toEqual(values((s) => s.hours.hours[Number(row.name.replace('시대', '')) - 8]! / total(s.hours.openDays)))
    expect(timeGrid(book, 'hour', 'count').all!.values).toEqual(values((s) => total(s.hours.hours)))
  })

  it('AC-21209.1 원장님 성적표', () => {
    for (const row of doctorGrid(book, 'patients')!.rows) expect(row.values).toEqual(values((s) => s.doctors?.find(({ name }) => name === row.name)?.patients ?? null))
    for (const row of doctorGrid(book, 'per')!.rows)
      expect(row.values).toEqual(values((s) => { const mine = s.doctors?.find(({ name }) => name === row.name); return mine === undefined || s.won === null ? null : Math.trunc(mine.amount / mine.patients) }))
  })

  it('AC-21209.1 늘고 준 나이대와 보고할 내용', () => {
    for (const month of again.shown) {
      const [now, ago] = [again.of(month), again.of(back(month, 12))]
      const view = ageMoves(book, month, 'year')
      if (now === null || ago === null) {
        expect('lack' in view).toBe(true)
        continue
      }
      if ('lack' in view) throw new Error('견줄 수 있어야 한다')
      expect(view.rows.map(({ name, from, to }) => [name, from, to])).toEqual(now.mix.age.map(({ name, people }, i) => [name, ago.mix.age[i]!.people, people]).filter(([, a, b]) => a !== 0 || b !== 0))
      expect(total(view.rows.map(({ from, to }) => to - from))).toBe(now.mix.people - ago.mix.people)
    }
    const s = again.of('2026-11')!
    const text = talkWho(book, (n) => `${comma(n)}원`).join('\n')
    expect(text).toContain(`11월에 다녀간 환자는 ${comma(s.mix.people)}명이에요.`)
    expect(text).toContain(`평균 ${cut(s.visits / s.mix.people, 2)}번 왔어요.`)
    expect(text).toContain(`환자 한 분당 매출은 ${comma(Math.trunc(s.won! / s.mix.people))}원이에요.`)
  })
})

it('AC-21209.1 지어낸 달 합계는 하루 줄과 맞는다', () => {
  const rows = madeYears()
  const one = madeSections(rows, '2026-10')
  expect(total(one.hours.weekdays)).toBe(total(rows.filter(({ date }) => date.startsWith('2026-10')).map(({ visits }) => visits!)))
  expect(total(one.mix.age.map(({ people }) => people))).toBe(one.mix.people)
  expect(SAVED_AT >= '2026-12-10').toBe(true)
})

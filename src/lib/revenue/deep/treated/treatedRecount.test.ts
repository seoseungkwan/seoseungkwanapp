import { describe, expect, it } from 'vitest'
import type { RxGroupDef } from '@/types/analysis'
import { makeDaily } from '../daily/book'
import { madeCounts, madeDaily } from '../daily/fixture'
import { toDeepDays } from '../days'
import { madeYears } from '../fixture'
import { madeSaved } from '../rx/fixture'
import { makeWho } from '../who/book'
import { madeMonths } from '../who/fixture'
import { codeItems, figuresOf, makeTreated, monthIn, pairOf, treatedSpan, treatedView, type TreatedItem } from './book'
import { madeGiven, madePayloads } from './fixture'
import { treatedGrid } from './grid'
import { freshView, peopleView } from './people'
import { reasonView } from './reasons'
import { talkTreated } from './talk'

// 다시 세기(spec stats-deep-people AC-21409.1): 이 폴더의 셈을 쓰지 않고 사람 · 날 · 처방 줄에서 바로 다시 센 값과 여섯 칸 숫자가 모두 같다.
// 실제 비트 값으로 하는 같은 견줌은 배포 전에 저장소 밖에서 한다(숫자는 저장소에 넣지 않는다)

const LAST = '2026-12-24'
const YEARS = madeYears()
const CODES = madeDaily(YEARS)
const GIVEN = madeGiven(YEARS, CODES)
const DEFS: RxGroupDef[] = [
  { id: 'tdosu', codes: ['MT030', 'mt060'] },
  { id: 'tshock', codes: ['eswt1'] },
  { id: 'theat', codes: ['MM010', 'MM015'], out: ['MM070'] },
  { id: 'tcond', codes: ['CARM1', 'LA222'], cond: [{ code: 'LA222', unless: ['SONO1'] }] },
]
const GROUPS: TreatedItem[] = DEFS.map(({ id, codes, out, cond }, i) => ({ key: String(i), name: `묶음${i}`, codes, group: id, plain: out === undefined && cond === undefined }))
const who = makeWho(toDeepDays(madeSaved(YEARS), []), LAST, madeMonths(YEARS))
const BOOK = makeTreated(who, madePayloads(YEARS, GIVEN, DEFS), makeDaily(madeSaved(YEARS), treatedSpan(LAST), madeCounts(CODES), []), madeCounts(CODES))
const NOW = '2026-11'
const MONTHS = [NOW, '2026-10', '2026-09', '2026-08', '2026-07', '2026-06', '2026-05', '2026-04', '2026-03', '2026-02', '2026-01', '2025-12', '2025-11']

/** 소수 자리에서 버린 글자 */
const cutTo = (n: number, digits: number) => (Math.floor(Math.abs(n) * 10 ** digits + 1e-9) / 10 ** digits).toFixed(digits)
const tenth = (n: number) => cutTo(n, 1)
const add = (list: readonly number[]) => list.reduce((a, b) => a + b, 0)

function took(codes: ReadonlyMap<string, number>, item: TreatedItem): boolean {
  const def = DEFS.find(({ id }) => id === item.group)
  const has = (code: string) => codes.has(code.toUpperCase())
  if (def?.out?.some(has)) return false
  return item.codes.some((code) => has(code) && !def?.cond?.some((rule) => rule.code === code && rule.unless.some(has)))
}

type Again = { people: number; fresh: number; days: number[]; count: number | null }
/** 한 번 센 것은 다시 세지 않는다(사람 줄이 5만 줄이 넘음) */
const done = new Map<string, Again>()
function again(month: string, item: TreatedItem): Again {
  const key = `${month} ${item.group ?? ''} ${item.key}`
  const known = done.get(key) ?? countAgain(month, item)
  done.set(key, known)
  return known
}

/** 그 달 그 치료: 사람마다 받은 날 수 · 신환인 날 받았는지 · 건수 */
function countAgain(month: string, item: TreatedItem): Again {
  const list = GIVEN.filter((one) => one.month === month && took(one.codes, item))
  const days = new Map<number, number>()
  for (const { id } of list) days.set(id, (days.get(id) ?? 0) + 1)
  const times = [...days.values()]
  const mine = CODES.filter(([day, code]) => day.startsWith(month) && item.codes.some((one) => one.toUpperCase() === code.toUpperCase()))
  return {
    people: days.size,
    fresh: new Set(list.filter(({ fresh }) => fresh).map(({ id }) => id)).size,
    days: [times.filter((n) => n === 1).length, times.filter((n) => n === 2).length, times.filter((n) => n >= 3 && n < 6).length, times.filter((n) => n >= 6).length],
    count: item.plain ? add(mine.map(([, , count]) => count)) : null,
  }
}
const MANY = new Map([...new Set(GIVEN.map(({ month }) => month))].map((month) => [month, GIVEN.filter((one) => one.month === month)]))
const came = new Map([...MANY].map(([month, list]) => [month, { people: new Set(list.map(({ id }) => id)).size, fresh: list.filter(({ fresh }) => fresh).length }]))
const cameIn = (month: string) => came.get(month)!.people
const freshIn = (month: string) => came.get(month)!.fresh
const moved = (now: number, ago: number) => (ago === 0 ? null : Number(tenth(((now - ago) / ago) * 100)) * (now < ago ? -1 : 1) || 0)

/** 세 요인을 바꾸는 차례 여섯 가지를 하나하나 해 보고 평균 낸 몫 */
function shares(to: readonly number[], from: readonly number[]): number[] {
  const share = [0, 0, 0]
  for (const order of [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]]) {
    const at = [...from]
    for (const i of order) {
      const was = at[0]! * at[1]! * at[2]!
      at[i] = to[i]!
      share[i]! += (at[0]! * at[1]! * at[2]! - was) / 6
    }
  }
  // 4건이 소수 셈으로 3.999…가 된 것을 되돌린다
  return share.map((n) => (Math.abs(n - Math.round(n)) < 1e-7 ? Math.round(n) : n))
}

for (const [name, items] of [['묶음', GROUPS], ['처방 하나씩', codeItems(BOOK)]] as const) {
  const view = treatedView(BOOK, items)
  const find = <T extends { key: string }>({ rows, more }: { rows: readonly T[]; more: readonly T[] }, key: string) => [...rows, ...more].find((row) => row.key === key)

  describe(`AC-21409.1 ${name}`, () => {
    it('AC-21409.1 13달 모두 받은 분 · 신환 · 횟수 나눔 · 건수와 비율', () => {
      expect(view.items.length).toBeGreaterThan(3)
      for (const month of MONTHS)
        for (const item of view.items) {
          const want = again(month, item)
          const mine = figuresOf(monthIn(BOOK, month), item)
          const what = `${month} ${item.name}`
          expect(mine, what).toMatchObject(want)
          expect(add(mine.days!), what).toBe(want.people)
          expect(tenth(mine.per100!), what).toBe(tenth((want.people / cameIn(month)) * 100))
          expect(tenth(mine.fresh100!), what).toBe(tenth((want.fresh / freshIn(month)) * 100))
          if (want.people === 0) {
            expect([mine.each, mine.again], what).toEqual([null, null])
            continue
          }
          expect(tenth(mine.again!), what).toBe(tenth(((want.people - want.days[0]!) / want.people) * 100))
          if (want.count === null) expect(mine.each, what).toBeNull()
          else expect(cutTo(mine.each!, 2), what).toBe(cutTo(want.count / want.people, 2))
        }
    })

    it.each([
      ['year', '2025-11'],
      ['month', '2026-10'],
    ] as const)('AC-21409.1 받은 분 · 신환 표: %s', (against, before) => {
      const pair = pairOf(BOOK, NOW, against)
      const people = peopleView(view, pair)
      const fresh = freshView(view, pair)
      expect([people.head.now.people, people.head.ago.people]).toEqual([cameIn(NOW), cameIn(before)])
      expect([fresh.head.now, fresh.head.ago]).toEqual([freshIn(NOW), freshIn(before)])
      for (const item of view.items) {
        const [now, ago] = [again(NOW, item), again(before, item)]
        const row = find(people, item.key)
        if (now.people + ago.people === 0) expect(row, item.name).toBeUndefined()
        else expect(row, item.name).toMatchObject({ now: { people: now.people }, ago: { people: ago.people }, rate: moved(now.people, ago.people) })
        const line = find(fresh, item.key)
        if (now.fresh + ago.fresh === 0) {
          expect(line, item.name).toBeUndefined()
          continue
        }
        expect(line, item.name).toMatchObject({ now: now.fresh, ago: ago.fresh })
        expect(line!.gap, item.name).toBeCloseTo(Number(tenth((now.fresh / freshIn(NOW)) * 100)) - Number(tenth((ago.fresh / freshIn(before)) * 100)), 6)
      }
    })

    it.each([
      ['year', '2025-11'],
      ['month', '2026-10'],
    ] as const)('AC-21409.1 건수가 왜 달라졌나: %s', (against, before) => {
      const reasons = reasonView(view, pairOf(BOOK, NOW, against))
      let split = 0
      for (const item of view.items) {
        const [now, ago] = [again(NOW, item), again(before, item)]
        const row = find(reasons, item.key)
        if (now.count === null || now.count + ago.count! === 0) {
          expect(row, item.name).toBeUndefined()
          continue
        }
        const diff = now.count - ago.count!
        expect(row, item.name).toMatchObject({ from: ago.count, to: now.count, diff })
        if (now.people === 0 || ago.people === 0) {
          expect(row!.parts, item.name).toBeNull()
          continue
        }
        split++
        const want = shares([cameIn(NOW), now.people / cameIn(NOW), now.count / now.people], [cameIn(before), ago.people / cameIn(before), ago.count! / ago.people])
        // 1건 아래를 버리고 남는 건수는 가장 큰 몫에
        const whole = want.map((n) => Math.trunc(n) || 0)
        const biggest = want.reduce((best, n, i) => (Math.abs(n) > Math.abs(want[best]!) ? i : best), 0)
        whole[biggest]! += diff - add(whole)
        expect(row!.parts, item.name).toEqual(whole)
      }
      expect(split).toBeGreaterThan(1)
    })

    it('AC-21409.1 성적표 다섯 가지', () => {
      const text = { people: String, per100: tenth, fresh100: tenth, each: (n: number) => cutTo(n, 2), again: tenth }
      for (const measure of ['people', 'per100', 'fresh100', 'each', 'again'] as const) {
        const grid = treatedGrid(view, measure)
        expect(grid.months.map(({ month }) => month)).toEqual(MONTHS)
        for (const row of [...grid.rows, ...grid.more]) {
          const item = view.items.find(({ key }) => key === row.key)!
          const want = MONTHS.map((month) => {
            const { people, fresh, days, count } = again(month, item)
            if (measure === 'people') return String(people)
            if (measure === 'per100') return tenth((people / cameIn(month)) * 100)
            if (measure === 'fresh100') return tenth((fresh / freshIn(month)) * 100)
            if (people === 0 || (measure === 'each' && count === null)) return null
            return measure === 'each' ? cutTo(count! / people, 2) : tenth(((people - days[0]!) / people) * 100)
          })
          expect(
            row.values.map((value) => (value === null ? null : text[measure](value))),
            `${measure} ${row.name}`,
          ).toEqual(want)
          const known = want.filter((one) => one !== null).map(Number)
          const top = Math.max(...known)
          const peaks = known.length < 3 || known.every((one) => one === top) ? [] : MONTHS.filter((_, i) => want[i] !== null && Number(want[i]) === top)
          expect(row.peaks, `${measure} ${row.name}`).toEqual(peaks)
        }
      }
    })

    it('AC-21409.1 보고할 내용의 숫자', () => {
      const pair = pairOf(BOOK, NOW, 'year')
      for (const item of view.items) {
        const [now, ago] = [again(NOW, item), again('2025-11', item)]
        const lines = talkTreated(view, item, pair).join('\n')
        if (now.people === 0) {
          expect(lines).toBe(`${item.name}: 2026년 11월에는 받은 분이 없어요.`)
          continue
        }
        expect(lines.replaceAll(',', '')).toContain(`${item.name}: 2026년 11월에 ${now.people}분이 받았어요.`)
        expect(lines).toContain(`온 환자 100명 가운데 ${tenth((now.people / cameIn(NOW)) * 100)}명이에요.`)
        if (now.count !== null && ago.count! > 0 && now.count !== ago.count) expect(lines.replaceAll(',', '')).toContain(`건수는 작년 같은 달 ${ago.count}건에서 ${now.count}건으로 ${Math.abs(now.count - ago.count!)}건`)
      }
    })
  })
}

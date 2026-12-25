import { compare } from '../../summary'
import { cut, tableText } from '../daily/book'
import { one } from '../sum'
import { two } from '../who/people'
import { figuresOf, isSeen, type Figures, type Pair, type TreatedView } from './book'

// 치료마다 받은 분(REQ-21404) · 신환이 처음 온 날 받은 치료(REQ-21405, spec stats-deep-people)

type Few = Pick<Figures, 'people' | 'per100' | 'each'>
export type PeopleRow = { key: string; name: string; now: Few; ago: Few; /** 받은 분이 달라진 %(소수 첫째 자리 버림) */ rate: number | null }
export type PeopleView = { /** 온 환자 */ head: PeopleRow; rows: readonly PeopleRow[]; more: readonly PeopleRow[] }

/** 많은 차례, 모르는 줄은 맨 아래. 같으면 앞 차례 그대로 */
const byMost = <T>(rows: readonly T[], of: (row: T) => number | null) => [...rows].sort((a, b) => (of(b) ?? -1) - (of(a) ?? -1))

export function peopleView({ items }: TreatedView, pair: Pair): PeopleView {
  const { month, other } = pair
  const row = (key: string, name: string, now: Few, ago: Few): PeopleRow => ({ key, name, now, ago, rate: compare(now.people, ago.people)?.rate ?? null })
  const all = (people: number | null): Few => ({ people, per100: null, each: null })
  const rows = items.map((item) => row(item.key, item.name, figuresOf(month, item), figuresOf(other, item))).filter(({ now, ago }) => isSeen(pair, now.people, ago.people))
  return { head: row('all', '온 환자', all(month.people), all(other?.people ?? null)), ...cut(byMost(rows, ({ now }) => now.people)) }
}

const text = (value: number | null, how: (n: number) => string) => (value === null ? '' : how(value))
const signed = (n: number) => `${n < 0 ? '-' : ''}${one(n)}`

/** 표 복사 글: 모든 치료. 모르는 칸은 빈칸 */
export function peopleTsv({ head, rows, more }: PeopleView, { month: { month }, otherMonth }: Pair): string {
  return tableText([
    ['치료', `${month} 받은 분`, `${otherMonth} 받은 분`, '달라진 %', `${month} 환자 100명 가운데`, `${otherMonth} 환자 100명 가운데`, `${month} 한 분당 건수`, `${otherMonth} 한 분당 건수`],
    ...[head, ...rows, ...more].map(({ name, now, ago, rate }) => [name, text(now.people, String), text(ago.people, String), text(rate, signed), text(now.per100, one), text(ago.per100, one), text(now.each, two), text(ago.each, two)]),
  ])
}

/** now · ago = 신환으로 온 날 받은 분, per100 · agoPer100 = 신환 100명 가운데, gap = 보이는 두 숫자의 차이 */
export type FreshRow = { key: string; name: string; now: number | null; ago: number | null; per100: number | null; agoPer100: number | null; gap: number | null }
export type FreshView = { /** 신환 */ head: FreshRow; rows: readonly FreshRow[]; more: readonly FreshRow[] }

export function freshView({ items }: TreatedView, pair: Pair): FreshView {
  const { month, other } = pair
  const rows = items.map((item): FreshRow => {
    const [now, ago] = [figuresOf(month, item), figuresOf(other, item)]
    // 버려서 보이는 숫자끼리 뺀다(12.3과 10.1이면 2.2)
    const gap = now.fresh100 === null || ago.fresh100 === null ? null : Math.round((Number(one(now.fresh100)) - Number(one(ago.fresh100))) * 10) / 10
    return { key: item.key, name: item.name, now: now.fresh, ago: ago.fresh, per100: now.fresh100, agoPer100: ago.fresh100, gap }
  })
  return {
    head: { key: 'all', name: '신환', now: month.fresh, ago: other?.fresh ?? null, per100: null, agoPer100: null, gap: null },
    ...cut(byMost(rows.filter(({ now, ago }) => isSeen(pair, now, ago)), ({ now }) => now)),
  }
}

export function freshTsv({ head, rows, more }: FreshView, { month: { month }, otherMonth }: Pair): string {
  return tableText([
    ['치료', `${month} 받은 신환`, `${otherMonth} 받은 신환`, `${month} 신환 100명 가운데`, `${otherMonth} 신환 100명 가운데`, '차이'],
    ...[head, ...rows, ...more].map(({ name, now, ago, per100, agoPer100, gap }) => [name, text(now, String), text(ago, String), text(per100, one), text(agoPer100, one), text(gap, signed)]),
  ])
}

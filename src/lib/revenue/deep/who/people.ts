import { addMonths } from '@/lib/analytics/dates'
import { compare } from '../../summary'
import { one, rateOf } from '../sum'
import { findMonth, monthLabel, shownOf, type WhoBook, type WhoMonth } from './book'

// 환자 한 분 · 늘고 준 나이대(spec stats-deep-who REQ-21203 · REQ-21204)

const EPSILON = 1e-9
/** 소수 둘째 자리에서 버린 글자(한 분이 온 횟수는 달마다 차이가 작아 첫째 자리로는 안 보인다) */
export const two = (n: number) => (Math.trunc(n * 100 + EPSILON) / 100).toFixed(2)

export type PeopleRow = Pick<WhoMonth, 'month' | 'state'> & {
  people: number | null
  /** 작년 같은 달보다 %(소수 첫째 자리 버림) */
  peopleRate: number | null
  /** 한 분이 온 횟수 = 내원 ÷ 환자(실수) */
  times: number | null
  /** 한 분당 매출 = 매출 ÷ 환자(원 미만 버림) */
  won: number | null
  wonRate: number | null
}

/** 그 달 환자 수 · 한 분이 온 횟수 · 한 분당 매출 */
export function perPerson(month: WhoMonth | null): Pick<PeopleRow, 'people' | 'times' | 'won'> {
  if (month === null || month.sections === null) return { people: null, times: null, won: null }
  const { people } = month.sections.mix
  return { people, times: month.visits / people, won: month.revenue === null ? null : Math.trunc(month.revenue / people) }
}

const rate = (now: number | null, before: number | null) => (before === null || before <= 0 ? null : (compare(now, before)?.rate ?? null))

export function peopleRows(book: WhoBook): PeopleRow[] {
  return shownOf(book).map((month) => {
    const now = perPerson(month)
    const ago = perPerson(findMonth(book, addMonths(month.month, -12)))
    return { month: month.month, state: month.state, ...now, peopleRate: rate(now.people, ago.people), wonRate: rate(now.won, ago.won) }
  })
}

/** 쓸 수 있는 달 셋 이상에서 가장 높은 달과 낮은 달. 같은 값이면 새 달, 모두 같으면 없음 */
export function peopleExtremes(rows: readonly PeopleRow[], what: 'people' | 'times' | 'won'): { high: string | null; low: string | null } {
  const sure = rows.flatMap((row) => (row[what] === null ? [] : [{ month: row.month, value: row[what] }]))
  const values = sure.map(({ value }) => value)
  const [max, min] = [Math.max(...values), Math.min(...values)]
  if (sure.length < 3 || max === min) return { high: null, low: null }
  return { high: sure.find(({ value }) => value === max)!.month, low: sure.find(({ value }) => value === min)!.month }
}

const rateText = (value: number | null) => (value === null ? '' : `${value < 0 ? '-' : ''}${one(value)}%`)

export function peopleTsv(rows: readonly PeopleRow[]): string {
  const head = ['달', '환자', '작년보다 환자', '한 분이 온 횟수', '한 분당 매출', '작년보다 한 분당 매출']
  const body = rows.map((row) => [monthLabel(row), row.people === null ? '' : String(row.people), rateText(row.peopleRate), row.times === null ? '' : two(row.times), row.won === null ? '' : String(row.won), rateText(row.wonRate)])
  return [head, ...body].map((line) => line.join('\t')).join('\n')
}

export type AgeMove = { name: string; from: number; to: number; /** 그 달 환자 가운데 % */ fromShare: number; toShare: number }
export type AgeMoves = { lack: string[] } | { other: string; before: number; now: number; rows: AgeMove[] }

/** 나이 차례 그대로. 어느 한쪽 달을 쓸 수 없으면 그 달들을 준다 */
export function ageMoves(book: WhoBook, month: string, against: 'year' | 'month'): AgeMoves {
  const other = addMonths(month, against === 'year' ? -12 : -1)
  const [now, before] = [month, other].map((one) => findMonth(book, one)?.sections?.mix ?? null)
  const lack = [...(now ? [] : [month]), ...(before ? [] : [other])]
  if (!now || !before) return { lack }
  const rows = now.age.map(({ name, people: to }, i): AgeMove => {
    const from = before.age[i]!.people
    return { name, from, to, fromShare: rateOf(from, before.people)!, toShare: rateOf(to, now.people)! }
  })
  return { other, before: before.people, now: now.people, rows: rows.filter(({ from, to }) => from > 0 || to > 0) }
}

/** 표 복사 글(보이는 표 그대로) */
export function agesTsv({ other, before, now, rows }: Extract<AgeMoves, { rows: unknown }>, month: string): string {
  const head = ['나이대', `${other} 환자`, `${month} 환자`, `${other} 비율`, `${month} 비율`, '차이']
  const body = rows.map(({ name, from, to, fromShare, toShare }) => [name, from, to, `${one(fromShare)}%`, `${one(toShare)}%`, to - from])
  return [head, ...body, ['모두', before, now, '', '', now - before]].map((line) => line.join('\t')).join('\n')
}

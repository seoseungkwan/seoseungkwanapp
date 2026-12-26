import { settle, shapley } from '@/lib/consulting/decompose'
import type { AgainWindow } from '@/types/payload'
import { tableText } from '../daily/book'
import { one } from '../sum'
import { AGAINST_NAMES, type Against } from '../treated/book'
import { addLines, againPair, againShown, extremes, freshIn, gapOf, monthIn, monthLabel, shareOf, stateOf, weekdayLines, type AgainBook, type AgainMonth, type FreshLine } from './book'

// 신환이 다시 왔나(spec stats-deep-again REQ-21503) · 며칠 만에 다시 왔나(REQ-21504) · 처음 온 요일마다(REQ-21505)

export const PART_NAMES = ['신환 수', '다시 온 비율'] as const
export const WEEKDAY_NAMES = ['월요일', '화요일', '수요일', '목요일', '금요일', '토요일', '일요일'] as const

/** rate · agoRate = 다시 온 %(실수), gap = 보이는 두 비율의 차이 */
type Rates = { rate: number | null; agoRate: number | null; gap: number | null }
const ratesOf = (now: FreshLine | null, ago: FreshLine | null): Rates => {
  const [rate, agoRate] = [now, ago].map((line) => (line === null ? null : shareOf(line.back, line.fresh))) as [number | null, number | null]
  return { rate, agoRate, gap: gapOf(rate, agoRate) }
}

export type MonthLine = Rates & {
  month: string
  /** 표 복사 글의 달 이름(쓸 수 없으면 까닭도) */
  label: string
  fresh: number | null
  back: number | null
  /** 견줄 달보다 달라진 다시 온 신환 수와, 그것을 PART_NAMES 차례로 나눈 몫(더하면 diff). 견줄 수 없거나 어느 한쪽 신환이 0명이면 null */
  diff: number | null
  parts: readonly number[] | null
}
/** high · low = 다시 온 %가 가장 높은 달 · 가장 낮은 달 */
export type MonthsView = { against: Against; rows: readonly MonthLine[]; high: readonly string[]; low: readonly string[] }

/** 다시 온 신환 = 신환 × 다시 온 비율. 달라진 수를 차례 없이 공평하게 둘로 나눈다('건수가 왜 달라졌나'와 같은 셈) */
export function splitBack(now: FreshLine | null, ago: FreshLine | null): Pick<MonthLine, 'diff' | 'parts'> {
  if (now === null || ago === null || now.fresh === 0 || ago.fresh === 0) return { diff: null, parts: null }
  const diff = now.back - ago.back
  const factors = ({ fresh, back }: FreshLine) => [fresh, back / fresh]
  const parts = shapley(factors(now), factors(ago), ([fresh, share]) => fresh! * share!)
  // 딱 4명인 몫이 소수 셈으로 3.999…가 되면 1명이 옆 몫으로 넘어간다 → 소수 아홉째 자리로 맞춘 뒤 버린다
  return { diff, parts: settle(parts.map((n) => Math.round(n * 1e9) / 1e9), diff) }
}

export function monthsView(book: AgainBook, against: Against, win: AgainWindow): MonthsView {
  const rows = againShown(book).map((month): MonthLine => {
    const [now, ago] = [freshIn(month, win), freshIn(againPair(book, month.month, against, win).other, win)]
    // 볼 수 없는 달은 견줄 숫자도 비운다
    return { month: month.month, label: monthLabel(month, win), fresh: now?.fresh ?? null, back: now?.back ?? null, ...ratesOf(now, now === null ? null : ago), ...splitBack(now, ago) }
  })
  const { high, low } = extremes(rows.map(({ rate }) => rate))
  const names = (at: readonly number[]) => at.map((i) => rows[i]!.month)
  return { against, rows, high: names(high), low: names(low) }
}

const text = (value: number | null, how: (n: number) => string = String) => (value === null ? '' : how(value))
const signed = (n: number) => `${n < 0 ? '-' : ''}${one(n)}`

/** 표 복사 글. 모르는 칸은 빈칸 */
export const monthsTsv = ({ against, rows }: MonthsView, win: AgainWindow): string =>
  tableText([
    ['달', '신환', `${win}일 안에 다시 온 신환`, '다시 온 %', `${AGAINST_NAMES[against]} %`, '차이', '달라진 수', ...PART_NAMES],
    ...rows.map(({ label, fresh, back, rate, agoRate, gap, diff, parts }) => [label, text(fresh), text(back), text(rate, one), text(agoRate, one), text(gap, signed), text(diff), ...PART_NAMES.map((_, i) => text(parts === null ? null : parts[i]!))]),
  ])

export type Step = { name: string; people: number; /** 신환 가운데 % */ share: number | null }

/** 신환을 며칠 만에 다시 왔는지로 나눈다. 모두 더하면 신환이다 */
export function stepsOf(line: FreshLine | null, win: AgainWindow): Step[] | null {
  if (line === null) return null
  const { fresh, back, by } = line
  const step = (name: string, people: number): Step => ({ name, people, share: shareOf(people, fresh) })
  return [
    step('7일 안', by[0]),
    ...(win >= 14 ? [step('8~14일', by[1] - by[0])] : []),
    ...(win >= 30 ? [step('15~30일', by[2] - by[1])] : []),
    step(`${win}일 안에는 안 옴`, fresh - back),
  ]
}

export type WeekdayLine = Rates & { name: string; fresh: number; back: number; mark: 'high' | 'low' | null }
export type WeekdayView = {
  /** 더한 달, 새 달부터 */
  months: readonly string[]
  /** 날 수가 다 지난 가장 최근 달 수(12까지). months보다 많으면 못 쓰는 달이 있다 */
  wanted: number
  /** 앞 1년에 짝이 되는 달이 모두 있는가 */
  compared: boolean
  head: WeekdayLine
  /** 신환이 있던 요일만, 월요일부터 */
  rows: readonly WeekdayLine[]
}

export function weekdayView(book: AgainBook, win: AgainWindow): WeekdayView {
  const wanted = book.months.filter((month) => stateOf(month, win) !== 'soon').slice(0, 12)
  const used = wanted.filter((month) => stateOf(month, win) === 'ok')
  const before = used.flatMap(({ month }): AgainMonth[] => {
    const ago = againPair(book, month, 'year', win).other
    return ago === null || stateOf(ago, win) !== 'ok' ? [] : [ago]
  })
  const compared = used.length > 0 && before.length === used.length
  const [now, ago] = [weekdayLines(used, win), compared ? weekdayLines(before, win) : null]
  const line = (name: string, mine: FreshLine, other: FreshLine | null): WeekdayLine => ({ name, fresh: mine.fresh, back: mine.back, ...ratesOf(mine, other), mark: null })
  const rows = WEEKDAY_NAMES.flatMap((name, i) => (now[i]!.fresh === 0 ? [] : [line(name, now[i]!, ago === null ? null : ago[i]!)]))
  const { high, low } = extremes(rows.map(({ rate }) => rate))
  return {
    months: used.map(({ month }) => month),
    wanted: wanted.length,
    compared,
    head: line('전체', addLines(now), ago === null ? null : addLines(ago)),
    rows: rows.map((row, i) => ({ ...row, mark: high.includes(i) ? 'high' : low.includes(i) ? 'low' : null })),
  }
}

export const weekdayTsv = ({ head, rows }: WeekdayView, win: AgainWindow): string =>
  tableText([
    ['처음 온 요일', '신환', `${win}일 안에 다시 온 신환`, '다시 온 %', '앞 1년 %', '차이'],
    ...[head, ...rows].map(({ name, fresh, back, rate, agoRate, gap }) => [name, text(fresh), text(back), text(rate, one), text(agoRate, one), text(gap, signed)]),
  ])

/** 그 달 신환 줄(글 · 막대가 함께 쓴다) */
export const freshOf = (book: AgainBook, month: string, win: AgainWindow) => freshIn(monthIn(book, month), win)

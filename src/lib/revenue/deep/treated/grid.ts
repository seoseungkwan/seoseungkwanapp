import { cut, tableText } from '../daily/book'
import { one } from '../sum'
import { monthLabel } from '../who/book'
import { two } from '../who/people'
import { figuresOf, treatedShown, type TreatedMonth, type TreatedView } from './book'

// 치료받은 분 성적표(spec stats-deep-people REQ-21407): 치료마다 한 줄, 새 달부터 13달. 볼 달 · 견줄 때와 상관없다

export type TreatedMeasure = 'people' | 'per100' | 'fresh100' | 'each' | 'again'
/** peaks = 아는 달 셋 이상에서 가장 높은 달(화면에 같은 숫자로 보이는 달은 모두). 모두 같은 숫자로 보이면 빈 목록. among = 숫자를 아는 달 수 */
export type TreatedRow = { key: string; name: string; values: readonly (number | null)[]; peaks: readonly string[]; among: number }
export type TreatedGrid = { measure: TreatedMeasure; months: readonly TreatedMonth[]; head: TreatedRow | null; rows: readonly TreatedRow[]; more: readonly TreatedRow[] }

/** 화면 · 표 글에 보이는 숫자(소수 자리 버림) */
export const measureText = (value: number, measure: TreatedMeasure) => (measure === 'people' ? String(value) : measure === 'each' ? two(value) : one(value))

export function treatedRow(months: readonly TreatedMonth[], measure: TreatedMeasure, { key, name }: { key: string; name: string }, valueOf: (month: TreatedMonth) => number | null): TreatedRow {
  const values = months.map(valueOf)
  const known = values.flatMap((value, i) => (value === null ? [] : [{ value, month: months[i]!.month, text: measureText(value, measure) }]))
  const top = known.reduce<(typeof known)[number] | null>((best, one) => (best === null || one.value > best.value ? one : best), null)
  const same = known.filter(({ text }) => text === top?.text)
  return { key, name, values, peaks: known.length < 3 || same.length === known.length ? [] : same.map(({ month }) => month), among: known.length }
}

export function treatedGrid({ book, items }: TreatedView, measure: TreatedMeasure): TreatedGrid {
  const months = treatedShown(book)
  const rows = items.map((item) => treatedRow(months, measure, item, (month) => figuresOf(month, item)[measure]))
  return {
    measure,
    months,
    head: measure === 'people' ? treatedRow(months, measure, { key: 'all', name: '온 환자' }, ({ people }) => people) : null,
    ...cut(rows.filter(({ values }) => values.some((value) => value !== null))),
  }
}

/** 표 복사 글: 모든 치료. 모르는 달은 빈칸 */
export const gridTsv = ({ measure, months, head, rows, more }: TreatedGrid): string =>
  tableText([['치료', ...months.map(monthLabel)], ...[...(head === null ? [] : [head]), ...rows, ...more].map(({ name, values }) => [name, ...values.map((value) => (value === null ? '' : measureText(value, measure)))])])

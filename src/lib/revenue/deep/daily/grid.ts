import { monthPart } from '../days'
import { isWhole } from '../rx/book'
import { one } from '../sum'
import { avgOf, cut, daysAt, isSure, lackOf, looksSame, MONTHS_SHOWN, statOf, tableText, type DailyRow, type DailySpan, type DailyView } from './book'

// 하루 치료량 성적표(spec stats-deep-daily REQ-21306): 치료마다 한 줄, 새 달부터 13달

export type GridMeasure = 'avg' | 'best' | 'zero'
/** until = 그 달에서 센 마지막 날(며칠) */
export type GridMonth = DailySpan & { month: string; partial: boolean; until: number }
/** peak = 빠짐없이 아는 끝난 달 셋 이상에서 가장 높은 달(같으면 새 달). 모두 같은 숫자로 보이면 null. among = 견준 달 수 */
export type GridRow = { key: string; name: string; values: readonly (number | null)[]; peak: string | null; among: number }
export type DailyGrid = { measure: GridMeasure; months: readonly GridMonth[]; head: GridRow | null; rows: readonly GridRow[]; more: readonly GridRow[] }

export const gridMonths = ({ book }: DailyView): GridMonth[] =>
  book.months.slice(0, MONTHS_SHOWN).map((month) => {
    const range = monthPart(month, book.end)
    return { month, partial: !isWhole(month, book.end), until: Number(range.to.slice(8)), range, lack: lackOf(book, range), at: daysAt(book, range) }
  })

export function gridRow({ key, name, values }: DailyRow, months: readonly GridMonth[], measure: GridMeasure): GridRow {
  const cells = months.map((month) => {
    const stat = statOf(values, month.at)
    const value = stat.days === 0 ? null : measure === 'avg' ? avgOf(stat) : measure === 'zero' ? stat.zero : stat.best === null ? 0 : values[stat.best]!
    return { month: month.month, value, sure: !month.partial && isSure(month) && stat.days === month.at.length }
  })
  const sure = cells.flatMap(({ month, value, sure }) => (sure && value !== null ? [{ month, value }] : []))
  const max = Math.max(...sure.map(({ value }) => value))
  const none = measure === 'zero' || sure.length < 3 || sure.every(({ value }) => looksSame(value, max))
  return { key, name, values: cells.map(({ value }) => value), peak: none ? null : sure.find(({ value }) => value === max)!.month, among: sure.length }
}

export function dailyGrid(view: DailyView, measure: GridMeasure): DailyGrid {
  const months = gridMonths(view)
  const at = months.flatMap((month) => month.at)
  return {
    measure,
    months,
    head: measure === 'zero' ? null : gridRow(view.visits, months, measure),
    ...cut(view.rows.filter(({ values }) => statOf(values, at).sum > 0).map((row) => gridRow(row, months, measure))),
  }
}

/** 표 복사 글: 모든 치료. 하루 평균은 소수 첫째 자리, 모르는 달은 빈칸 */
export function gridTsv({ measure, months, head, rows, more }: DailyGrid): string {
  const names = months.map(({ month, partial, until, lack }) => {
    const notes = [...(partial ? [`${until}일까지`] : []), ...(lack > 0 ? [`모르는 날 ${lack}일`] : [])]
    return notes.length === 0 ? month : `${month} (${notes.join(' · ')})`
  })
  const text = (value: number | null) => (value === null ? '' : measure === 'avg' ? one(value) : String(value))
  return tableText([['치료', ...names], ...[...(head === null ? [] : [head]), ...rows, ...more].map(({ name, values }) => [name, ...values.map(text)])])
}

import { cutsOf, stepOf } from '../calendar'
import { CROWD } from '../groups'
import { one } from '../sum'
import { avgOf, cut, looksSame, statOf, tableText, type DailyPeriod, type DailyRow, type DailyView } from './book'

// 요일마다(REQ-21304) · 환자가 몰리는 날에도 느나(REQ-21305) · 하루에 몇 건 했나(REQ-21307, spec stats-deep-daily)

const WEEKDAYS = ['월', '화', '수', '목', '금', '토', '일'] as const
const sumAt = (values: DailyRow['values'], at: readonly number[]) => statOf(values, at).sum
const cellText = (value: number | null) => (value === null ? '' : one(value))

export type WeekdayMeasure = 'avg' | 'per'
/** high · low = 가장 많은 · 가장 적은 요일의 칸 차례(같은 숫자로 보이는 요일은 모두). 모두 같은 숫자로 보이면 빈 목록 */
export type WeekdayRow = { key: string; name: string; values: readonly (number | null)[]; high: readonly number[]; low: readonly number[] }
export type WeekdayView = { columns: readonly { weekday: number; name: string; days: number }[]; head: WeekdayRow | null; rows: readonly WeekdayRow[]; more: readonly WeekdayRow[] }

function edges(values: readonly (number | null)[]): Pick<WeekdayRow, 'high' | 'low'> {
  const known = values.filter((value) => value !== null)
  const [max, min] = [Math.max(...known), Math.min(...known)]
  if (known.length === 0 || looksSame(max, min)) return { high: [], low: [] }
  const at = (edge: number) => values.flatMap((value, i) => (value !== null && looksSame(value, edge) ? [i] : []))
  return { high: at(max), low: at(min) }
}

/** 진료한 요일만, 월~일 차례. 하루 평균은 그 요일에 진료한 날 수로, 내원 100건당은 그 요일 내원 합으로 나눈다(내원을 모르는 날이 들면 null) */
export function weekdayView({ book, rows, visits }: DailyView, period: DailyPeriod, measure: WeekdayMeasure): WeekdayView {
  const parts = WEEKDAYS.map((name, i) => ({ weekday: i + 1, name, at: period.at.filter((at) => book.days[at]!.weekday === i + 1) })).filter(({ at }) => at.length > 0)
  const came = parts.map(({ at }) => {
    const stat = statOf(visits.values, at)
    return stat.days === at.length && stat.sum > 0 ? stat.sum : null
  })
  const rowOf = ({ key, name, values }: DailyRow): WeekdayRow => {
    const cells = parts.map(({ at }, i) => (measure === 'avg' ? avgOf(statOf(values, at)) : came[i] === null ? null : (sumAt(values, at) / came[i]!) * 100))
    return { key, name, values: cells, ...edges(cells) }
  }
  return {
    columns: parts.map(({ weekday, name, at }) => ({ weekday, name, days: at.length })),
    head: measure === 'avg' ? rowOf(visits) : null,
    ...cut(rows.filter(({ values }) => sumAt(values, period.at) > 0).map(rowOf)),
  }
}

export const weekdayTsv = ({ columns, head, rows, more }: WeekdayView): string =>
  tableText([['치료', ...columns.map(({ name, days }) => `${name} (${days}일)`)], ...[...(head === null ? [] : [head]), ...rows, ...more].map(({ name, values }) => [name, ...values.map(cellText)])])

export type CrowdRow = { key: string; name: string; /** 묶음마다 하루 평균 */ values: readonly number[]; /** 붐비는 날 ÷ 한산한 날. 한산한 날에 한 건도 없으면 null */ times: number | null }
export type CrowdView = { groups: readonly { name: string; min: number; max: number; days: number }[]; head: CrowdRow; rows: readonly CrowdRow[]; more: readonly CrowdRow[] }

/** 진료한 날을 내원 수로 네 묶음([내원 · 매출]의 '붐비는 날과 한산한 날'과 같은 나눔). 한산한 날 · 붐비는 날이 하나라도 없으면 null */
export function crowdView({ book, rows, visits }: DailyView, period: DailyPeriod): CrowdView | null {
  const list = period.at.flatMap((at) => (book.days[at]!.visits === null ? [] : [{ at, visits: book.days[at]!.visits! }]))
  const cuts = cutsOf(
    list.map((row) => row.visits),
    CROWD.length,
  )
  const parts = CROWD.map((name, i) => ({ name, list: list.filter((row) => stepOf(row.visits, cuts) === i) }))
  if (parts[0]!.list.length === 0 || parts.at(-1)!.list.length === 0) return null
  const groups = parts.filter((part) => part.list.length > 0)
  const rowOf = ({ key, name, values }: DailyRow): CrowdRow => {
    const cells = groups.map((group) => sumAt(values, group.list.map(({ at }) => at)) / group.list.length)
    return { key, name, values: cells, times: cells[0] === 0 ? null : cells.at(-1)! / cells[0]! }
  }
  return {
    groups: groups.map((group) => {
      const came = group.list.map((row) => row.visits)
      return { name: group.name, min: Math.min(...came), max: Math.max(...came), days: came.length }
    }),
    head: rowOf(visits),
    ...cut(rows.map(rowOf).filter(({ values }) => values.some((value) => value > 0))),
  }
}

export const crowdRange = ({ min, max }: { min: number; max: number }) => (min === max ? `${min}건` : `${min}~${max}건`)

export const crowdTsv = ({ groups, head, rows, more }: CrowdView): string =>
  tableText([
    ['치료', ...groups.map((group) => `${group.name} (${crowdRange(group)}, ${group.days}일)`), '붐비는 날 ÷ 한산한 날'],
    ...[head, ...rows, ...more].map(({ name, values, times }) => [name, ...values.map(one), cellText(times)]),
  ])

const BINS = 8
const TOP = 5
export type DailyDetail = {
  /** 진료한 날 수 */
  days: number
  /** 하루 from~to건 한 날이 며칠인가. 첫 칸은 0건이고 나머지는 같은 너비로 여덟 칸까지 */
  bins: readonly { from: number; to: number; days: number }[]
  /** 가장 많이 한 날부터(같으면 새 날부터). 0건인 날은 없다 */
  top: readonly { day: string; count: number; visits: number | null }[]
}

export function detailOf({ book, rows }: DailyView, key: string, period: DailyPeriod): DailyDetail {
  const values = rows.find((row) => row.key === key)?.values
  const list = values === undefined ? [] : period.at.map((at) => ({ day: book.days[at]!.day, count: values[at]!, visits: book.days[at]!.visits }))
  const most = Math.max(0, ...list.map(({ count }) => count))
  const step = Math.max(1, Math.ceil(most / BINS))
  const daysIn = (from: number, to: number) => ({ from, to, days: list.filter(({ count }) => count >= from && count <= to).length })
  return {
    days: list.length,
    bins: [daysIn(0, 0), ...Array.from({ length: Math.ceil(most / step) }, (_, i) => daysIn(i * step + 1, (i + 1) * step))],
    top: list
      .filter(({ count }) => count > 0)
      .sort((a, b) => b.count - a.count || (a.day < b.day ? 1 : -1))
      .slice(0, TOP),
  }
}

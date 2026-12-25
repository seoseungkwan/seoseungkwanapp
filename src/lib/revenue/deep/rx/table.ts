import { monthPart } from '../days'
import { one } from '../sum'
import { blindCodes, isWhole, lackOf, linesIn, NO_SUM, pool, regroup, visitsIn, type RxBook, type RxSum, type RxUnit } from './book'
import type { DateRange } from '@/types/dates'

// 처방 성적표(spec stats-deep-rx REQ-21104): 최근 13달을 처방마다 한 줄씩 + 최고 달 + 표 복사 글

const MONTHS_SHOWN = 13
const ROWS_SHOWN = 15

export type RxMeasure = 'count' | 'won' | 'price' | 'per'
export type RxMonth = { month: string; range: DateRange; partial: boolean; /** 처방을 모르는 날 수 */ lack: number; /** 하루도 모름(0이 아니라 빈 칸으로 보인다) */ empty: boolean; /** 처방을 아는 날의 내원 */ visits: number | null }
export type RxRow = { key: string; name: string; sums: readonly RxSum[] }
export type RxTable = {
  months: readonly RxMonth[]
  rows: readonly RxRow[]
  /** 표에 안 보이는 나머지(표 복사에는 들어간다)와 그 합 */
  more: readonly RxRow[]
  rest: RxRow | null
  all: RxRow
  /** 금액을 모르는 줄이 든 처방 수(묶음으로 보아도 처방으로 센다) */
  blind: number
}

const wonOf = ({ sums }: RxRow) => sums.reduce((sum, { won }) => sum + won, 0)
const countOf = ({ sums }: RxRow) => sums.reduce((sum, { count }) => sum + count, 0)
/** 여러 줄의 달마다 합 */
const totalOf = (key: string, name: string, rows: readonly RxRow[], months: number): RxRow => ({
  key,
  name,
  sums: Array.from({ length: months }, (_, i) => pool(rows.map(({ sums }) => sums[i]!))),
})

export function rxTable(book: RxBook, unit: RxUnit): RxTable {
  const months = book.months.slice(0, MONTHS_SHOWN).map((month): RxMonth => {
    const range = monthPart(month, book.end)
    const lack = lackOf(book, range)
    return { month, range, partial: !isWhole(month, book.end), lack, empty: lack === Number(range.to.slice(8)), visits: visitsIn(book, range) }
  })
  const raw = months.map(({ range }) => linesIn(book, range))
  const lines = raw.map((one) => regroup(one, unit))
  const rows = [...new Set(lines.flatMap((one) => [...one.keys()]))].map((key): RxRow => ({ key, name: unit.nameOf(key), sums: lines.map((one) => one.get(key) ?? NO_SUM) }))
  rows.sort((a, b) => wonOf(b) - wonOf(a) || countOf(b) - countOf(a) || (a.key < b.key ? -1 : 1))
  // 묶음에 없는 처방은 묶음이 아니라 차례와 상관없이 맨 뒤 한 줄이다
  const ranked = rows.filter(({ key }) => key !== unit.aside)
  const aside = rows.filter(({ key }) => key === unit.aside)
  const more = ranked.slice(ROWS_SHOWN)
  return {
    months,
    rows: [...ranked.slice(0, ROWS_SHOWN), ...aside],
    more,
    rest: more.length === 0 ? null : totalOf('rest', `그 밖 ${more.length}가지`, more, months.length),
    all: totalOf('all', '모두', rows, months.length),
    blind: blindCodes(raw).size,
  }
}

/** 한 칸의 값. 한 건 값은 금액을 아는 건수로 나눠 원 미만 버림, 내원 100건당은 실수. 모르면 null */
export function valueOf({ count, won, priced, blind }: RxSum, visits: number | null, measure: RxMeasure): number | null {
  if (measure === 'count') return count
  if (measure === 'per') return visits === null || visits === 0 ? null : (count / visits) * 100
  if (blind) return null
  return measure === 'won' ? won : priced === 0 ? null : Math.floor(won / priced)
}

/** 표 한 칸: 처방을 하루도 모르는 달은 0이 아니라 모름이다 */
export const cellOf = ({ months }: RxTable, { sums }: RxRow, i: number, measure: RxMeasure): number | null => (months[i]!.empty ? null : valueOf(sums[i]!, months[i]!.visits, measure))

/** 빠짐없이 아는 끝난 달 셋 이상에서 가장 많은 달(같은 값이면 새 달). 모두 같으면 없음(AC-21104.2). 금액을 모르는 처방이 섞인 달은 금액으로 견주지 않는다 */
export function peakOf({ months }: RxTable, { sums }: RxRow, measure: RxMeasure): string | null {
  const sure = months.flatMap(({ month, partial, lack, visits }, i) => {
    const sum = sums[i]!
    const foggy = (measure === 'won' || measure === 'price') && sum.priced !== sum.count
    const value = partial || lack > 0 || foggy ? null : valueOf(sum, visits, measure)
    return value === null ? [] : [{ month, value }]
  })
  const max = Math.max(...sure.map(({ value }) => value))
  return sure.length < 3 || sure.every(({ value }) => value === max) ? null : sure.find(({ value }) => value === max)!.month
}

/** 표 복사 글: 처방 모두 + 모두 줄. 금액 · 건수는 정수, 내원 100건당은 소수 첫째 자리, 모르면 빈칸 */
export function rxTsv(table: RxTable, measure: RxMeasure): string {
  const { months, rows, more, all } = table
  const head = months.map(({ month, range, partial, lack }) => {
    const notes = [...(partial ? [`${Number(range.to.slice(8))}일까지`] : []), ...(lack > 0 ? [`모르는 날 ${lack}일`] : [])]
    return notes.length === 0 ? month : `${month} (${notes.join(' · ')})`
  })
  const cells = (row: RxRow) =>
    months.map((_, i) => {
      const value = cellOf(table, row, i, measure)
      return value === null ? '' : measure === 'per' ? one(value) : String(value)
    })
  return [['처방', ...head], ...[...rows, ...more, all].map((row) => [row.name, ...cells(row)])].map((line) => line.join('\t')).join('\n')
}

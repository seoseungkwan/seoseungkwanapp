import type { AgainWindow } from '@/types/payload'
import { cut, tableText } from '../daily/book'
import { one } from '../sum'
import { againShown, canCompareRx, extremes, gapOf, monthLabel, rxIn, rxLackOf, type AgainBook, type AgainMonth, type AgainPair, type RxLine } from './book'

// 처방을 시작한 분이 또 받았나(spec stats-deep-again REQ-21506) · 또 받은 비율 성적표(REQ-21507). 처방 하나씩만 센다:
// 저장된 것은 처방마다 몇 분인지뿐이라 묶음으로는 겹친 분을 뺄 수 없다

export type AgainItem = { /** 대문자 처방 코드 */ key: string; name: string }

/** 볼 처방. codes = 묶음에 든 처방만, null = 모든 처방 */
export function againItems({ names }: AgainBook, codes: readonly string[] | null): AgainItem[] {
  const wanted = codes === null ? null : new Set(codes.map((code) => code.toUpperCase()))
  return [...names].flatMap(([key, name]) => (wanted === null || wanted.has(key) ? [{ key, name: name === '' ? key : `${name} (${key})` }] : [])).sort((a, b) => (a.key < b.key ? -1 : 1))
}

export type RxRow = AgainItem & { now: RxLine; ago: RxLine; /** 보이는 두 비율의 차이 */ gap: number | null }
/** more = 화면에는 없고 표 복사에만 드는 줄 */
export type RxView = { rows: readonly RxRow[]; more: readonly RxRow[] }

/** 시작한 분이 많은 차례, 모르는 줄은 맨 아래 */
export function rxView(items: readonly AgainItem[], pair: AgainPair): RxView {
  const { month, other, win } = pair
  const rows = items.flatMap((item): RxRow[] => {
    const [now, ago] = [rxIn(month, item.key, win), rxIn(other, item.key, win)]
    // 두 달 다 시작한 분이 없으면 뺀다. 견줄 달은 쓸 수 있는데 이 처방만 모르면 그만둔 처방일 수 있어 남긴다
    const seen = now.starts !== 0 || (ago.starts === null ? canCompareRx(pair) : ago.starts !== 0)
    return seen ? [{ ...item, now, ago, gap: gapOf(now.rate, ago.rate) }] : []
  })
  return cut(rows.sort((a, b) => (b.now.starts ?? -1) - (a.now.starts ?? -1) || (a.key < b.key ? -1 : 1)))
}

const text = (value: number | null, how: (n: number) => string = String) => (value === null ? '' : how(value))

/** 표 복사 글: 모든 줄. 모르는 칸은 빈칸 */
export function rxTsv({ rows, more }: RxView, { month: { month }, otherMonth }: AgainPair): string {
  const heads = ['시작한 분', '또 받은 분', '또 받은 %', '한 분이 더 받은 횟수']
  const cells = ({ now, ago }: RxRow) => [text(now.starts), text(ago.starts), text(now.back), text(ago.back), text(now.rate, one), text(ago.rate, one), text(now.each, one), text(ago.each, one)]
  return tableText([
    ['처방', ...heads.flatMap((head) => [`${month} ${head}`, `${otherMonth} ${head}`]), '또 받은 % 차이'],
    ...[...rows, ...more].map((row) => [row.name, ...cells(row), text(row.gap, (n) => `${n < 0 ? '-' : ''}${one(n)}`)]),
  ])
}

export type AgainMeasure = 'rate' | 'starts' | 'each'
/** peaks = 가장 높은 달의 자리 */
export type GridRow = AgainItem & { values: readonly (number | null)[]; peaks: readonly number[] }
export type AgainGrid = { measure: AgainMeasure; win: AgainWindow; months: readonly AgainMonth[]; rows: readonly GridRow[]; more: readonly GridRow[] }

/** 13달에 시작한 분이 많은 차례 */
export function againGrid(book: AgainBook, items: readonly AgainItem[], measure: AgainMeasure, win: AgainWindow): AgainGrid {
  const months = againShown(book)
  const rows = items.flatMap((item) => {
    const lines = months.map((month) => rxIn(month, item.key, win))
    const starts = lines.reduce((sum, line) => sum + (line.starts ?? 0), 0)
    const values = lines.map((line) => line[measure])
    // 볼 수 있는 달인데 이 처방만 모르면(대문자 · 소문자가 섞임) 0명이 아니므로 줄을 남긴다
    const unknown = lines.some((line, i) => line.starts === null && rxLackOf(months[i]!, win) === null)
    return starts === 0 && !unknown ? [] : [{ starts, row: { ...item, values, peaks: extremes(values).high } }]
  })
  return { measure, win, months, ...cut(rows.sort((a, b) => b.starts - a.starts || (a.row.key < b.row.key ? -1 : 1)).map(({ row }) => row)) }
}

/** 화면 · 표 글에 보이는 숫자(소수 첫째 자리에서 버림) */
export const measureText = (value: number, measure: AgainMeasure) => (measure === 'starts' ? String(value) : one(value))

export const gridTsv = ({ measure, win, months, rows, more }: AgainGrid): string =>
  tableText([['처방', ...months.map((month) => monthLabel(month, rxLackOf(month, win)))], ...[...rows, ...more].map(({ name, values }) => [name, ...values.map((value) => text(value, (n) => measureText(n, measure)))])])

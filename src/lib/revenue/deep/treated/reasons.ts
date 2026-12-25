import { settle, shapley } from '@/lib/consulting/decompose'
import { cut, tableText } from '../daily/book'
import { figuresOf, isSeen, type Pair, type TreatedView } from './book'

// 건수가 왜 달라졌나(spec stats-deep-people REQ-21403): 건수 = 온 환자 × 받은 비율 × 한 분당 건수.
// 셋을 차례 없이 공평하게 나누고(매출이 달라진 까닭과 같은 셈), 1건 아래를 버린 나머지는 가장 큰 몫에 더해 합이 실제 차이와 1건까지 같다

export const REASON_NAMES = ['온 환자 수', '받은 비율', '한 분당 건수'] as const

export type ReasonRow = {
  key: string
  name: string
  from: number | null
  to: number | null
  diff: number | null
  /** REASON_NAMES 차례의 몫. 어느 한쪽에 받은 분이 없으면 null */
  parts: readonly number[] | null
}
/** apart = 빼는 처방 · 조건이 있어 건수를 나누지 않는 묶음 수 */
export type ReasonView = { rows: readonly ReasonRow[]; more: readonly ReasonRow[]; apart: number }

export function reasonRow({ month, other }: Pair, item: TreatedView['items'][number]): ReasonRow {
  const [now, ago] = [figuresOf(month, item), figuresOf(other, item)]
  const base = { key: item.key, name: item.name, from: ago.count, to: now.count }
  if (now.count === null || ago.count === null) return { ...base, diff: null, parts: null }
  const diff = now.count - ago.count
  if (now.each === null || ago.each === null) return { ...base, diff, parts: null }
  const factors = (all: number, people: number, each: number) => [all, people / all, each]
  const parts = shapley(factors(month.people!, now.people!, now.each), factors(other!.people!, ago.people!, ago.each), ([all, share, each]) => all! * share! * each!)
  // 딱 4건인 몫이 소수 셈으로 3.999…가 되면 1건이 옆 몫으로 넘어간다 → 소수 아홉째 자리로 맞춘 뒤 버린다
  return { ...base, diff, parts: settle(parts.map((n) => Math.round(n * 1e9) / 1e9), diff) }
}

/** 차이가 큰 차례. 견줄 수 없는 줄은 맨 아래 */
export function reasonView({ items }: TreatedView, pair: Pair): ReasonView {
  const rows = items
    .filter((item) => item.plain && isSeen(pair, figuresOf(pair.month, item).people, figuresOf(pair.other, item).people))
    .map((item) => reasonRow(pair, item))
  const size = ({ diff }: ReasonRow) => (diff === null ? -1 : Math.abs(diff))
  return { ...cut([...rows].sort((a, b) => size(b) - size(a))), apart: items.filter(({ plain }) => !plain).length }
}

/** 표 복사 글: 모든 치료. 모르는 칸은 빈칸 */
export function reasonsTsv({ rows, more }: ReasonView, { month, otherMonth }: Pair): string {
  const text = (value: number | null) => (value === null ? '' : String(value))
  return tableText([
    ['치료', `${otherMonth} 건수`, `${month.month} 건수`, '차이', ...REASON_NAMES],
    ...[...rows, ...more].map(({ name, from, to, diff, parts }) => [name, text(from), text(to), text(diff), ...REASON_NAMES.map((_, i) => text(parts === null ? null : parts[i]!))]),
  ])
}

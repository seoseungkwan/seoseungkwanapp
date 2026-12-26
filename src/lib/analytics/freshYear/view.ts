import { spanText, tableText } from '@/lib/revenue/deep/daily/book'
import { one } from '@/lib/revenue/deep/sum'
import type { YearBody } from '@/types/freshYear'
import { BANDS, HALF, STEP_NAMES, yearSpan } from './span'

// 신환 1년: 저장된 합계 → 화면 숫자(spec fresh-year REQ-21904 ~ REQ-21908). 셈만 하고 그리지 않는다. 한 분당 금액은 원 미만을 버린다

export const NO_GROUP = '묶음에 든 처방 없음'
export const WHO_NAMES = ['그 달 신환', '1년 안에 처음 오신 분', '그보다 먼저 오신 분'] as const

export type YearStep = { name: string; won: number; /** 1년 매출 가운데 %. 1년 매출이 0원 이하면 null */ share: number | null; days: number }
export type YearFacts = { n: number; from: string; to: string; steps: YearStep[]; once: { people: number; share: number } }
export type FirstRow = { key: string; name: string; n: number; won: number; days: number; once: number }
export type SharePart = { people: number | null; sum: number; share: number | null }
export type ShareRow = { key: string; name: string; sum: number; parts: SharePart[] }
export type TopRow = { name: string; people: number; sum: number; share: number }
export type MonthKind = 'sums' | 'days'
export type MonthRow = { month: string; name: string; n: number; cells: (number | null)[] }

const total = (list: readonly number[]) => list.reduce((sum, n) => sum + n, 0)
const percent = (part: number, whole: number) => (part * 100) / whole
/** 한 분당 금액: 0 쪽으로 버린다(+ 0은 −0을 0으로) */
export const perOne = (sum: number, n: number) => Math.trunc(sum / n) + 0

/** 1년이 다 지난 열두 달 신환. 한 명도 없으면 null */
export function yearFacts({ months }: YearBody): YearFacts | null {
  const full = months.slice(0, HALF)
  const n = total(full.map((month) => month.n))
  if (n === 0) return null
  const sums = STEP_NAMES.map((_, k) => total(full.map((month) => month.sums[k]!)))
  const year = sums.at(-1)!
  const once = total(full.map((month) => month.once!))
  return {
    n,
    from: full[0]!.month,
    to: full.at(-1)!.month,
    steps: STEP_NAMES.map((name, k) => ({ name, won: perOne(sums[k]!, n), share: year > 0 ? percent(sums[k]!, year) : null, days: total(full.map((month) => month.days[k]!)) / n })),
    once: { people: once, share: percent(once, n) },
  }
}

export function bandRows({ bands }: YearBody): { name: string; people: number; share: number }[] {
  const n = total(bands)
  return n === 0 ? [] : BANDS.map(({ name }, i) => ({ name, people: bands[i]!, share: percent(bands[i]!, n) }))
}

/** 신환이 많은 차례, 묶음에 든 처방 없음은 맨 끝(셀 때 정한 차례 그대로) */
export const firstRows = ({ first, names }: YearBody): FirstRow[] =>
  first.map(({ id, n, sum, days, once }) => ({ key: id ?? '', name: id === null ? NO_GROUP : names[id]!, n, won: perOne(sum, n), days: days / n, once: percent(once, n) }))

export const firstTsv = (rows: readonly FirstRow[]): string =>
  tableText([['처음 온 날 받은 치료', '신환', '한 분당 1년 매출', '한 분당 온 날', '하루만 오신 %'], ...rows.map(({ name, n, won, days, once }) => [name, String(n), String(won), one(days), one(once)])])

function shareRow(key: string, name: string, people: readonly (number | null)[], sums: readonly number[]): ShareRow {
  const sum = total(sums)
  return { key, name, sum, parts: sums.map((part, i) => ({ people: people[i]!, sum: part, share: sum > 0 ? percent(part, sum) : null })) }
}

/** 맨 위는 열두 달 합(한 분이 여러 달에 오므로 분 수는 더하지 않는다), 그 아래 새 달부터 */
export function shareRows({ shares }: YearBody): ShareRow[] {
  const sums = WHO_NAMES.map((_, i) => total(shares.map((share) => share.sums[i]!)))
  return [shareRow('all', '열두 달', [null, null, null], sums), ...shares.map((share) => shareRow(share.month, spanText([share.month]), share.people, share.sums)).reverse()]
}

const signed = (n: number) => `${n < 0 && one(n) !== '0.0' ? '-' : ''}${one(n)}`

export const sharesTsv = (rows: readonly ShareRow[]): string =>
  tableText([
    ['달', '매출', ...WHO_NAMES.flatMap((name) => [`${name}(명)`, '매출', '%'])],
    ...rows.map(({ name, sum, parts }) => [name, String(sum), ...parts.flatMap((part) => [part.people === null ? '' : String(part.people), String(part.sum), part.share === null ? '' : signed(part.share)])]),
  ])

export const topRows = ({ top }: YearBody): TopRow[] => top.tops.map((one) => ({ name: `위 ${one.percent}%`, people: one.people, sum: one.sum, share: percent(one.sum, top.sum) }))

/** 새 달부터. 아직 안 지난 칸과 신환이 없는 달은 null */
export const monthRows = ({ months }: YearBody, kind: MonthKind): MonthRow[] =>
  months.map(({ month, n, ...cells }) => ({ month, name: spanText([month]), n, cells: cells[kind].map((cell) => (cell === null || n === 0 ? null : kind === 'sums' ? perOne(cell, n) : cell / n)) })).reverse()

export function monthsTsv(body: YearBody): string {
  const [sums, days] = [monthRows(body, 'sums'), monthRows(body, 'days')]
  return tableText([
    ['처음 온 달', '신환', ...STEP_NAMES.map((name) => `${name} 매출`), ...STEP_NAMES.map((name) => `${name} 온 날`)],
    ...sums.map(({ name, n, cells }, i) => [name, String(n), ...cells.map((cell) => (cell === null ? '' : String(cell))), ...days[i]!.cells.map((cell) => (cell === null ? '' : one(cell)))]),
  ])
}

/** 다시 세면 더 새 달까지 볼 수 있으면 그 달 */
export function newerYear(to: string, lastDone: string): string | null {
  const next = yearSpan(lastDone).to
  return next > to ? next : null
}

import { addMonths, monthOf } from '@/lib/analytics/dates'
import type { DateRange } from '@/types/dates'
import { matchRange, monthPart } from '../days'
import { blindCodes, lackOf, linesIn, NO_SUM, regroup, type RxBook, type RxLines, type RxSum, type RxUnit } from './book'

// 늘고 준 처방(spec stats-deep-rx REQ-21103): 금액 차이를 건수가 달라진 몫과 한 건 값이 달라진 몫으로 나눈다. 두 몫의 합 = 실제 차이(1원까지)

const SHOWN = 6

export type MoverRanges = { before: DateRange; now: DateRange }
export type Change = { byCount: number; byPrice: number; won: number }
export type Move = Change & { key: string; from: RxSum; to: RxSum }
export type MoversView = {
  before: number
  now: number
  /** 금액이 많이 늘어난 차례 */
  moves: Move[]
  up: Move[]
  down: Move[]
  /** 보이지 않는 나머지 */
  rest: Change & { kinds: number }
  /** 모든 줄의 합 = 두 기간 처방 금액의 차이 */
  total: Change
  /** 금액을 몰라 뺀 처방 수(어느 한쪽이라도 모르면 두 쪽에서 모두 뺀다) */
  blind: number
}
/** 견줄 수 없음: absent = 견줄 달이 저장된 첫 달보다 앞이라 달 자체가 없음, lack = 처방을 모르는 날 수 */
export type NoMovers = { absent: boolean; lack: number }

export function moverRanges(month: string, back: 'year' | 'month', end: string): MoverRanges {
  return { before: matchRange(month, addMonths(month, back === 'year' ? -12 : -1), end), now: monthPart(month, end) }
}

/** 건수 몫 = 건수 차이 × 앞 기간 한 건 값(원 미만 버림), 값 몫 = 나머지. 한쪽에 한 건도 없으면 모두 건수 몫(AC-21103.2) */
export function splitChange(from: RxSum, to: RxSum): Change {
  const won = to.won - from.won
  const byCount = from.count === 0 || to.count === 0 ? won : Math.trunc(((to.count - from.count) * from.won) / from.count) + 0
  return { byCount, byPrice: won - byCount, won }
}

const NO_CHANGE: Change = { byCount: 0, byPrice: 0, won: 0 }
const addUp = (list: readonly Change[]): Change =>
  list.reduce<Change>((sum, one) => ({ byCount: sum.byCount + one.byCount, byPrice: sum.byPrice + one.byPrice, won: sum.won + one.won }), NO_CHANGE)

export function moversOf(book: RxBook, { before, now }: MoverRanges, unit: RxUnit): MoversView | NoMovers {
  const absent = monthOf(before.from) < book.months.at(-1)!
  const lack = (absent ? 0 : lackOf(book, before)) + lackOf(book, now)
  if (absent || lack > 0) return { absent, lack }
  // 금액을 모르는 처방은 묶기 전에 뺀다: 묶음으로 보아도 처방 하나씩 볼 때와 같은 금액끼리 견준다
  const raw = [linesIn(book, before), linesIn(book, now)] as const
  const blind = blindCodes(raw)
  const [was, is] = raw.map((lines): RxLines => regroup(new Map([...lines].filter(([code]) => !blind.has(code))), unit)) as [RxLines, RxLines]
  const view: MoversView = { before: 0, now: 0, moves: [], up: [], down: [], rest: { kinds: 0, ...NO_CHANGE }, total: NO_CHANGE, blind: blind.size }
  for (const key of new Set([...is.keys(), ...was.keys()])) {
    const from = was.get(key) ?? NO_SUM
    const to = is.get(key) ?? NO_SUM
    view.before += from.won
    view.now += to.won
    view.moves.push({ key, from, to, ...splitChange(from, to) })
  }
  view.moves.sort((a, b) => b.won - a.won || (a.key < b.key ? -1 : 1))
  view.up = view.moves.filter(({ won }) => won > 0).slice(0, SHOWN)
  view.down = view.moves.filter(({ won }) => won < 0).reverse().slice(0, SHOWN)
  const shown = addUp([...view.up, ...view.down])
  view.total = addUp(view.moves)
  view.rest = {
    kinds: view.moves.length - view.up.length - view.down.length,
    byCount: view.total.byCount - shown.byCount,
    byPrice: view.total.byPrice - shown.byPrice,
    won: view.total.won - shown.won,
  }
  return view
}

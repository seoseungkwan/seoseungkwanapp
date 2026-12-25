import { addMonths } from '@/lib/analytics/dates'
import type { DateRange } from '@/types/dates'
import { matchRange, monthPart } from '../days'
import { lackOf, linesIn, NO_SUM, regroup, type RxBook, type RxSum, type RxUnit } from './book'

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
  rest: { kinds: number; won: number }
  /** 금액을 몰라 뺀 줄 수 */
  blind: number
}

export function moverRanges(month: string, back: 'year' | 'month', end: string): MoverRanges {
  return { before: matchRange(month, addMonths(month, back === 'year' ? -12 : -1), end), now: monthPart(month, end) }
}

/** 건수 몫 = 건수 차이 × 앞 기간 한 건 값(원 미만 버림), 값 몫 = 나머지. 한쪽에 한 건도 없으면 모두 건수 몫(AC-21103.2) */
export function splitChange(from: RxSum, to: RxSum): Change {
  const won = to.won - from.won
  const byCount = from.count === 0 || to.count === 0 ? won : Math.trunc(((to.count - from.count) * from.won) / from.count) + 0
  return { byCount, byPrice: won - byCount, won }
}

export function moversOf(book: RxBook, { before, now }: MoverRanges, unit: RxUnit): MoversView | { lack: number } {
  const lack = lackOf(book, before) + lackOf(book, now)
  if (lack > 0) return { lack }
  const [was, is] = [regroup(linesIn(book, before), unit), regroup(linesIn(book, now), unit)]
  const view: MoversView = { before: 0, now: 0, moves: [], up: [], down: [], rest: { kinds: 0, won: 0 }, blind: 0 }
  for (const key of new Set([...is.keys(), ...was.keys()])) {
    const from = was.get(key) ?? NO_SUM
    const to = is.get(key) ?? NO_SUM
    if (from.blind || to.blind) {
      view.blind++
      continue
    }
    view.before += from.won
    view.now += to.won
    view.moves.push({ key, from, to, ...splitChange(from, to) })
  }
  view.moves.sort((a, b) => b.won - a.won || (a.key < b.key ? -1 : 1))
  view.up = view.moves.filter(({ won }) => won > 0).slice(0, SHOWN)
  view.down = view.moves.filter(({ won }) => won < 0).reverse().slice(0, SHOWN)
  const shown = [...view.up, ...view.down].reduce((sum, { won }) => sum + won, 0)
  view.rest = { kinds: view.moves.length - view.up.length - view.down.length, won: view.now - view.before - shown }
  return view
}

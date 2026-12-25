import { monthPart } from '../days'
import { byWon, isOneRx, linesIn, NO_SUM, sumMonths, type RxBook, type RxItem } from './book'

// 새로 시작한 처방 · 안 하게 된 처방(spec stats-deep-rx REQ-21105). 앞뒤 달을 빠짐없이 알 때만 말한다(null = 셀 수 없음)

const RECENT = 6
const NEEDED_BEFORE = 12
const QUIET = 4
const WATCHED = 12
const MIN_COUNT = 12

const has = (book: RxBook, month: string, key: string) => linesIn(book, monthPart(month, book.end)).has(key)

/** 최근 여섯 달(끝 날이 든 달부터)에 처음 나온 처방 */
export function startedOf(book: RxBook): RxItem[] | null {
  const recent = book.months.slice(0, RECENT)
  const early = book.months.slice(RECENT)
  const [now, before] = [sumMonths(book, recent), sumMonths(book, early)]
  if (early.length < NEEDED_BEFORE || now === null || before === null) return null
  return [...now]
    .filter(([key]) => isOneRx(key) && !before.has(key))
    .map(([key, { count, won, blind }]) => ({ key, month: recent.findLast((month) => has(book, month, key))!, count, won: blind ? null : won }))
    .sort(byWon)
}

/** 끝 날이 든 달과 그 앞 석 달에는 없고, 그 앞 12달에 12건 이상이던 처방 */
export function stoppedOf(book: RxBook): RxItem[] | null {
  const quiet = book.months.slice(0, QUIET)
  const watched = book.months.slice(QUIET, QUIET + WATCHED)
  const [now, before] = [sumMonths(book, quiet), sumMonths(book, watched)]
  if (watched.length < WATCHED || now === null || before === null) return null
  return [...before]
    .filter(([key, { count }]) => isOneRx(key) && count >= MIN_COUNT && (now.get(key) ?? NO_SUM).count === 0)
    .map(([key, { count, won, blind }]) => ({ key, month: watched.find((month) => has(book, month, key))!, count, won: blind ? null : won }))
    .sort(byWon)
}

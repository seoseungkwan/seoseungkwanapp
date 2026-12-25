import { isOneRx, isWhole, sumMonths, type RxBook, type RxSum } from './book'
import { splitChange } from './movers'

// 한 건 값이 달라진 처방(spec stats-deep-rx REQ-21107): 끝난 최근 석 달과 작년 같은 석 달의 금액 ÷ 건수

const QUARTER = 3
const YEAR = 12
const MIN_COUNT = 30
const MIN_PCT = 3

export type PriceLine = { key: string; from: RxSum; to: RxSum; /** 달라진 %(실수) */ pct: number; byPrice: number }

/** blind = 두 쪽 모두 30건 이상인데 금액을 몰라 견주지 못한 처방 수 */
export type PriceView = { lines: PriceLine[]; blind: number }

export function priceOf(book: RxBook): PriceView | null {
  const full = book.months.filter((month) => isWhole(month, book.end))
  const at = (skip: number) => {
    const months = full.slice(skip, skip + QUARTER)
    return months.length < QUARTER ? null : sumMonths(book, months)
  }
  const [now, before] = [at(0), at(YEAR)]
  if (now === null || before === null) return null
  const often = [...now].flatMap(([key, to]) => {
    const from = before.get(key)
    return !isOneRx(key) || from === undefined || from.count < MIN_COUNT || to.count < MIN_COUNT ? [] : [{ key, from, to }]
  })
  const lines = often
    .flatMap(({ key, from, to }): PriceLine[] => {
      if (from.blind || to.blind || from.won <= 0) return []
      // 나누지 않고 견준다: 정확히 3%인 처방이 소수 오차로 빠지지 않게
      const gap = to.won * from.count - from.won * to.count
      const base = from.won * to.count
      return Math.abs(gap) * 100 < MIN_PCT * base ? [] : [{ key, from, to, pct: (gap / base) * 100, byPrice: splitChange(from, to).byPrice }]
    })
    .sort((a, b) => Math.abs(b.byPrice) - Math.abs(a.byPrice) || (a.key < b.key ? -1 : 1))
  return { lines, blind: often.filter(({ from, to }) => from.blind || to.blind).length }
}

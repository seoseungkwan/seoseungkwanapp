import { isOneRx, isWhole, sumMonths, type RxBook, type RxLines } from './book'

// 몇 가지 처방에 몰렸나(spec stats-deep-rx REQ-21106): 끝난 12달과 그 앞 12달. 비중의 바탕은 처방 금액 전체(합친 줄 포함)다

const YEAR = 12
const TOPS = [1, 3, 5, 10] as const
const NAMED = 5

export type ShareFacts = {
  won: number
  /** 쓴 처방 가짓수 */
  kinds: number
  /** 금액 절반을 채우는 처방 수. 못 채우면 0 */
  half: number
  /** 금액이 큰 처방 n가지의 금액 합 */
  tops: { n: number; won: number }[]
}
export type ShareView = { now: ShareFacts; before: ShareFacts | null; five: { key: string; won: number; beforeWon: number | null }[]; blind: number }

const ranked = (lines: RxLines) => [...lines].filter(([key, { blind }]) => isOneRx(key) && !blind).sort((a, b) => b[1].won - a[1].won || (a[0] < b[0] ? -1 : 1))

function factsOf(lines: RxLines): ShareFacts {
  const list = ranked(lines).map(([, { won }]) => won)
  const won = [...lines.values()].reduce((sum, one) => sum + (one.blind ? 0 : one.won), 0)
  let run = 0
  const half = list.findIndex((one) => (run += one) * 2 >= won) + 1
  return { won, kinds: [...lines.keys()].filter(isOneRx).length, half, tops: TOPS.map((n) => ({ n, won: list.slice(0, n).reduce((sum, one) => sum + one, 0) })) }
}

export function shareOf(book: RxBook): ShareView | null {
  const full = book.months.filter((month) => isWhole(month, book.end))
  const yearAt = (skip: number) => {
    const months = full.slice(skip, skip + YEAR)
    return months.length < YEAR ? null : sumMonths(book, months)
  }
  const now = yearAt(0)
  if (now === null) return null
  const before = yearAt(YEAR)
  const facts = factsOf(now)
  if (facts.won <= 0) return null
  return {
    now: facts,
    before: before === null ? null : factsOf(before),
    five: ranked(now)
      .slice(0, NAMED)
      .map(([key, { won }]) => ({ key, won, beforeWon: before === null || before.get(key)?.blind ? null : (before.get(key)?.won ?? 0) })),
    blind: [...now.values()].filter(({ blind }) => blind).length,
  }
}

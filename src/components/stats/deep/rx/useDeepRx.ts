'use client'

import { monthOf } from '@/lib/analytics/dates'
import { makeBook, rxRanges, rxSpanOf, type RxBook, type RxSpan } from '@/lib/revenue/deep/rx/book'
import { createRevenueStore, type RevenueRangeStore } from '@/lib/storage/revenue'
import { readMonths } from '@/lib/storage/stats'
import { supabaseBrowser } from '@/lib/supabase/browser'
import type { DateRange } from '@/types/dates'
import type { RevenueCodeTotal, SavedRevenueDay } from '@/types/revenue'
import type { DeepDaysState } from '../useDeepDays'
import { useSideBook } from '../useSideBook'

// 깊이 보기 [처방]이 쓰는 달마다 처방 합 읽기(spec stats-deep-rx AC-21101.2 · AC-21101.3). 언제 읽을지는 useSideBook이 정한다.
// 날마다 처방 줄은 6만 줄이 넘어 읽지 않고, 서버가 더해 주는 합(sales_code_totals)을 달마다 부른다(한 번에 여섯씩).
// 처방 이름은 저장된 달 숫자에서 가져온다(새 달이 이김). 못 읽으면 코드로 보인다. 받은 것은 React 상태에만 둔다

const AT_ONCE = 6

type Got = { book: RxBook | null; names: ReadonlyMap<string, string> }
export type DeepRx = Got & { state: DeepDaysState; retry(): void }

const NOTHING: Got = { book: null, names: new Map() }

async function readTotals(store: RevenueRangeStore, ranges: readonly DateRange[]): Promise<Map<DateRange, RevenueCodeTotal[]>> {
  const totals = new Map<DateRange, RevenueCodeTotal[]>()
  const queue = [...ranges]
  const work = async () => {
    for (let range = queue.shift(); range !== undefined; range = queue.shift()) totals.set(range, await store.codeTotals(range))
  }
  try {
    await Promise.all(Array.from({ length: AT_ONCE }, work))
  } catch (error) {
    // 하나라도 실패하면 남은 달은 읽지 않는다
    queue.length = 0
    throw error
  }
  return totals
}

/** 처방 이름([하루 치료량]도 함께 쓴다) */
export async function readRxNames({ first, end }: RxSpan): Promise<ReadonlyMap<string, string>> {
  try {
    const { rows } = await readMonths({ from: first, to: monthOf(end) })
    const names = new Map<string, string>()
    for (const { rx } of [...rows].sort((a, b) => (a.month < b.month ? -1 : 1))) for (const { code, name } of rx) if (name.trim() !== '') names.set(code.toUpperCase(), name.trim())
    return names
  } catch {
    return NOTHING.names
  }
}

async function readBook(sales: readonly SavedRevenueDay[], lastDay: string): Promise<Got> {
  const span = rxSpanOf(sales, lastDay)
  if (span === null) return NOTHING
  const [totals, names] = await Promise.all([readTotals(createRevenueStore(supabaseBrowser()), rxRanges(span)), readRxNames(span)])
  return { book: makeBook(sales, span, totals), names }
}

export function useDeepRx({ on, sales, lastDay }: { on: boolean; sales: readonly SavedRevenueDay[]; lastDay: string }): DeepRx {
  const { state, got, retry } = useSideBook({ on, sales, lastDay, nothing: NOTHING, read: readBook })
  return { state, ...got, retry }
}

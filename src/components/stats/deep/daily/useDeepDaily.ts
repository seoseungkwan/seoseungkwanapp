'use client'

import { dailyRange, makeDaily, orderRange, type DailyBook } from '@/lib/revenue/deep/daily/book'
import { rxSpanOf } from '@/lib/revenue/deep/rx/book'
import { createRevenueStore } from '@/lib/storage/revenue'
import { supabaseBrowser } from '@/lib/supabase/browser'
import type { SavedRevenueDay } from '@/types/revenue'
import { readRxNames } from '../rx/useDeepRx'
import type { DeepDaysState } from '../useDeepDays'
import { useSideBook } from '../useSideBook'

// 깊이 보기 [하루 치료량]이 쓰는 날마다 처방 건수 읽기(spec stats-deep-daily AC-21301.2 · AC-21301.3). 언제 읽을지는 useSideBook이 정한다.
// 날마다 처방 줄은 6만 줄이 넘어 서버가 하루 한 줄로 묶어 준다(sales_day_counts). 금액은 치료 차례를 정하는 데만 쓴다. 받은 것은 React 상태에만 둔다

type Got = { book: DailyBook | null; names: ReadonlyMap<string, string> }
export type DeepDaily = Got & { state: DeepDaysState; retry(): void }

const NOTHING: Got = { book: null, names: new Map() }

async function readBook(sales: readonly SavedRevenueDay[], lastDay: string): Promise<Got> {
  const span = rxSpanOf(sales, lastDay)
  if (span === null) return NOTHING
  const store = createRevenueStore(supabaseBrowser())
  const [lines, totals, names] = await Promise.all([store.dayCounts(dailyRange(span)), store.codeTotals(orderRange(span)), readRxNames(span)])
  return { book: makeDaily(sales, span, lines, totals), names }
}

export function useDeepDaily({ on, sales, lastDay }: { on: boolean; sales: readonly SavedRevenueDay[]; lastDay: string }): DeepDaily {
  const { state, got, retry } = useSideBook({ on, sales, lastDay, nothing: NOTHING, read: readBook })
  return { state, ...got, retry }
}

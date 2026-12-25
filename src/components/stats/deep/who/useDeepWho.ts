'use client'

import { toDeepDays } from '@/lib/revenue/deep/days'
import { earlyDays, makeWho, whoRange, type WhoBook } from '@/lib/revenue/deep/who/book'
import { createRevenueStore } from '@/lib/storage/revenue'
import { readMonthSections } from '@/lib/storage/stats'
import { supabaseBrowser } from '@/lib/supabase/browser'
import type { SavedRevenueDay } from '@/types/revenue'
import type { DeepDaysState } from '../useDeepDays'
import { useSideBook } from '../useSideBook'

// 깊이 보기 [환자]가 쓰는 달마다 저장된 합계 읽기(spec stats-deep-who AC-21201.2 · AC-21201.3). 이름 · 차트번호는 없다.
// 어느 달을 쓸지는 비트에서 읽어 저장한 하루 숫자와 견줘 정한다(lib/revenue/deep/who/book.ts). 작년과 견줄 달이 하나 모자라면 그 한 달의 날 줄만 더 읽는다

export type DeepWho = { state: DeepDaysState; book: WhoBook | null; retry(): void }

const NOTHING: { book: WhoBook | null } = { book: null }

async function readBook(sales: readonly SavedRevenueDay[], lastDay: string): Promise<{ book: WhoBook | null }> {
  const early = earlyDays(lastDay)
  const [before, saved] = await Promise.all([early === null ? [] : createRevenueStore(supabaseBrowser()).loadDays(early), readMonthSections(whoRange(lastDay))])
  const days = toDeepDays([...before, ...sales], []).filter(({ day }) => day <= lastDay)
  return { book: makeWho(days, lastDay, saved) }
}

export function useDeepWho({ on, sales, lastDay }: { on: boolean; sales: readonly SavedRevenueDay[]; lastDay: string }): DeepWho {
  const { state, got, retry } = useSideBook({ on, sales, lastDay, nothing: NOTHING, read: readBook })
  return { state, book: got.book, retry }
}

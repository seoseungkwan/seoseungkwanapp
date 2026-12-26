'use client'

import { againEarly, againRange, makeAgain, type AgainBook } from '@/lib/revenue/deep/again/book'
import { toDeepDays } from '@/lib/revenue/deep/days'
import { createRevenueStore } from '@/lib/storage/revenue'
import { readDays, readOtherDays } from '@/lib/storage/stats'
import { supabaseBrowser } from '@/lib/supabase/browser'
import type { SavedRevenueDay } from '@/types/revenue'
import type { DeepDaysState } from '../useDeepDays'
import { useSideBook } from '../useSideBook'

// 깊이 보기 [재방문]이 쓰는 날마다 저장된 합계(신환 재방문 · 같은 처방 재방문) 읽기(spec stats-deep-again AC-21501.2 · AC-21501.3).
// 접수 · 신환을 맞춰 볼 하루 숫자는 깊이 보기가 이미 읽은 것에 모자란 앞 달만 더 읽는다. 이름 · 차트번호는 없고, 받은 것은 React 상태에만 둔다

export type DeepAgain = { state: DeepDaysState; book: AgainBook | null; retry(): void }

const NOTHING: { book: AgainBook | null } = { book: null }

async function readBook(sales: readonly SavedRevenueDay[], lastDay: string): Promise<{ book: AgainBook | null }> {
  const first = sales.reduce((min, { date }) => (date < min ? date : min), lastDay)
  const [early, range] = [againEarly(first, lastDay), againRange(lastDay)]
  const [before, { rows }, others] = await Promise.all([early === null ? [] : createRevenueStore(supabaseBrowser()).loadDays(early), readDays(range), readOtherDays(range)])
  return { book: makeAgain(toDeepDays([...before, ...sales], []), lastDay, rows, others) }
}

export function useDeepAgain({ on, sales, lastDay }: { on: boolean; sales: readonly SavedRevenueDay[]; lastDay: string }): DeepAgain {
  const { state, got, retry } = useSideBook({ on, sales, lastDay, nothing: NOTHING, read: readBook })
  return { state, book: got.book, retry }
}

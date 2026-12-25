'use client'

import { dailyRange, makeDaily } from '@/lib/revenue/deep/daily/book'
import { toDeepDays } from '@/lib/revenue/deep/days'
import { makeTreated, treatedSpan, type TreatedBook } from '@/lib/revenue/deep/treated/book'
import { earlyDays, makeWho, whoRange } from '@/lib/revenue/deep/who/book'
import { createRevenueStore } from '@/lib/storage/revenue'
import { readMonths, readMonthSections } from '@/lib/storage/stats'
import { supabaseBrowser } from '@/lib/supabase/browser'
import type { SavedRevenueDay } from '@/types/revenue'
import type { DeepDaysState } from '../useDeepDays'
import { useSideBook } from '../useSideBook'

// 깊이 보기 [치료받은 분]이 쓰는 달마다 저장된 합계(처방 · 묶음마다 사람 수)와 날마다 처방 건수 읽기(spec stats-deep-people AC-21401.2 · AC-21401.3).
// 어느 달을 쓸지는 [환자] 보기와 같다(makeWho). 이름 · 차트번호는 없고, 받은 것은 React 상태에만 둔다

export type DeepTreated = { state: DeepDaysState; book: TreatedBook | null; retry(): void }

const NOTHING: { book: TreatedBook | null } = { book: null }

async function readBook(sales: readonly SavedRevenueDay[], lastDay: string): Promise<{ book: TreatedBook | null }> {
  const store = createRevenueStore(supabaseBrowser())
  const [early, months, span] = [earlyDays(lastDay), whoRange(lastDay), treatedSpan(lastDay)]
  const [before, saved, { rows }, lines] = await Promise.all([early === null ? [] : store.loadDays(early), readMonthSections(months), readMonths(months), store.dayCounts(dailyRange(span))])
  const all = [...before, ...sales]
  const who = makeWho(
    toDeepDays(all, []).filter(({ day }) => day <= lastDay),
    lastDay,
    saved,
  )
  return { book: makeTreated(who, rows, makeDaily(all, span, lines, []), lines) }
}

export function useDeepTreated({ on, sales, lastDay }: { on: boolean; sales: readonly SavedRevenueDay[]; lastDay: string }): DeepTreated {
  const { state, got, retry } = useSideBook({ on, sales, lastDay, nothing: NOTHING, read: readBook })
  return { state, book: got.book, retry }
}

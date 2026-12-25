'use client'

import { deepEnd, toDeepDays } from '@/lib/revenue/deep/days'
import { makeWho, whoRange, type WhoBook } from '@/lib/revenue/deep/who/book'
import { readMonthSections } from '@/lib/storage/stats'
import type { SavedRevenueDay } from '@/types/revenue'
import type { DeepDaysState } from '../useDeepDays'
import { useSideBook } from '../useSideBook'

// 깊이 보기 [환자]가 쓰는 달마다 저장된 합계 읽기(spec stats-deep-who AC-21201.2 · AC-21201.3). 이름 · 차트번호는 없다.
// 어느 달을 쓸지는 비트에서 읽어 저장한 하루 숫자와 견줘 정한다(lib/revenue/deep/who/book.ts)

export type DeepWho = { state: DeepDaysState; book: WhoBook | null; retry(): void }

const NOTHING: { book: WhoBook | null } = { book: null }

async function readBook(sales: readonly SavedRevenueDay[], lastDay: string): Promise<{ book: WhoBook | null }> {
  const days = toDeepDays(sales, []).filter(({ day }) => day <= lastDay)
  const end = deepEnd(days, lastDay)
  return end === null ? NOTHING : { book: makeWho(days, end, await readMonthSections(whoRange(lastDay))) }
}

export function useDeepWho({ on, sales, lastDay }: { on: boolean; sales: readonly SavedRevenueDay[]; lastDay: string }): DeepWho {
  const { state, got, retry } = useSideBook({ on, sales, lastDay, nothing: NOTHING, read: readBook })
  return { state, book: got.book, retry }
}

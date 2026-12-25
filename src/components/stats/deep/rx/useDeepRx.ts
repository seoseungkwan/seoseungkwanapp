'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { monthOf } from '@/lib/analytics/dates'
import { makeBook, rxRanges, rxSpanOf, type RxBook, type RxSpan } from '@/lib/revenue/deep/rx/book'
import { createRevenueStore, type RevenueRangeStore } from '@/lib/storage/revenue'
import { readMonths } from '@/lib/storage/stats'
import { supabaseBrowser } from '@/lib/supabase/browser'
import type { DateRange } from '@/types/dates'
import type { RevenueCodeTotal, SavedRevenueDay } from '@/types/revenue'
import type { DeepDaysState } from '../useDeepDays'

// 깊이 보기 [처방]이 쓰는 달마다 처방 합 읽기(spec stats-deep-rx AC-21101.2 · AC-21101.3). [처방]을 처음 누를 때(on)만 읽는다.
// 날마다 처방 줄은 6만 줄이 넘어 읽지 않고, 서버가 더해 주는 합(sales_code_totals)을 달마다 부른다(한 번에 여섯씩).
// 열쇠는 깊이 보기가 읽은 날 줄 그 자체다: 새로 저장된 것이 있어 날 줄을 다시 읽으면 여기도 앞 숫자를 보인 채 다시 읽어 둘이 늘 같은 때 것이다. 늦게 온 앞 답은 버린다.
// 처방 이름은 저장된 달 숫자에서 가져온다(새 달이 이김). 못 읽으면 코드로 보인다. 받은 것은 React 상태에만 둔다

const AT_ONCE = 6

type Got = { book: RxBook | null; names: ReadonlyMap<string, string> }
export type DeepRx = Got & { state: DeepDaysState; retry(): void }
type Held = Got & { sales: readonly SavedRevenueDay[]; state: DeepDaysState }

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

async function readNames({ first, end }: RxSpan): Promise<ReadonlyMap<string, string>> {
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
  const [totals, names] = await Promise.all([readTotals(createRevenueStore(supabaseBrowser()), rxRanges(span)), readNames(span)])
  return { book: makeBook(sales, span, totals), names }
}

export function useDeepRx({ on, sales, lastDay }: { on: boolean; sales: readonly SavedRevenueDay[]; lastDay: string }): DeepRx {
  const [held, setHeld] = useState<Held | null>(null)
  const latest = useRef<Held | null>(null)
  const some = sales.length > 0

  const read = useCallback(() => {
    const before = latest.current
    const mine: Held = before?.state === 'ready' ? { ...before, sales } : { ...NOTHING, sales, state: 'reading' }
    const finish = (next: Held) => {
      if (latest.current !== mine) return
      latest.current = next
      setHeld(next)
    }
    latest.current = mine
    setHeld(mine)
    readBook(sales, lastDay).then(
      (got) => finish({ ...got, sales, state: 'ready' }),
      () => finish({ ...NOTHING, sales, state: 'failed' }),
    )
  }, [sales, lastDay])

  useEffect(() => {
    if (on && some && latest.current?.sales !== sales) read()
  }, [on, some, sales, read])

  const retry = useCallback(() => {
    if (latest.current?.state === 'failed') read()
  }, [read])

  if (!some) return { ...NOTHING, state: 'ready', retry }
  const { state, book, names } = held ?? { ...NOTHING, state: 'reading' as const }
  return { state, book, names, retry }
}

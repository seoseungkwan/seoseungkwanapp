'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { deepSpan } from '@/lib/revenue/deep/days'
import { createRevenueStore } from '@/lib/storage/revenue'
import { supabaseBrowser } from '@/lib/supabase/browser'
import type { SavedRevenueDay } from '@/types/revenue'

// 깊이 보기 25달치 날 줄 읽기(spec stats-deep AC-20901.2 · AC-20901.4). 탭을 처음 열 때(on)만 읽는다.
// 열쇠 = 끝난 날|revision: 새로 저장된 것이 있으면 앞 숫자를 보인 채 다시 읽고, 늦게 온 앞 답은 버린다(useWideDays와 같은 방식).
// 받은 줄은 React 상태에만 둔다. 실패 글은 화면이 정해 둔 오류 카드(E-STATS-READ-FAILED)로만 보인다

export type DeepDaysState = 'reading' | 'ready' | 'failed'
export type DeepDays = { state: DeepDaysState; sales: readonly SavedRevenueDay[]; retry(): void }

type Held = { key: string; state: DeepDaysState; sales: readonly SavedRevenueDay[] }

const NO_SALES: readonly SavedRevenueDay[] = []

export function useDeepDays({ on, lastDay, revision }: { on: boolean; lastDay: string; revision: number }): DeepDays {
  const key = `${lastDay}|${revision}`
  const [held, setHeld] = useState<Held | null>(null)
  const latest = useRef<Held | null>(null)

  const read = useCallback(() => {
    const before = latest.current
    const mine: Held = before?.state === 'ready' ? { key, state: 'ready', sales: before.sales } : { key, state: 'reading', sales: NO_SALES }
    const finish = (next: Held) => {
      if (latest.current !== mine) return
      latest.current = next
      setHeld(next)
    }
    latest.current = mine
    setHeld(mine)
    createRevenueStore(supabaseBrowser())
      .loadDays(deepSpan(lastDay))
      .then(
        (sales) => finish({ key, state: 'ready', sales }),
        () => finish({ key, state: 'failed', sales: NO_SALES }),
      )
  }, [key, lastDay])

  // 열어 둔 채로 열쇠가 바뀌거나, 다시 열었는데 그사이 새로 저장됐을 때만 읽는다
  useEffect(() => {
    if (on && latest.current?.key !== key) read()
  }, [on, key, read])

  const retry = useCallback(() => {
    if (latest.current?.key === key && latest.current.state === 'failed') read()
  }, [key, read])

  const current = held?.key === key || held?.state === 'ready' ? held : null
  return { state: current?.state ?? 'reading', sales: current?.sales ?? NO_SALES, retry }
}

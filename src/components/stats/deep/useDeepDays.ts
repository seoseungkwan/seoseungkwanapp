'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { deepSpan } from '@/lib/revenue/deep/days'
import { createRevenueStore } from '@/lib/storage/revenue'
import { readDays } from '@/lib/storage/stats'
import { supabaseBrowser } from '@/lib/supabase/browser'
import type { DayPayload } from '@/types/payload'
import type { SavedRevenueDay } from '@/types/revenue'

// 깊이 보기 25달치 날 줄 읽기(spec stats-deep AC-20901.2 · AC-20901.4). 탭을 처음 열 때(on)만 읽는다.
// 열쇠 = 끝난 날|revision: 새로 저장된 것이 있으면 앞 숫자를 보인 채 다시 읽고, 늦게 온 앞 답은 버린다(useWideDays와 같은 방식).
// 의사랑(uis)은 매출 줄에 신환이 없어 통계 날 숫자(접수 · 신환)도 25달을 함께 읽는다(AC-20902.2). 비트는 읽지 않는다(화면이 이미 읽은 12달로 메움).
// 받은 줄은 React 상태에만 둔다. 실패 글은 화면이 정해 둔 오류 카드(E-STATS-READ-FAILED)로만 보인다

export type DeepDaysState = 'reading' | 'ready' | 'failed'
type Rows = { sales: readonly SavedRevenueDay[]; stats: readonly DayPayload[] }
export type DeepDays = Rows & { state: DeepDaysState; retry(): void }

type Held = Rows & { key: string; state: DeepDaysState }

const NO_ROWS: Rows = { sales: [], stats: [] }

export function useDeepDays({ on, lastDay, revision, uis }: { on: boolean; lastDay: string; revision: number; uis: boolean }): DeepDays {
  const key = `${lastDay}|${revision}|${uis}`
  const [held, setHeld] = useState<Held | null>(null)
  const latest = useRef<Held | null>(null)

  const read = useCallback(() => {
    const before = latest.current
    const mine: Held = before?.state === 'ready' ? { ...before, key } : { ...NO_ROWS, key, state: 'reading' }
    const finish = (next: Held) => {
      if (latest.current !== mine) return
      latest.current = next
      setHeld(next)
    }
    latest.current = mine
    setHeld(mine)
    const span = deepSpan(lastDay)
    Promise.all([createRevenueStore(supabaseBrowser()).loadDays(span), uis ? readDays(span).then(({ rows }) => rows) : NO_ROWS.stats]).then(
      ([sales, stats]) => finish({ key, state: 'ready', sales, stats }),
      () => finish({ ...NO_ROWS, key, state: 'failed' }),
    )
  }, [key, lastDay, uis])

  // 열어 둔 채로 열쇠가 바뀌거나, 다시 열었는데 그사이 새로 저장됐을 때만 읽는다
  useEffect(() => {
    if (on && latest.current?.key !== key) read()
  }, [on, key, read])

  const retry = useCallback(() => {
    if (latest.current?.key === key && latest.current.state === 'failed') read()
  }, [key, read])

  const current = held?.key === key || held?.state === 'ready' ? held : null
  const { sales, stats } = current ?? NO_ROWS
  return { state: current?.state ?? 'reading', sales, stats, retry }
}

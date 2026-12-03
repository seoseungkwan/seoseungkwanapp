'use client'

import { useEffect, useState } from 'react'
import { readInjWeeks } from '@/lib/storage/injWeeks'
import type { InjWeekSavedView } from '@/types/injWeek'
import { errorCodeOf } from './useStatsWorker'

// 주사치료 현황 저장본 읽기 (inj-save REQ-8205 AC-8205.1, design.md §3 '읽기').
// enabled가 거짓 → 참이 될 때마다(켜진 채 처음 그릴 때 포함) readInjWeeks()를 한 번 부른다. 내 병원 줄이고, 관리자가 보는 중이면 RLS가 보는 의원 줄만 준다.
// 꺼져 있거나 읽는 중이면 null이다. 꺼진 뒤·다시 켜진 뒤에 온 앞 답은 버린다. 받은 저장본(원장님 이름·숫자만)은 React 상태에만 둔다

type SavedState = InjWeekSavedView['state']
type Held = { round: number; state: SavedState }

/** null = 꺼짐 또는 읽는 중 */
export function useSavedInjWeek(enabled: boolean): SavedState | null {
  // 켜진 차례: 그리는 중에 켜짐이 바뀐 것을 보고 켜질 때마다 차례를 올린다(그 차례의 답만 쓴다)
  const [turn, setTurn] = useState(() => ({ enabled, round: enabled ? 1 : 0 }))
  if (turn.enabled !== enabled) setTurn({ enabled, round: enabled ? turn.round + 1 : turn.round })
  const { round } = turn
  const [held, setHeld] = useState<Held | null>(null)

  useEffect(() => {
    if (!enabled) return
    let current = true
    readInjWeeks().then(
      (rows) => {
        if (current) setHeld({ round, state: { kind: 'ready', rows } })
      },
      (error: unknown) => {
        if (current) setHeld({ round, state: { kind: 'failed', code: errorCodeOf(error) } })
      },
    )
    return () => {
      current = false
    }
  }, [enabled, round])

  return enabled && held !== null && held.round === round ? held.state : null
}

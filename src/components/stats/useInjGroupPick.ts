'use client'

import { useEffect, useMemo, useState } from 'react'
import { readInjGroupChoice } from '@/lib/storage/injGroup'

// 저장본 카드의 처음 묶음 읽기 (treat-week REQ-1908 AC-1908.1, design.md §7 '공유 약속').
// 켜질 때마다·scope(보는 의원 id, 아니면 빈 글)가 바뀔 때마다 readInjGroupChoice()를 한 번 부르고, 읽는 동안 'reading'이다.
// 읽기 실패는 고른 묶음 없음(null)으로 넘긴다. 꺼진 뒤·다시 켜진 뒤·scope가 바뀐 뒤에 온 앞 답은 버린다.
// 고르기(저장) 함수는 없다 — 카드 고르기는 보기만 바꾸고 서버에 쓰지 않는다(treat-week REQ-1907).
// 돌려주는 { chosen }은 값이 같으면 같은 객체다(카드 입력 memo가 그릴 때마다 바뀌지 않게)

type Held = { round: number; chosen: string | null }

/** 'off' = 꺼짐, 'reading' = 고른 묶음을 읽는 중, { chosen } = 읽음(실패면 null). scope가 바뀌면 다시 읽는다 */
export function useInjGroupPick(enabled: boolean, scope: string): { chosen: string | null } | 'reading' | 'off' {
  // 읽는 차례: 그리는 중에 켜짐·scope가 바뀐 것을 보고 켜져 있으면 차례를 올린다(그 차례의 답만 쓴다)
  const [turn, setTurn] = useState(() => ({ enabled, scope, round: enabled ? 1 : 0 }))
  if (turn.enabled !== enabled || turn.scope !== scope) setTurn({ enabled, scope, round: enabled ? turn.round + 1 : turn.round })
  const { round } = turn
  const [held, setHeld] = useState<Held | null>(null)

  useEffect(() => {
    if (!enabled) return
    let current = true
    readInjGroupChoice().then(
      (chosen) => {
        if (current) setHeld({ round, chosen })
      },
      () => {
        if (current) setHeld({ round, chosen: null })
      },
    )
    return () => {
      current = false
    }
  }, [enabled, round])

  const ready = enabled && held !== null && held.round === round
  const chosen = ready ? held.chosen : null
  const answer = useMemo(() => ({ chosen }), [chosen])
  if (!enabled) return 'off'
  return ready ? answer : 'reading'
}

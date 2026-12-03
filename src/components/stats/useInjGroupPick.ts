'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { readInjGroupChoice, saveInjGroupChoice } from '@/lib/storage/injGroup'
import type { InjWeekPick } from '@/types/injWeek'
import type { StatsRxGroup } from '@/types/rxGroups'

// 관리자 보는 의원 저장본 카드의 저장 묶음 고르기 (inj-group REQ-8304 AC-8304.5, design.md §4).
// 켜졌고 보는 의원 id가 있을 때마다(켜진 채 처음 그릴 때·보는 의원이 바뀔 때 포함) readInjGroupChoice()를 한 번 부르고, 읽는 동안 'reading'이다.
// 읽기 실패는 고른 묶음 없음(null)으로 넘긴다. 꺼진 뒤·다시 켜진 뒤에 온 앞 답은 버린다.
// choose(id) = saveInjGroupChoice(보는 의원 id, id): 성공이면 chosen = id로 바꾸고 참, 실패면 거짓(던지지 않음).
// 돌려주는 { groups, chosen, choose }는 값이 같으면 같은 객체다(카드 입력 memo가 그릴 때마다 바뀌지 않게)

type Held = { round: number; chosen: string | null }

/** null = 꺼짐(또는 보는 의원 id 없음), 'reading' = 고른 묶음을 읽는 중 */
export function useInjGroupPick(enabled: boolean, hospitalId: string | null, groups: readonly StatsRxGroup[]): InjWeekPick | 'reading' | null {
  const on = enabled && hospitalId !== null
  // 켜진 차례: 그리는 중에 켜짐·보는 의원이 바뀐 것을 보고 켜질 때마다 차례를 올린다(그 차례의 답만 쓴다)
  const [turn, setTurn] = useState(() => ({ on, hospitalId, round: on ? 1 : 0 }))
  if (turn.on !== on || turn.hospitalId !== hospitalId) setTurn({ on, hospitalId, round: on ? turn.round + 1 : turn.round })
  const { round } = turn
  const [held, setHeld] = useState<Held | null>(null)

  useEffect(() => {
    if (!on) return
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
  }, [on, round])

  const choose = useCallback(
    async (id: string): Promise<boolean> => {
      if (hospitalId === null) return false
      try {
        await saveInjGroupChoice(hospitalId, id)
      } catch {
        return false
      }
      setHeld((before) => (before !== null && before.round === round ? { round, chosen: id } : before))
      return true
    },
    [hospitalId, round],
  )

  const ready = on && held !== null && held.round === round
  const chosen = ready ? held.chosen : null
  const pick = useMemo((): InjWeekPick => ({ groups, chosen, choose }), [groups, chosen, choose])
  if (!on) return null
  return ready ? pick : 'reading'
}

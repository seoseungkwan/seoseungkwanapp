'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import type { SavedRevenueDay } from '@/types/revenue'
import type { DeepDaysState } from './useDeepDays'

// 깊이 보기 [처방] · [환자]가 함께 쓰는 읽기(spec stats-deep-rx AC-21101.2 · stats-deep-who AC-21201.2). 단추를 처음 누를 때(on)만 읽는다.
// 열쇠는 깊이 보기가 읽은 날 줄 그 자체다: 새로 저장된 것이 있어 날 줄을 다시 읽으면 여기도 앞 숫자를 보인 채 곧바로 다시 읽어 둘을 맞춘다.
// 늦게 온 앞 답은 버린다. 받은 것은 React 상태에만 둔다

type Sales = readonly SavedRevenueDay[]
type Held<T> = { got: T; sales: Sales; state: DeepDaysState }
export type SideBook<T> = { state: DeepDaysState; got: T; retry(): void }

/** nothing · read는 늘 같은 것(파일 상수)이어야 한다. nothing = 아직 · 못 읽었을 때 · 저장된 날이 없을 때의 값 */
export function useSideBook<T>({ on, sales, lastDay, nothing, read }: { on: boolean; sales: Sales; lastDay: string; nothing: T; read: (sales: Sales, lastDay: string) => Promise<T> }): SideBook<T> {
  const [held, setHeld] = useState<Held<T> | null>(null)
  const latest = useRef<Held<T> | null>(null)
  const some = sales.length > 0

  const start = useCallback(() => {
    const before = latest.current
    const mine: Held<T> = before?.state === 'ready' ? { ...before, sales } : { got: nothing, sales, state: 'reading' }
    const finish = (next: Held<T>) => {
      if (latest.current !== mine) return
      latest.current = next
      setHeld(next)
    }
    latest.current = mine
    setHeld(mine)
    read(sales, lastDay).then(
      (got) => finish({ got, sales, state: 'ready' }),
      () => finish({ got: nothing, sales, state: 'failed' }),
    )
  }, [sales, lastDay, nothing, read])

  useEffect(() => {
    if (on && some && latest.current?.sales !== sales) start()
  }, [on, some, sales, start])

  const retry = useCallback(() => {
    if (latest.current?.state === 'failed') start()
  }, [start])

  if (!some) return { state: 'ready', got: nothing, retry }
  return { state: held?.state ?? 'reading', got: held?.got ?? nothing, retry }
}

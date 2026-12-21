'use client'

import { useEffect, useRef, useState } from 'react'
import { readDays } from '@/lib/storage/stats'
import type { DateRange } from '@/types/dates'
import type { DayPayload } from '@/types/payload'
import type { WideDays } from './useWideDays'

// 작년 같은 날들 저장된 숫자 읽기(rx-pick-yoy REQ-17603 · design.md §4). 넓은 하루 읽기(오늘 앞 12달)에 들지 않는 작년 그달을
// 처방 골라 보기 표가 견줄 때만 stats_days에서 그 날들만 한 번 읽는다(useWideDays와 같은 길).
// 열쇠 = 첫날|끝날|revision: 저장에 성공하면 revision이 늘어 다시 읽고, 그동안 같은 날들의 앞 숫자를 그대로 준다(칸이 '–'로 깜빡이지 않게).
// 마지막 읽기가 아닌 답은 늦게 온 앞 답이라 버린다. 읽는 중 · 실패면 빈 줄이다(표 칸은 '–'). 받은 줄은 React 상태에만 둔다

const NO_DAYS: readonly DayPayload[] = []
type Held = { span: string; days: readonly DayPayload[] }

export function useYearAgoDays(range: DateRange | null, revision = 0): readonly DayPayload[] {
  const from = range?.from ?? null
  const to = range?.to ?? null
  const span = from === null || to === null ? null : `${from}|${to}`
  const key = span === null ? null : `${span}|${revision}`
  const [held, setHeld] = useState<Held | null>(null)
  const asked = useRef<string | null>(null)

  useEffect(() => {
    if (key === null || span === null || from === null || to === null || asked.current === key) return
    asked.current = key
    const finish = (days: readonly DayPayload[]) => {
      if (asked.current === key) setHeld({ span, days })
    }
    readDays({ from, to }).then(
      (answer) => finish(answer.rows),
      () => finish(NO_DAYS),
    )
  }, [key, span, from, to])

  return held !== null && held.span === span ? held.days : NO_DAYS
}

/** 넓은 하루 읽기 앞에 작년 같은 날들을 더한다. 같은 날은 뒤(넓은 읽기 · 이 창에서 불러온 날)가 이긴다(sources mergeDays). 줄이 없으면 그대로 */
export function withYearAgo(wide: WideDays, rows: readonly DayPayload[]): WideDays {
  return rows.length === 0 ? wide : { ...wide, days: [...rows, ...wide.days] }
}

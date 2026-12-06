'use client'

import type { SupabaseClient } from '@supabase/supabase-js'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { listSchedule } from '@/lib/storage/schedule'
import { supabaseBrowser } from '@/lib/supabase/browser'
import type { ScheduleEvent } from '@/types/schedule'

// 일정 읽기 잇기 (spec schedule REQ-10106 AC-10106.3·AC-10106.4, design.md 1절 '다시 읽기'·6절 useSchedule — 예약 useCalendarData와 같은 차례 번호 길).
// 보이는 기간(from~to)으로 listSchedule을 부른다: 열 때 · 기간이 바뀔 때 · 화면이 부를 때(저장 뒤·[다시 불러오기]) · 창이 다시 보일 때(visibilitychange → visible).
// 5초 묻기·Realtime은 없다(기본값 11 — 한 사람 일정). 읽기마다 번호를 세어 늦게 온 앞 답·떠난 뒤 답은 버린다.
// 읽는 동안에는 앞서 읽은 일정(events)을 그대로 준다 — 화면이 지금 기간으로 펼쳐 그리므로 빈 판·읽는 중 글이 없다(처음 읽기만 events가 null).
// 지금 기간의 마지막 읽기가 실패하면 failed(화면이 불러오기 실패 글). 같은 기간을 다시 읽어 되면 ready로 돌아오고, 다른 기간으로 옮기면 그 기간을 읽는 중이다.
// 단 창이 다시 보일 때 읽기가 실패하고 그 기간 그림이 이미 그려져 있으면 그대로 둔다(AC-10106.4 — 예약 탭·공지사항 AC-2755.7과 같음).
// 다음에 창이 다시 보일 때·기간을 바꿀 때 또 읽는다. 열 때·기간 바꿀 때·저장 뒤·[다시 불러오기] 실패는 그대로 failed다.
// 실패 내용은 담지 않는다(저장 함수가 종류만 주고, 읽기 실패 글은 하나다). 병원 id는 다루지 않는다 — RLS가 내 병원 줄만 준다

export type ScheduleData = {
  /** 지금 기간: 읽는 중 · 읽음 · 마지막 읽기 실패 */
  status: 'loading' | 'ready' | 'failed'
  /** 마지막으로 읽은 일정(읽는 동안은 앞 기간 것일 수 있다). 아직 한 번도 못 읽었으면 null */
  events: readonly ScheduleEvent[] | null
  /** 저장 함수가 쓰는 브라우저 client(보는 중 머리·쓰기 거르기는 supabaseBrowser가 한다) */
  client: SupabaseClient
  /** 지금 기간을 바로 다시 읽는다(저장 뒤·[다시 불러오기]) */
  reload(): void
}

type Loaded = { key: string; events: ScheduleEvent[] }

const keyOf = (from: string, to: string) => `${from}|${to}`

export function useSchedule(from: string, to: string): ScheduleData {
  const client = useMemo(() => supabaseBrowser(), [])
  const key = keyOf(from, to)
  const [loaded, setLoaded] = useState<Loaded | null>(null)
  const [failedKey, setFailedKey] = useState<string | null>(null)
  // 읽기마다 늘린다. 지금 번호가 아닌 답은 버린다(새 읽기 시작·화면을 떠남)
  const flow = useRef(0)
  // 다시 보일 때·reload가 읽을 지금 기간
  const period = useRef({ from, to })
  // 그려 둔 기간(마지막으로 읽기가 된 기간 = loaded.key) — 다시 보일 때 실패를 조용히 넘길지 고른다
  const drawn = useRef<string | null>(null)

  const read = useCallback(
    async (start: string, end: string, quiet = false) => {
      const mine = ++flow.current
      const target = keyOf(start, end)
      // 다른 기간을 읽기 시작하면 앞 실패 표시는 지운다(같은 기간 다시 읽기는 될 때까지 실패 글 그대로)
      setFailedKey((prev) => (prev === target ? prev : null))
      try {
        const events = await listSchedule(client, start, end)
        if (mine !== flow.current) return
        drawn.current = target
        setLoaded({ key: target, events })
        setFailedKey(null)
      } catch {
        if (mine !== flow.current) return
        // 창이 다시 보일 때(quiet) 그 기간 그림이 이미 있으면 실패 글 없이 그림을 그대로 둔다(실패 글이 떠 있던 기간이면 그 글 그대로)
        if (quiet && drawn.current === target) return
        setFailedKey(target)
      }
    },
    [client],
  )

  useEffect(() => {
    period.current = { from, to }
    void read(from, to)
  }, [from, to, read])

  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible') void read(period.current.from, period.current.to, true)
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      document.removeEventListener('visibilitychange', onVisible)
      flow.current += 1 // 떠난 뒤 온 답은 쓰지 않는다
    }
  }, [read])

  const reload = useCallback(() => void read(period.current.from, period.current.to), [read])
  const status = failedKey === key ? 'failed' : loaded?.key === key ? 'ready' : 'loading'
  return { status, events: loaded?.events ?? null, client, reload }
}

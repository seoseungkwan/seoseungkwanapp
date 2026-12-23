'use client'

import { useCallback, useEffect, useState } from 'react'
import { useViewing } from '@/components/shell/viewing'
import { addMonths, monthOf } from '@/lib/analytics/dates'
import { readAdminRows } from '@/lib/storage/adminRows'
import { listCalendarCounts } from '@/lib/storage/calendar'
import { supabaseBrowser } from '@/lib/supabase/browser'
import type { CalCountRow } from '@/types/calendar'
import { calendarCountRows } from './calendarCounts'
import type { StatsCalendarShown } from './sections/CalendarSection'

// 통계 예약 숫자 (spec clinic-calendar REQ-5907 AC-5907.3, stats-appt-read REQ-19501).
// 이번 달 1일 −11달 ~ 오늘(통계 기간 단추와 상관없음)의 예약 수 줄을 listCalendarCounts(이름·차트번호·메모 칸 없음)로 읽는다.
// 통계 화면이 예약에서 쓰는 것은 이 줄뿐이다(진료 운영 탭 93 · 94, 요약 72). 치료사별 예약 · 빈자리 카드는 뺐으므로(stats-board AC-10032.1)
// 예약 줄 · 휴무 · 예약 설정 · 병원 정보는 읽지 않는다 — 읽으면 예약 수가 그 답까지 기다린다. 읽지 못하면 failed다.
// 오늘이 바뀔 때·[다시 읽기]에 다시 읽고 늦게 온 앞 답은 버린다(useStatsSunap과 같은 방식). 줄은 React 상태에만 둔다. 저장하지 않는다
// 다른 의원을 보는 중(admin-view AC-8008.2, useViewing)이면 예약 줄(calendar_appts)은 보이지 않아, 같은 기간 숫자 칸을
// readAdminRows('calendar_counts', [보는 의원], …)로 읽어 지금 줄 검사와 같은 규칙(calendarCountRows)으로 받는다

type Held = { key: string; rows: CalCountRow[] | 'failed' }

/** 읽는 기간: 이번 달을 넣은 최근 12달의 첫날 ~ 오늘 */
function calendarSpan(today: string): { from: string; to: string } {
  return { from: `${addMonths(monthOf(today), -11)}-01`, to: today }
}

// 서버 클라이언트를 만들다 던져도(설정 없는 환경) 거절로 받는다. viewed = 보는 의원 id(보는 중이 아니면 null)
const read = async (from: string, to: string, viewed: string | null): Promise<CalCountRow[]> =>
  viewed === null ? listCalendarCounts(supabaseBrowser(), from, to) : calendarCountRows(await readAdminRows('calendar_counts', [viewed], from, to))

export function useStatsCalendar(today: string): StatsCalendarShown {
  const { from, to } = calendarSpan(today)
  const viewed = useViewing()?.hospitalId ?? null
  const [attempt, setAttempt] = useState(0)
  const key = `${from}|${to}|${attempt}|${viewed ?? ''}`
  const [held, setHeld] = useState<Held | null>(null)

  useEffect(() => {
    let current = true
    read(from, to, viewed).then(
      (rows) => {
        if (current) setHeld({ key, rows })
      },
      () => {
        if (current) setHeld({ key, rows: 'failed' })
      },
    )
    return () => {
      current = false
    }
  }, [key, from, to, viewed])

  const onReread = useCallback(() => setAttempt((n) => n + 1), [])
  return { rows: held === null || held.key !== key ? 'reading' : held.rows, today, onReread }
}

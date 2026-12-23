'use client'

import type { SupabaseClient } from '@supabase/supabase-js'
import { useEffect, useMemo, useState } from 'react'
import { ShortNotice, useShortNotice } from '@/components/library/ShortNotice'
import { usePhone } from '@/components/shell/usePhone'
import { addDays } from '@/lib/analytics/dates'
import { addDay, addStart, blankDraft, draftOf, koreaNow, type RunPlan } from '@/lib/schedule/draft'
import { occurrences } from '@/lib/schedule/expand'
import { step, viewRange } from '@/lib/schedule/text'
import { addSchedule, changeSchedule, deleteSchedule, ScheduleStorageError, updateSchedule } from '@/lib/storage/schedule'
import type { Draft, Occurrence, ScheduleView } from '@/types/schedule'
import { EventDrawer, type EventDrawerState, type RunResult } from './EventDrawer'
import { look } from './items'
import { MonthView } from './MonthView'
import { PhoneMonth, PhoneMonthHead } from './phone/PhoneMonth'
import { ScheduleToolbar } from './ScheduleToolbar'
import { TimeView, type DraftBox } from './TimeView'
import { useSchedule } from './useSchedule'

// 일정 화면 /schedule (spec schedule REQ-10106, design.md 1·6절 ScheduleScreen, 승인 시안 docs/mockups/schedule/index.html ?s=month·week·day·add·loadfail).
// 도구 줄 → (불러오기 실패 카드 | 월 보기 | 주·일 보기) + 오른쪽 칸(EventDrawer) + 짧은 알림. 1024px 이상은 앱 폭 제한을 푼다(data-wide-page).
// 처음엔 한국 날짜 오늘이 든 달의 월 보기. 보기·보는 날·오늘/지금(1분마다 koreaNow, 지금 선)과 칸 상태를 쥔다. 읽기는 useSchedule(기간이 바뀔 때·저장 뒤·다시 보일 때).
// 새 기간을 읽는 동안은 앞서 읽은 일정을 새 기간에 펼쳐 그리고(AC-10106.3), 판에 loading을 줘 빈 달·빈 주 카드를 띄우지 않는다.
// 새 일정 기본(기본값 12): 월 칸 빈 곳·[일정 추가]는 오늘이면 지금 다음 정각(23:00까지), 아니면 09:00 · 주·일 빈 시간은 누른 30분 칸 · `+ 하루 종일`은 하루 종일.
// 저장은 이 화면이 한다: 칸이 넘긴 계획(onRun(plan))에 화면이 쥔 칸 값(state.draft)을 붙여 lib/storage/schedule을 부른다 — 보기 칸에서 시작한 반복 지우기는 새 값 null.
// 되면 'ok'(칸이 스스로 닫고 확인 창도 닫는다) → 다시 읽기 · 짧은 알림(plan.notice). 실패는 종류만 돌려주고 칸이 그 글을 보인다.
// 화면 글자는 requirements.md '화면 글자' 그대로다. 768px 미만이면 도구 줄 · 판 대신 폰 달력(phone/PhoneMonth)이다(specs/phone-app REQ-19310, 2026-12-23 승인):
// 보기는 늘 월로 셈하고 고른 날은 anchor다. PC에서 고른 보기(chosen)는 건드리지 않는다

const LOAD_FAILED = '일정을 불러오지 못했어요. 인터넷 연결을 확인하고 [다시 불러오기]를 눌러 주세요.'
const MINUTE_MS = 60_000
const ALL_DAY_START = 540 // 하루 종일 칸이 쥐는 숨은 시각(blankDraft가 09:00~10:00으로 맞춤)

type Clock = { today: string; nowMin: number | null }

/** 한국 날짜·지금(분). 서버 그림과 첫 그림은 지금 선이 없고(nowMin null), 붙은 뒤 분이 바뀔 때마다 고친다 */
function useClock(): Clock {
  const [clock, setClock] = useState<Clock>(() => ({ today: koreaNow(new Date()).day, nowMin: null }))
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const tick = () => {
      const now = new Date()
      const { day, min } = koreaNow(now)
      setClock((prev) => (prev.today === day && prev.nowMin === min ? prev : { today: day, nowMin: min }))
      timer = setTimeout(tick, MINUTE_MS - (now.getTime() % MINUTE_MS)) // 다음 분이 시작할 때
    }
    tick()
    return () => clearTimeout(timer)
  }, [])
  return clock
}

/** 계획 + 칸 값 → 저장 함수 하나. 추가·고치기는 칸 값이 꼭 있고, 바꾸기는 칸 값 또는 null(지우기) */
function send(client: SupabaseClient, plan: RunPlan, draft: Draft | null): Promise<unknown> {
  if (plan.kind === 'delete') return deleteSchedule(client, plan.id)
  if (plan.kind === 'change') return changeSchedule(client, plan.id, plan.day, plan.scope, draft)
  if (draft === null) return Promise.reject(new ScheduleStorageError('failed'))
  return plan.kind === 'add' ? addSchedule(client, draft) : updateSchedule(client, plan.id, draft)
}

export function ScheduleScreen() {
  const { today, nowMin } = useClock()
  const phone = usePhone()
  const [chosen, setView] = useState<ScheduleView>('month')
  const view = phone ? 'month' : chosen
  const [anchor, setAnchor] = useState(today)
  const [drawer, setDrawer] = useState<EventDrawerState | null>(null)
  const { notice, say } = useShortNotice()

  const { from, to } = viewRange(view, anchor)
  const data = useSchedule(from, to)
  const { events } = data
  const loading = data.status === 'loading'
  const occs = useMemo(() => (events === null ? [] : occurrences(events, from, to)), [events, from, to])
  const days = view === 'day' ? [from] : Array.from({ length: 7 }, (_, i) => addDays(from, i))

  function goDay(day: string) {
    setView('day')
    setAnchor(day)
  }

  function openAdd(day: string, startMin: number, allDay = false) {
    setDrawer({ kind: 'add', draft: blankDraft(day, startMin, allDay) })
  }

  // 월 칸 빈 곳·판의 [이날 일정 추가]: 그날, 오늘이면 지금 다음 정각
  function addOn(day: string) {
    const now = koreaNow(new Date())
    openAdd(day, addStart(day, now.day, now.min))
  }

  // [일정 추가](도구 줄·빈 카드): 보는 날(월 보기에서 다른 달이면 그달 1일)
  function addFromButton() {
    addOn(addDay(view, anchor, koreaNow(new Date()).day))
  }

  function openDetail(occ: Occurrence) {
    setDrawer({ kind: 'detail', occ })
  }

  async function run(plan: RunPlan): Promise<RunResult> {
    // 적은 값은 칸이 넘기지 않는다 — 화면이 쥔 칸 값. 보기 칸(detail)에서 시작한 반복 지우기는 새 값 없이(null)
    const draft = drawer !== null && drawer.kind !== 'detail' ? drawer.draft : null
    let answer: unknown
    try {
      answer = await send(data.client, plan, draft)
    } catch (error) {
      return error instanceof ScheduleStorageError ? error.kind : 'failed'
    }
    if (answer === 'blocked') return 'blocked'
    data.reload()
    say(plan.notice)
    return 'ok'
  }

  const draftBox: DraftBox | null =
    drawer !== null && drawer.kind !== 'detail' && !drawer.draft.allDay
      ? { day: drawer.draft.startDay, startMin: drawer.draft.startMin, endMin: drawer.draft.endMin, editing: drawer.kind === 'edit' }
      : null

  let body
  if (data.status === 'failed') {
    body = (
      <div role="alert" className="grid justify-items-start gap-3 rounded-control border border-line bg-surface px-5 py-6">
        <p className="text-small text-ink">{LOAD_FAILED}</p>
        <button type="button" className={look.button} onClick={data.reload}>
          다시 불러오기
        </button>
      </div>
    )
  } else if (events === null) {
    // 처음 읽는 동안: 빈 달 카드를 띄우지 않고 판 자리만 둔다(글 없음 — 시안에 읽는 중 글이 없다)
    body = <div data-loading="" aria-busy="true" className="h-150 rounded-control border border-line bg-surface" />
  } else if (phone) {
    body = <PhoneMonth picked={anchor} today={today} occs={occs} loading={loading} onPick={setAnchor} onOpen={openDetail} />
  } else if (view === 'month') {
    body = (
      <MonthView anchor={anchor} today={today} occs={occs} loading={loading} onOpen={openDetail} onAdd={addOn} onGoDay={goDay} onAddButton={addFromButton} />
    )
  } else {
    body = (
      <TimeView
        mode={view}
        days={days}
        today={today}
        nowMin={nowMin}
        occs={occs}
        loading={loading}
        draftBox={draftBox}
        onOpen={openDetail}
        onAdd={(day, startMin) => openAdd(day, startMin)}
        onAddAllDay={(day) => openAdd(day, ALL_DAY_START, true)}
        onGoDay={goDay}
        onAddButton={addFromButton}
      />
    )
  }

  return (
    <div data-wide-page="" className="grid gap-3">
      {phone ? (
        <PhoneMonthHead picked={anchor} today={today} onPick={setAnchor} onAdd={addOn} />
      ) : (
        <ScheduleToolbar
          view={view}
          anchor={anchor}
          onToday={() => setAnchor(today)}
          onStep={(dir) => setAnchor(step(view, anchor, dir))}
          onView={setView}
          onAdd={addFromButton}
        />
      )}
      {body}
      {drawer === null ? null : (
        <EventDrawer
          state={drawer}
          onDraftChange={(draft) => setDrawer((prev) => (prev !== null && prev.kind !== 'detail' ? { ...prev, draft } : prev))}
          onEdit={(occ) => setDrawer({ kind: 'edit', draft: draftOf(occ), occ })}
          onClose={() => setDrawer(null)}
          onRun={run}
        />
      )}
      <ShortNotice notice={notice} />
    </div>
  )
}

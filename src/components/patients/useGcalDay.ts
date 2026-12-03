'use client'

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { todayInKorea } from '@/lib/analytics/dates'
import { syncNow } from '@/lib/gcal/loop'
import { getGcalStatus, subscribeGcalStatus, type SyncNowResult } from '@/lib/gcal/status'
import { listAppts } from '@/lib/storage/calendar'
import { supabaseBrowser } from '@/lib/supabase/browser'
import type { CalAppt } from '@/types/calendar'
import type { RevisitGcalAppt } from '@/types/patients'
import { dayLabel } from './periods'

// 구글 예약 명단의 구글 받기 + 그날 예약 줄 읽기(spec revisit-gcal REQ-9002, design.md 3-1). 화면 층(components/patients)이고 환자 값을 그리지 않는다.
// 처음(마운트)·retry: 이은 병원이면 예약 탭 [지금 맞추기]와 같은 맞춤 한 번(syncNow)이 끝난 뒤 넣을 날짜 하루를 listAppts로 읽는다. 잇지 않았으면 읽기만.
// 넣을 날짜가 바뀌면 읽기만 한다(구글을 부르지 않는다). 받는 중에 바뀌면 그 받기가 끝난 뒤 바뀐 날을 읽는다.
// 연 뒤에 처음으로 맞춤이 이어짐이 되면(페이지를 막 열어 맞춤 상태를 아직 못 읽었을 때) 한 번 받고 다시 읽는다 — 이 훅이 맞춤을 한 번 불렀으면 다시 하지 않는다.
// 차례 번호(turn·pullTurn)로 앞 날짜·앞 받기의 늦은 답을 버린다. 읽기가 던지면 failed이고 오류 글은 상태에 두지 않는다.
// 읽은 예약은 Worker로 넘길 8칸으로 줄인다(AC-9002.7): 메모·구글 제목·시행자 이름·도착·구글 칸은 이 훅 밖으로 나가지 않는다. 하루 종일 줄(listAllDay)은 읽지 않는다

export type GcalDayState = {
  phase: 'loading' | 'ready' | 'failed'
  /** 넣을 날짜 하루의 예약 8칸. ready일 때만 */
  appts: RevisitGcalAppt[] | null
  /** 읽은 줄의 날짜(넣을 날짜를 바꾼 직후에는 다르다). 읽는 중에는 null */
  day: string | null
  /** 맞춤 상태의 이은 병원 */
  linked: boolean
  /** 받은 때(ISO). 받기 성공이면 syncNow의 at, 실패·잇지 않음이면 맞춤 상태 lastOkAt */
  pulledAt: string | null
  /** 마지막 받기가 실패했으면 번호(모르면 'E-GCAL-REACH'), 아니면 null */
  pullCode: string | null
  /** 받고 읽는 중([다시 받기] aria-busy) */
  pulling: boolean
  /** [다시 받기]·[다시 불러오기]: 이은 병원이면 받고 읽고, 아니면 읽기만 */
  retry(): void
}

type Read = Pick<GcalDayState, 'phase' | 'appts' | 'day'>
type Pulled = Pick<GcalDayState, 'pulledAt' | 'pullCode'>

const REACH = 'E-GCAL-REACH'
const LOADING: Read = { phase: 'loading', appts: null, day: null }
const NOT_PULLED: Pulled = { pulledAt: null, pullCode: null }
const UNKNOWN_FAIL: SyncNowResult = { ok: false, code: null }

/** Worker로 넘길 8칸만 새로 만든다({ ...예약 } 금지) */
const slim = (a: CalAppt): RevisitGcalAppt => ({
  id: a.id,
  start: a.start,
  len: a.len,
  name: a.name,
  chart: a.chart,
  kindName: a.kindName,
  staffMark: a.staffMark,
  cancelled: a.status === 'cancel',
})

// h23: 자정을 '24:00'이 아니라 '00:00'으로(useBitList readAtText와 같은 방식이라 PC 시간대와 상관없다)
const KOREA_TIME = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Seoul', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })

/** '12월 2일 (수) 14:05에 구글에서 받았어요'(AC-9002.2). 시각 글이 아니면 빈 글(그리면서 던지지 않는다) */
export function pulledText(iso: string): string {
  const ms = Date.parse(iso)
  if (Number.isNaN(ms)) return ''
  const at = new Date(ms)
  const parts = Object.fromEntries(KOREA_TIME.formatToParts(at).map((p) => [p.type, p.value]))
  return `${dayLabel(todayInKorea(at))} ${parts.hour}:${parts.minute}에 구글에서 받았어요`
}

export function useGcalDay(day: string): GcalDayState {
  const status = useSyncExternalStore(subscribeGcalStatus, getGcalStatus, getGcalStatus)
  const [read, setRead] = useState<Read>(LOADING)
  const [pulled, setPulled] = useState<Pulled>(NOT_PULLED)
  // 마운트하면 곧 받기(또는 잇지 않았으면 읽기)를 시작한다
  const [pulling, setPulling] = useState(true)

  const dayNow = useRef(day)
  dayNow.current = day
  const live = useRef(false)
  /** 읽기·받기마다 늘린다. 지금 번호가 아닌 흐름은 읽지도 쓰지도 않는다 */
  const turn = useRef(0)
  /** 받기마다 늘린다. 앞 받기의 늦은 답(받은 때·번호)은 쓰지 않는다 */
  const pullTurn = useRef(0)
  /** 지금 도는 맞춤. 그 사이 시작한 읽기는 이것이 끝난 뒤 읽는다 */
  const syncing = useRef<Promise<void> | null>(null)
  /** 이 훅이 맞춤(syncNow)을 한 번이라도 불렀다 */
  const synced = useRef(false)
  /** 마지막으로 읽기를 시작한 넣을 날짜(처음은 null) */
  const asked = useRef<string | null>(null)

  const run = useCallback(async (pull: boolean) => {
    const mine = ++turn.current
    setRead(LOADING)
    if (pull) {
      const pullMine = ++pullTurn.current
      setPulling(true)
      const now = getGcalStatus()
      if (now.linked) {
        synced.current = true
        syncing.current = syncNow()
          .catch(() => UNKNOWN_FAIL)
          .then((r) => {
            if (!live.current || pullMine !== pullTurn.current) return
            setPulled(r.ok ? { pulledAt: r.at, pullCode: null } : { pulledAt: getGcalStatus().lastOkAt, pullCode: r.code ?? REACH })
          })
      } else {
        setPulled({ pulledAt: now.lastOkAt, pullCode: null })
      }
    }
    const sync = syncing.current
    if (sync) {
      await sync
      if (syncing.current === sync) syncing.current = null
    }
    if (!live.current || mine !== turn.current) return
    const target = dayNow.current
    let next: Read
    try {
      const rows = await listAppts(supabaseBrowser(), target, target)
      next = { phase: 'ready', appts: rows.map(slim), day: target }
    } catch {
      next = { phase: 'failed', appts: null, day: target }
    }
    if (!live.current || mine !== turn.current) return
    setRead(next)
    setPulling(false)
  }, [])

  useEffect(() => {
    live.current = true
    return () => {
      live.current = false
    }
  }, [])

  // 처음은 받고 읽기, 그 뒤 넣을 날짜가 바뀌면 읽기만(StrictMode로 effect가 다시 돌아도 같은 날이면 하지 않는다)
  useEffect(() => {
    if (asked.current === day) return
    const first = asked.current === null
    asked.current = day
    void run(first)
  }, [day, run])

  // 연 뒤에 처음으로 이어짐이 되면 한 번 받고 다시 읽는다(AC-9002.4)
  const { linked } = status
  useEffect(() => {
    if (asked.current !== null && linked && !synced.current) void run(true)
  }, [linked, run])

  const retry = useCallback(() => void run(true), [run])

  return useMemo(() => ({ ...read, ...pulled, linked, pulling, retry }), [read, pulled, linked, pulling, retry])
}

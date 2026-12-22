'use client'

import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import { loadSunapDay, type SunapDay } from '@/lib/storage/sunap'
import { listSunapShare, saveSunapCells, saveSunapFixed, type SunapShareRead } from '@/lib/storage/sunapShare'
import { supabaseBrowser } from '@/lib/supabase/browser'
import { savedTimeText } from '@/lib/worklog/days'
import type { SunapFixedDay, SunapShareCell } from '@/types/sunap'
import type { SunapOutbox } from '@/workers/sunap/messages'
import type { SunapWorkerApi } from './useSunapWorker'

// 수납일지 고친 칸 함께 보기 — 화면 ↔ Supabase (spec sunap-share REQ-1105·AC-1107.4, design.md 8-2).
// 보낼 칸 고르기·합치기는 Worker가 하고(울타리 ADR-020), 이 훅은 Worker가 준 칸을 서버에 보내고 서버에서 읽은 그날을 Worker에 넘기기만 한다.
// 받기 한 번 = listSunapShare + loadSunapDay → (마감 줄이 있으면 onServerDay(마감 줄)) → merge → (마감 줄이 없으면 merge가 풀린 뒤 onServerDay(null)).
//   이 차례라야 다른 PC의 마감·풀기를 받을 때 '이 PC에는 마감으로 적혔지만 …' 띠가 잠깐도 뜨지 않는다.
// 받는 때: 그 날 장부가 다 불러와질 때마다(첫 받기 → others) · 30초마다(가려진 창·받는 중·hold면 건너뜀) · 다시 보이면 바로 · save()·sync() 안.
// 세대: hold(마감·풀기 중)가 켜지면 하나 는다. 배경 받기는 답이 왔을 때 세대가 다르거나 hold면 합치지 않는다(sync·save의 받기는 늘 합친다).
// 보낸 차례(sentRound): 보내기가 시작할 때와 받음(shareDone)을 Worker에 넘길 때 하나씩 는다. 배경 받기(첫 받기·30초)는 읽기 전에 적어 두고,
//   읽는 사이 바뀌었으면 그 답을 합치지 않고 한 번 더 읽는다(또 바뀌면 다음 받기를 기다린다). 보내기 전에 읽은 옛 서버 값을 받음 뒤에 합치면
//   unsent가 이미 빠져 방금 보낸 칸이 다음 받기까지 옛 값으로 되돌아가기 때문이다. 받기 전에 시작해 읽는 사이 끝난 보내기도 받음에서 센다.
// 보내기: outbox(칸·고정값이 있을 때)를 받으면 1초 안에 그때의 가장 새 칸을 saveSunapCells(+고정값 saveSunapFixed) → shareDone(그 날, 보낸 칸).
//   한 번에 하나씩, 보내는 중에 온 outbox는 끝난 뒤 보낸다. 고정값은 보낼 때까지 쥔다. 날을 바꿔도 앞 날 보내기는 끝까지 보낸다.
//   실패하면 다시 보내지 않고 기다린다: 다음 받기·합치기 뒤 Worker가 아직 안 보낸 칸(unsent)을 outbox로 다시 준다(design.md 2절 기본값 5).
// 상태는 지금 날 것만 쥔다(날이 바뀌면 idle·savedAt null·others 0, 앞 날 보내기 결과는 지금 날 상태를 바꾸지 않는다)

export const SHARE_SEND_MS = 1_000
export const SHARE_POLL_MS = 30_000
/** 배경 받기가 보내기와 겹쳤을 때 다시 읽기까지 합친 읽기 수 */
const PULL_READS = 2
export const SHARE_SAVED_TEXT = '저장했어요. 병원의 다른 비트 PC에서도 보여요.'
export const SHARE_PRIVATE_TEXT = '비고에 전화번호·주민번호 같은 글자가 있어 그 비고는 이 PC에만 저장했어요.'

/** idle = 서버에 그날 칸 줄이 없고 보낸 적도 없음 · saving = 보낼 칸 기다림·보내는 중·[저장] 중 · saved · failed = 보내기 실패(다음 보내기가 될 때까지) */
export type ShareStatus = 'idle' | 'saving' | 'saved' | 'failed'
export type SunapShareApi = {
  status: ShareStatus
  /** 그날 고친 칸이 서버에 마지막으로 저장된 한국 시각 'HH:MM'(받기·보내기에서 본 updated_at 중 가장 늦은 때) */
  savedAt: string | null
  /** 그날을 불러온 뒤 첫 받기에서 다른 PC가 고친 칸 수(알림 줄 N). 다음 불러오기 때 0 */
  others: number
  /** [저장]: 받기 → 합치기 → 모든 고친 칸 보내기 → 알림 */
  save(): Promise<void>
  /** [마감하기] 앞: 기다리던 보내기를 바로 보낸 뒤 받기·합치기. 모두 되면 참 */
  sync(): Promise<boolean>
}
type ShareWorker = Pick<SunapWorkerApi, 'view' | 'loadedAt' | 'outbox' | 'merge' | 'shareAll' | 'shareDone'>
export type SunapShareInput = {
  day: string
  api: ShareWorker
  /** 마감·풀기 중 */
  hold: boolean
  /** 받은 마감 줄(useServerDay.setClosed) */
  onServerDay(closed: SunapDay | null): void
  /** 짧은 알림 */
  say(text: string): void
  /** 함께 보지 않는 병원(의사랑) · 어느 병원인지 아직 모름: 서버에서 읽지도 보내지도 않는다(spec uis-helper AC-18115.7) */
  off?: boolean
}

type Box = { cells: SunapShareCell[]; fixed: SunapFixedDay | null; held: number }
type DayState = { day: string; failed: boolean; saving: boolean; queued: boolean; savedAt: string | null; others: number }
type Latest = Pick<SunapShareInput, 'day' | 'api' | 'onServerDay' | 'say'> & { viewDay: string | null }
/** first = 불러온 뒤 첫 받기, poll = 30초·다시 보임, sync·save = 단추가 부른 받기(답을 버리지 않음) */
type PullMode = 'first' | 'poll' | 'sync' | 'save'

const fresh = (day: string): DayState => ({ day, failed: false, saving: false, queued: false, savedAt: null, others: 0 })

const timeOf = (iso: string | null): number => (iso === null ? Number.NaN : Date.parse(iso))

// 두 ISO 시각 중 늦은 것(읽을 수 없는 시각은 버린다)
function later(a: string | null, b: string | null): string | null {
  if (Number.isNaN(timeOf(b))) return a
  if (Number.isNaN(timeOf(a))) return b
  return timeOf(b) > timeOf(a) ? b : a
}

function makeShare(setState: Dispatch<SetStateAction<DayState>>, latest: { current: Latest }) {
  const waiting = new Map<string, Box>() // 날 → 보낼 칸(그 날 가장 새 outbox + 쥔 고정값)
  let timer: ReturnType<typeof setTimeout> | null = null
  let loop: Promise<boolean> | null = null
  let sendingDay: string | null = null
  let hold = false
  let generation = 0
  let pulling = 0
  let pullSeq = 0
  let mergedSeq = 0
  let saving = false
  let handledAt: Date | null = null
  let round = 0
  let sentRound = 0

  // 그 날 상태 바꾸기. 지금 날이 아닌 날의 결과는 지금 날 상태를 바꾸지 않는다
  function patch(day: string, change: (prev: DayState) => Partial<DayState>) {
    const current = latest.current.day
    setState((prev) => {
      if (prev.day !== day && day !== current) return prev
      const base = prev.day === day ? prev : fresh(day)
      const next = { ...base, ...change(base) }
      // 바뀐 값이 없으면 같은 상태(다시 그리지 않음)
      return (Object.keys(next) as (keyof DayState)[]).every((key) => next[key] === prev[key]) ? prev : next
    })
  }

  function refreshQueued() {
    const day = latest.current.day
    const queued = waiting.has(day) || sendingDay === day
    patch(day, () => ({ queued }))
  }

  // 칸 보내기 한 번: 칸 → 고정값 → shareDone. quiet = [저장]이 부름(개인정보 비고 알림 대신 저장 알림)
  async function send(day: string, box: Box, quiet: boolean): Promise<boolean> {
    sentRound++
    try {
      const client = supabaseBrowser()
      const { savedAt, blocked } = await saveSunapCells(client, day, box.cells)
      if (box.fixed !== null) await saveSunapFixed(client, day, box.fixed)
      sentRound++
      latest.current.api.shareDone(day, box.cells)
      patch(day, (prev) => ({ failed: false, savedAt: later(prev.savedAt, savedAt) }))
      if (!quiet && box.held + blocked > 0) latest.current.say(SHARE_PRIVATE_TEXT)
      return true
    } catch {
      patch(day, () => ({ failed: true }))
      return false
    }
  }

  // 기다리던 칸을 지금 모두 보낸다(한 번에 하나씩). 이미 보내는 중이면 그 줄이 끝날 때까지(그 사이 온 칸까지) 기다린다
  function drain(): Promise<boolean> {
    if (timer !== null) {
      clearTimeout(timer)
      timer = null
    }
    if (loop !== null) return loop
    if (waiting.size === 0) return Promise.resolve(true)
    const run = (async () => {
      let ok = true
      for (let next = waiting.entries().next(); !next.done; next = waiting.entries().next()) {
        const [day, box] = next.value
        waiting.delete(day)
        sendingDay = day
        refreshQueued()
        if (!(await send(day, box, false))) ok = false
      }
      sendingDay = null
      loop = null
      refreshQueued()
      return ok
    })()
    loop = run
    return run
  }

  // Worker가 저절로 보낸 outbox: 그 날 보낼 칸을 가장 새 것으로 바꾸고(고정값은 쥔 채) 1초 안에 보낸다
  function take(outbox: SunapOutbox) {
    const before = waiting.get(outbox.day)
    const box: Box = { cells: outbox.cells, fixed: outbox.fixed ?? before?.fixed ?? null, held: outbox.held }
    if (box.cells.length === 0 && box.fixed === null) {
      if (before) waiting.delete(outbox.day)
    } else waiting.set(outbox.day, box)
    refreshQueued()
    if (waiting.size > 0 && timer === null && loop === null) {
      timer = setTimeout(() => {
        timer = null
        void drain()
      }, SHARE_SEND_MS)
    }
  }

  // 받기 한 번. 합친 수(taken)를 돌려주고, 실패했거나 버린 답이면 null
  async function pull(day: string, mode: PullMode): Promise<number | null> {
    const background = mode === 'first' || mode === 'poll'
    const started = generation
    const seq = ++pullSeq
    const live = () => latest.current.day === day && (!background || generation === started)
    pulling++
    try {
      const client = supabaseBrowser()
      let got: [SunapShareRead, SunapDay | null] | null = null
      for (let reads = 1; got === null; reads++) {
        const sent = sentRound
        const answer = await Promise.all([listSunapShare(client, day), loadSunapDay(client, day)])
        // 날이 바뀌었거나, 배경 받기인데 마감·풀기가 앞섰거나 뒤에 시작한 받기가 이미 합쳤으면 버린다
        if (!live() || (background && (hold || seq < mergedSeq))) return null
        // 배경 받기는 읽는 사이 이 PC가 보냈으면(보낸 차례 바뀜) 옛 답일 수 있어 다시 읽는다
        if (!background || sent === sentRound) got = answer
        else if (reads >= PULL_READS) return null
      }
      const [read, closed] = got
      mergedSeq = Math.max(mergedSeq, seq)
      if (closed !== null) latest.current.onServerDay(closed)
      const result = await latest.current.api.merge({ day, cells: read.cells, closedAt: closed?.closedAt ?? null, fixed: read.fixed })
      if (!live()) return null
      if (closed === null) latest.current.onServerDay(null)
      patch(day, (prev) => ({ savedAt: later(prev.savedAt, read.savedAt) }))
      return 'code' in result ? null : result.taken
    } catch {
      return null
    } finally {
      pulling--
    }
  }

  return {
    take,
    setHold(next: boolean) {
      if (next && !hold) generation++
      hold = next
    },
    // 그 날 장부가 새로 불러와졌으면(loadedAt 바뀜) 바로 받는다. 그 답의 taken이 others
    opened(day: string, at: Date | null, viewDay: string | null) {
      if (at === null || viewDay !== day || handledAt === at) return
      handledAt = at
      const mine = ++round
      patch(day, () => ({ others: 0 }))
      void pull(day, 'first').then((taken) => {
        if (taken !== null && mine === round) patch(day, () => ({ others: taken }))
      })
    },
    poll() {
      const { day, viewDay } = latest.current
      if (viewDay !== day || hold || pulling > 0) return
      void pull(day, 'poll')
    },
    refreshQueued,
    async save(): Promise<void> {
      if (saving) return
      saving = true
      const day = latest.current.day
      patch(day, () => ({ saving: true }))
      let ok = false
      try {
        if ((await pull(day, 'save')) !== null) {
          const all = await latest.current.api.shareAll()
          if (!('code' in all) && all.day === day) {
            // 모든 고친 칸을 보내므로 기다리던 그 날 칸은 따로 보내지 않는다. 보내는 중이던 줄은 끝난 뒤에 보낸다
            waiting.delete(day)
            refreshQueued()
            if (loop !== null) await loop
            ok = await send(day, { cells: all.cells, fixed: all.fixed, held: all.held }, true)
          }
        }
      } finally {
        saving = false
        patch(day, () => (ok ? { saving: false } : { saving: false, failed: true }))
      }
      if (ok) latest.current.say(SHARE_SAVED_TEXT)
    },
    async sync(): Promise<boolean> {
      const day = latest.current.day
      const sent = await drain()
      const taken = await pull(day, 'sync')
      return sent && taken !== null
    },
    // 화면을 떠날 때: 기다리던 칸은 바로 보낸다(못 보내도 Worker PC 저장의 unsent에 남는다).
    // 남은 좁은 한계: 화면을 떠나면 Worker(useSunapWorkerObject terminate)와 통로 포트(useBridge close)가 함께 닫혀, 여기서·떠나기 직전에 보낸 칸의
    //   받음(shareDone)이 PC 저장에 닿지 못한다 — 서버는 그 값을 받았는데 그 PC unsent에는 남는다. Worker만 늦게 끝내도 PC 저장은 그 포트로만 가므로 고칠 수 없다.
    //   다시 열 때 서버 값이 이 PC 값과 같으면 받은 칸으로 치고 빼지만(mergeShared), 칸을 고친 뒤 보내기가 끝나기 전(약 1초)에 화면을 떠났고
    //   그날을 다시 열기 전에 다른 PC가 같은 칸을 고쳤을 때만, 다시 연 이 PC가 옛 값을 또 보내 그 값을 덮는다.
    //   (화면 안에서 날을 바꾼 때는 Worker가 받음을 쥐었다가 그날을 다시 불러올 때 빼므로 이 일이 없다)
    stop() {
      if (timer !== null) void drain()
    },
  }
}

const OFF_SHARE: SunapShareApi = { status: 'idle', savedAt: null, others: 0, save: async () => {}, sync: async () => true }

export function useSunapShare({ day, api, hold, onServerDay, say, off = false }: SunapShareInput): SunapShareApi {
  const viewDay = api.view?.day ?? null
  const [state, setState] = useState<DayState>(() => fresh(day))
  const latest = useRef<Latest>({ day, api, onServerDay, say, viewDay })
  const [share] = useState(() => makeShare(setState, latest))

  // 비동기 답은 늘 지금 값(날·Worker 통로·알림)을 본다. 이 효과가 다른 효과보다 먼저 돈다
  useEffect(() => {
    latest.current = { day, api, onServerDay, say, viewDay }
  })

  useEffect(() => share.setHold(hold), [share, hold])

  useEffect(() => share.refreshQueued(), [share, day])

  const { outbox, loadedAt } = api
  useEffect(() => {
    if (!off && outbox !== null) share.take(outbox)
  }, [share, outbox, off])

  useEffect(() => {
    if (!off) share.opened(day, loadedAt, viewDay)
  }, [share, day, loadedAt, viewDay, off])

  // 30초마다(가려진 창이면 건너뜀), 다시 보이면 바로
  useEffect(() => {
    if (off) return
    const id = setInterval(() => {
      if (document.visibilityState !== 'hidden') share.poll()
    }, SHARE_POLL_MS)
    const onVisible = () => {
      if (document.visibilityState === 'visible') share.poll()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      clearInterval(id)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [share, off])

  useEffect(() => () => share.stop(), [share])

  if (off) return OFF_SHARE
  const shown = state.day === day ? state : fresh(day)
  const status: ShareStatus = shown.saving
    ? 'saving'
    : shown.failed
      ? 'failed'
      : shown.queued
        ? 'saving'
        : shown.savedAt !== null
          ? 'saved'
          : 'idle'
  return {
    status,
    savedAt: shown.savedAt === null ? null : savedTimeText(new Date(shown.savedAt)),
    others: shown.others,
    save: share.save,
    sync: share.sync,
  }
}

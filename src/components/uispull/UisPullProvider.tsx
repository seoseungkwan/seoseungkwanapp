'use client'

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useClinicProfile } from '@/components/clinic/useClinicProfile'
import { monthOf, todayInKorea } from '@/lib/analytics/dates'
import type { UisDoor, UisWorkerLike } from '@/lib/bridge/uisDoor'
import { isErrorCode } from '@/lib/errors'
import { tellSnapshotsSaved } from '@/lib/snapshot/savedSignal'
import { countPullDays, planPull } from '@/lib/uispull/plan'
import type { DateRange } from '@/types/dates'
import type { ErrorCode } from '@/types/errors'
import type { UisIndexBlob, UisPullEnd, UisPullMessage, UisPullProgress } from '@/types/uisPull'
import { createUisPullClient, type UisPullClient } from '@/workers/uisPullClient'
import { missesOf, nowHm, spanProblem } from './pick'
import type { PublishEnd, PublishPart } from './publish'
import { PullContext, type CardCount, type PullHook, type PullView } from './PullContext'
import { quietMonths, quietSpan, staleBooks } from './quiet/plan'
import { UisDoorContext } from './UisDoorContext'
import { useUisDoor } from './useUisDoor'

// 의사랑 자료 불러오기 하나(spec uis-helper design.md 7절). 앱 틀에 한 번만 놓아 탭을 옮겨도 이어진다(AC-18112.4).
// 의사랑 병원 원장이 아니면 도우미에 붙지도 Worker를 만들지도 않는다. 여기 있는 것은 날짜 · 숫자 · 번호 · 처방 이름뿐이다:
// 환자 줄은 도우미 → 통로 → 불러오기 · 통계 Worker로만 가고, 서버로는 publish.ts가 합계만 보낸다

const PULL_FAILED: ErrorCode = 'E-UIS-PULL'
const DAY_CHECK_MS = 60_000
/** 저절로 불러오기를 끝낸 뒤 도우미 상태가 새로 올 때까지 다시 시작하지 않는 동안 */
const QUIET_GAP_MS = 60_000
const known = (code: string | null): ErrorCode => (code !== null && isErrorCode(code) ? code : PULL_FAILED)

/** 올릴 것 하나. side = 새로 받은 것이 아닌 곁일(앞에서 못 올린 달을 함께 다루지 않는다) */
type Batch = { span: DateRange; months: string[]; misses: string[]; parts?: readonly PublishPart[]; side?: true }
type Done = { span: DateRange; days: number; files: number; cards: CardCount | null; gaps: UisPullEnd['gaps']; rsv: boolean }
/** 도는 것 하나. months = 받을 날이 든 달, again = 이미 불러온 날도 다시 받기, sent = 불러오기 Worker에 부탁을 보냈다, quiet = 저절로(AC-18118.4) */
type Run = { span: DateRange; months: string[]; again: boolean; sent: boolean; quiet: boolean }
/** 올리는 걸음(받은 엑셀 수는 부르는 쪽이 붙인다) */
type OnStep = (step: Pick<UisPullProgress, 'step' | 'done' | 'total'>) => void

export function UisPullProvider({ hospitalId, children }: { hospitalId: string; children: ReactNode }) {
  const clinic = useClinicProfile()
  const on = clinic.state === 'ready' && clinic.profile.emr === 'uisarang'
  const link = useUisDoor({ on, hospitalId: on ? hospitalId : null })
  const door = link.state === 'ready' ? link.door : null
  const { status } = link

  const [today, setToday] = useState(todayInKorea)
  const [index, setIndex] = useState<UisIndexBlob | null>(null)
  const [view, setView] = useState<PullView>({ kind: 'idle' })
  const [epoch, setEpoch] = useState(0)
  const [published, setPublished] = useState(0)
  const [pick, setPick] = useState<{ span: DateRange | null; at: number }>({ span: null, at: 0 })

  const client = useRef<UisPullClient | null>(null)
  const run = useRef<Run | null>(null)
  /** Worker마다 준 통로. 같은 통로는 다시 주지 않는다 */
  const given = useRef(new WeakMap<object, { door: UisDoor; detach: () => void }>())
  /** 올리기는 한 번에 하나(앞 올리기가 끝난 뒤) */
  const queue = useRef<Promise<unknown>>(Promise.resolve())
  /** 앞에서 못 올린 달. 다음 올리기에 함께 보낸다 */
  const owed = useRef<string[]>([])
  const retry = useRef<{ batch: Batch; done: Done } | null>(null)
  /** 멈춘 불러오기가 '이미 불러온 날도 다시 받기'였나. 이어 받기도 그대로 한다 — 아니면 남은 날을 옛 자료로 다 된 것으로 본다 */
  const redo = useRef(false)
  /** 대시보드에서 누른 불러오기가 끝나면 될 pickedAt(PullContext) */
  const dashDue = useRef(0)
  /** 저절로 불러오기를 마지막에 끝낸 때 */
  const quietAt = useRef(0)
  /** 밀린 새 엑셀을 본 날 */
  const booksAt = useRef('')

  const attach = useCallback(
    (worker: UisWorkerLike): boolean => {
      if (door === null) return false
      if (given.current.get(worker)?.door !== door) given.current.set(worker, { door, detach: door.attach(worker) })
      return true
    },
    [door],
  )
  const attachNow = useRef(attach)
  const linkNow = useRef(link)
  useEffect(() => {
    attachNow.current = attach
    linkNow.current = link
  }, [attach, link])

  // ── 서버에 올리기(합계만) ───────────────────────────────────
  const publish = useCallback(
    ({ side = false, ...batch }: Omit<Batch, 'side'> & { side?: boolean }, onStep?: OnStep): Promise<PublishEnd> => {
      const work = async (): Promise<PublishEnd> => {
        let used: Worker | null = null
        const months = side ? batch.months : [...new Set([...owed.current, ...batch.months])].sort()
        const failedAll: PublishEnd = { failed: [...(batch.parts ?? (['days', 'books', 'quick', 'span'] as const))], cards: null }
        const end = await Promise.all([import('./publish'), import('./pullInputs')])
          .then(([{ publishUis }, { publishDeps }]) =>
            publishUis(
              { ...batch, months, today: todayInKorea(), nowHm: nowHm(), onStep: (step, done, total) => onStep?.({ step, done, total }) },
              publishDeps(hospitalId, (worker) => {
                used = worker
                return attachNow.current(worker)
              }),
            ),
          )
          .catch(() => failedAll)
        if (used !== null) given.current.get(used)?.detach()
        if (!side) owed.current = end.failed.some((part) => part !== 'span') ? months : []
        if (end.failed.length < failedAll.failed.length) {
          setPublished((n) => n + 1)
          tellSnapshotsSaved()
        }
        return end
      }
      const next = queue.current.then(work)
      queue.current = next
      return next
    },
    [hospitalId],
  )

  /** 도우미에 끝을 알린다. 다 됐으면 저절로 하기가 켜지고(AC-18118.5), 로그인 없이도 올릴 열쇠를 맡긴다(AC-18118.7) */
  const tellHelper = useCallback(
    async (ok: boolean) => {
      const { state, door: now, refresh } = linkNow.current
      if (state !== 'ready' || now === null) return
      await now.call('uis.quiet.done', { ok }).catch(() => undefined)
      if (ok) await import('./quiet/leaveKey').then(({ leaveUploadKey }) => leaveUploadKey(now)).catch(() => undefined)
      refresh()
    },
    [],
  )

  const show = useCallback((span: DateRange) => setPick((now) => ({ span, at: now.at + 1 })), [])

  /** 올리는 동안 진행을 보이고, 끝나면 끝 상자를 보인다 */
  const finish = useCallback(
    async (batch: Batch, done: Done) => {
      const { files } = done
      const { failed, cards } = await publish(batch, (step) => setView({ kind: 'run', span: batch.span, progress: { ...step, files, filesTotal: files } }))
      const shown: Done = { ...done, cards: cards ?? done.cards }
      retry.current = failed.length === 0 ? null : { batch: { ...batch, parts: failed }, done: shown }
      run.current = null
      setView({ kind: 'done', ...shown, publish: failed.length === 0 ? 'ok' : 'failed' })
      if (failed.length === 0) void tellHelper(true)
    },
    [publish, tellHelper],
  )

  /** 저절로 하던 것을 끝낸다: 상자 없이 처음으로(AC-18118.4) */
  const quietOver = useCallback(
    async (ok: boolean) => {
      await tellHelper(ok)
      quietAt.current = Date.now()
      run.current = null
      setView({ kind: 'idle' })
    },
    [tellHelper],
  )

  /** 멈춤 · 실패 */
  const halt = useCallback(
    (now: Run, left: DateRange | null, code: ErrorCode | null) => {
      if (now.quiet) return void quietOver(false)
      run.current = null
      redo.current = now.again
      setView({ kind: 'stopped', span: now.span, left, code })
    },
    [quietOver],
  )

  const quietEnded = useCallback(
    async ({ span, months }: Run, result: UisPullEnd) => {
      let ok = result.end === 'done'
      if (ok || result.days.length > 0) {
        const batch: Batch = { span, months, misses: missesOf(result.gaps), parts: ['days', 'books', 'quick'] }
        const { files } = result
        const { failed } = await publish(batch, (step) => setView({ kind: 'run', span, progress: { ...step, files, filesTotal: files } }))
        ok &&= failed.length === 0
      }
      await quietOver(ok)
    },
    [publish, quietOver],
  )

  // ── 불러오기 Worker의 말 ────────────────────────────────────
  const ended = useCallback(
    (result: UisPullEnd) => {
      const now = run.current
      if (now === null) return
      const { span } = now
      const over = result.end === 'done'
      if (result.days.length > 0 || result.rsv) setEpoch((n) => n + 1)
      if (now.quiet) return void quietEnded(now, result)
      // 다 받았으면 받을 날이 든 달 모두(쉰 날만 받은 달도 덮은 기간이 된다), 멈췄으면 받은 날의 달
      const batch: Batch = { span, months: over ? now.months : [...new Set(result.days.map(monthOf))], misses: missesOf(result.gaps) }
      if (over && result.left === null) {
        void finish(batch, { span, days: result.days.length, files: result.files, cards: null, gaps: result.gaps, rsv: result.rsv }).then(() => show(span))
        return
      }
      // 끝까지 돌았어도 못 받은 날이 남았으면 다 된 것이 아니다. 멈춘 것과 같이 남은 날을 알린다(AC-18112.5)
      halt(now, result.left, result.end === 'failed' ? known(result.code) : null)
      // 받은 날까지의 숫자는 뒤에서 올린다
      if (over || result.days.length > 0) void publish(batch)
    },
    [finish, halt, publish, quietEnded, show],
  )

  const heard = useCallback(
    (message: UisPullMessage) => {
      if (message.type === 'end') return ended(message.result)
      if (message.type === 'index') {
        setIndex(message.index)
        if (run.current === null && Object.keys(message.index.months).length > 0) setEpoch((n) => n + 1)
        return
      }
      const now = run.current
      if (now !== null) setView({ kind: 'run', span: now.span, progress: message.progress })
    },
    [ended],
  )

  const lost = useCallback(
    (dead: object) => {
      // 떼면 통로가 그 Worker의 불러오기를 도우미에 닫는다. 안 닫으면 ERP 자동 마감이 기다린다(AC-18105.3)
      given.current.get(dead)?.detach()
      const now = run.current
      if (now !== null && now.sent) halt(now, null, PULL_FAILED)
    },
    [halt],
  )

  useEffect(() => {
    if (!on) return
    const made = createUisPullClient({ onMessage: heard, onLost: lost })
    client.current = made
    return () => {
      client.current = null
      made.close()
    }
  }, [on, heard, lost])

  // 이어지면(다시 이어져도) 통로를 주고 이 PC에 가진 날을 묻는다. 의사랑은 누르지 않는다(AC-18113.5)
  useEffect(() => {
    const now = client.current
    if (now === null || door === null || run.current !== null) return
    attach(now.worker())
    now.index()
  }, [door, attach, on])

  // 켜 둔 채 날이 바뀌면 오늘도 바뀐다
  useEffect(() => {
    if (!on) return
    const timer = setInterval(() => setToday(todayInKorea()), DAY_CHECK_MS)
    return () => clearInterval(timer)
  }, [on])

  // 도는 중에 창을 닫으려 하면 크롬이 묻는다(AC-18112.4)
  const running = view.kind === 'run'
  useEffect(() => {
    if (!running) return
    const ask = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener('beforeunload', ask)
    return () => window.removeEventListener('beforeunload', ask)
  }, [running])

  // ── 화면이 부르는 것 ────────────────────────────────────────
  const begin = useCallback(
    (mine: Run, now: string) => {
      const { span, again, quiet } = mine
      run.current = mine
      setView({ kind: 'run', span, progress: null })
      import('./pullInputs')
        .then(({ readPullCodes }) => readPullCodes())
        .then((codes) => {
          const target = client.current
          if (run.current !== mine || target === null) return
          mine.sent = true
          attachNow.current(target.worker())
          target.start({ type: 'pull', span, again, today: now, nowHm: nowHm(), codes, quiet })
        })
        .catch(() => {
          if (run.current === mine) halt(mine, span, PULL_FAILED)
        })
    },
    [halt],
  )

  const start = useCallback(
    (span: DateRange, again: boolean) => {
      const now = todayInKorea()
      setToday(now)
      if (run.current !== null || door === null || client.current === null || spanProblem(span, now) !== null) return
      const days = countPullDays({ span, index, again, today: now })
      if (days.all > 0 && days.fresh === 0) {
        // 이미 다 있는 기간: 의사랑을 누르지 않고 보이고, 다른 PC에서도 보이게 그 기간만 뒤에서 올린다(AC-18112.3)
        show(span)
        setView({ kind: 'idle' })
        void publish({ span, months: [], misses: [], parts: ['span'], side: true })
        return
      }
      const months = planPull({ span, index, again, today: now }).map((chunk) => chunk.month)
      begin({ span, months, again, sent: false, quiet: false }, now)
    },
    [begin, door, index, publish, show],
  )

  // 도우미가 저절로 불러올 때라고 하면 이 창이 한다(AC-18118.4). 끝낸 바로 뒤에는 도우미의 옛 상태일 수 있어 잠깐 보지 않는다
  useEffect(() => {
    if (status?.quiet.due !== true || door === null || client.current === null || run.current !== null || Date.now() - quietAt.current < QUIET_GAP_MS) return
    const now = todayInKorea()
    const span = quietSpan(now)
    begin({ span, months: quietMonths(span), again: false, sent: false, quiet: true }, now)
  }, [status, door, begin])

  // 로그인 없이 올린 날은 새 엑셀이 빠져 있다. 하루 한 번 보고 이 PC 자료가 더 새것인 달만 뒤에서 올린다(AC-18118.6)
  useEffect(() => {
    if (index === null || door === null || run.current !== null || booksAt.current === today) return
    booksAt.current = today
    Promise.all([import('@/lib/storage/uisBooks'), import('@/lib/supabase/browser')])
      .then(([{ listUisBooks }, { supabaseBrowser }]) => listUisBooks(supabaseBrowser(), hospitalId))
      .then((books) => {
        const months = staleBooks(index, books, today)
        if (months.length > 0) void publish({ span: { from: today, to: today }, months, misses: [], parts: ['books'], side: true })
      })
      .catch(() => undefined)
  }, [index, door, today, hospitalId, publish])

  const resume = useCallback(() => {
    if (view.kind !== 'stopped') return
    start(view.left ?? view.span, redo.current)
  }, [view, start])

  const stop = useCallback(() => {
    const now = run.current
    if (now === null) return
    if (now.sent) return client.current?.stop()
    halt(now, now.span, null)
  }, [halt])

  const close = useCallback(() => {
    if (run.current === null) setView({ kind: 'idle' })
  }, [])

  const retryPublish = useCallback(() => {
    const last = retry.current
    if (last === null || run.current !== null) return
    const { files } = last.done
    run.current = { span: last.batch.span, months: last.batch.months, again: false, sent: true, quiet: false }
    setView({ kind: 'run', span: last.batch.span, progress: { step: 'publish', done: 0, total: 0, files, filesTotal: files } })
    void finish(last.batch, last.done)
  }, [finish])

  const count = useCallback((span: DateRange, again: boolean) => countPullDays({ span, index, again, today }), [index, today])

  const hook = useMemo(
    (): PullHook => ({ on, today, hospitalId: on ? hospitalId : null, link, index, view, epoch, published, picked: pick.span, pickedAt: pick.at, dashDue, count, start, resume, stop, close, retryPublish, attach }),
    [on, today, hospitalId, link, index, view, epoch, published, pick, count, start, resume, stop, close, retryPublish, attach],
  )
  return (
    <UisDoorContext.Provider value={link}>
      <PullContext.Provider value={hook}>{children}</PullContext.Provider>
    </UisDoorContext.Provider>
  )
}

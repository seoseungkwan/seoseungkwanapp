'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { BridgeError } from '@/lib/bridge/protocol'
import type { ScreenBridge, WorkerLike } from '@/lib/bridge/workerSink'
import type { RxGroupDef } from '@/types/analysis'
import type { RsvKindDef, SunapFixedDay, SunapShareCell, SunapTotals } from '@/types/sunap'
import type {
  SunapLedgerView,
  SunapOp,
  SunapOutbox,
  SunapPatch,
  SunapScreenMessage,
  SunapStreamRef,
  SunapWorkerMessage,
} from '@/workers/sunap/messages'

// 수납일지 장부 Worker 흐름(spec sunap-ilji design.md 'Worker 메시지', 본보기 patients/usePatientsWorker).
// 화면은 두 스트림(contact.targets kind 'sunap' · store.load 그 달)을 열어 {id}·오류 번호만 Worker에 넘기고, 장부 보기·마감 숫자·오류 번호만 받는다.
// 조각과 store.save 글자는 통로 포트로만 오간다(useBridge가 Worker에 포트를 준다).
// 불러오기마다 흐름 번호를 늘린다: 늦게 끝난 앞 흐름의 스트림은 Worker에 보내지 않고, 지금 날이 아닌 장부 보기는 쓰지 않는다.
// close는 closed 답(서버에 올릴 숫자)이나 close 오류로, reopen은 다음 장부 보기나 reopen 오류로 풀린다(한 번에 하나씩, 화면이 단추를 막는다)
// 함께 보기(spec sunap-share AC-1105.1, design.md 8-1): merge·shareAll은 훅 안 ask 숫자(1부터)를 실어 보내고 같은 ask의 merged·outbox·error로만 풀린다.
// ask 없는 outbox(Worker가 저절로 보낸 서버로 보낼 칸)는 지금 날 것만 outbox 상태로 쥔다. 날이 바뀌면 기다리던 약속을 E-BRIDGE-REJECTED로 풀고 outbox를 비운다.
// 새 일(merge·share-done·share-all)의 오류는 error 상태(오류 카드)에 넣지 않는다 — useSunapShare가 상태 글로 보인다

type WorkerEventType = 'message' | 'error' | 'messageerror'
export type SunapWorkerHandle = WorkerLike & {
  addEventListener(type: WorkerEventType, listener: (event: Event) => void): void
  removeEventListener(type: WorkerEventType, listener: (event: Event) => void): void
}
export type SunapBridge = Pick<ScreenBridge, 'stream'>

/** 불러올 날과 장부 설정(다음 예약 종류 목록·Block·물리치료 묶음 정의, 안 골랐으면 null) */
export type SunapAsk = { day: string; kinds: RsvKindDef[]; blockDef: RxGroupDef | null; ptDef: RxGroupDef | null }
/** 마감 답: 서버에 올릴 숫자 + 그날 고정값(처음 마감 때 굳힌 예약 종류, 없으면 {}) */
export type SunapClosed = { day: string; totals: SunapTotals; late: boolean; fixed: SunapFixedDay['fixed'] }
export type SunapFailure = { code: string }
/** 서버에서 읽은 그날(sunap_edits 칸 · sunap_days 마감 시각 · sunap_fixed 고정값) */
export type SunapMergeInput = { day: string; cells: SunapShareCell[]; closedAt: string | null; fixed: SunapFixedDay | null }

export type SunapWorkerApi = {
  view: SunapLedgerView | null
  loading: boolean
  /** 그 날 장부가 마지막으로 온 시각(비트에서 HH:mm 불러옴) */
  loadedAt: Date | null
  error: { op: SunapOp; code: string } | null
  load(ask: SunapAsk): void
  edit(chart: string, patch: SunapPatch): void
  close(): Promise<SunapClosed | SunapFailure>
  reopen(): Promise<{ ok: true } | SunapFailure>
  /** Worker가 저절로 보낸(ask null) 지금 날의 가장 새 '서버로 보낼 칸' */
  outbox: SunapOutbox | null
  merge(input: SunapMergeInput): Promise<{ taken: number } | SunapFailure>
  shareAll(): Promise<SunapOutbox | SunapFailure>
  shareDone(day: string, cells: SunapShareCell[]): void
}

// ask를 실은 약속 하나(merge는 merged로, share-all은 그 ask의 outbox로 풀린다)
type AskWaiter =
  | { op: 'merge'; resolve(result: { taken: number } | SunapFailure): void }
  | { op: 'share-all'; resolve(result: SunapOutbox | SunapFailure): void }

const REJECTED = 'E-BRIDGE-REJECTED'
const FAILED = 'E-ANALYZE-FAILED'

// 번호가 있는 오류만 번호로 알린다. 다른 오류의 글은 싣지 않는다
const opened = (stream: Promise<{ id: string }>): Promise<SunapStreamRef> =>
  stream.then(
    ({ id }) => ({ id }),
    (error: unknown) => ({ code: error instanceof BridgeError ? error.code : REJECTED }),
  )

/** Worker를 한 번 만들고 화면을 떠나면 끝낸다. 만들기 전에는 null — 통로(useBridge)는 Worker가 생긴 뒤에 연다 */
export function useSunapWorkerObject(): Worker | null {
  const [worker, setWorker] = useState<Worker | null>(null)
  useEffect(() => {
    const created = new Worker(new URL('@/workers/sunap.worker.ts', import.meta.url), { type: 'module' })
    setWorker(created)
    // 끝낸 뒤 온 받음(share-done)은 버려진다 — 그 한계는 useSunapShare stop() 주석
    return () => created.terminate()
  }, [])
  return worker
}

export function useSunapWorker(bridge: SunapBridge, worker: SunapWorkerHandle): SunapWorkerApi {
  const { stream } = bridge
  const [view, setView] = useState<SunapLedgerView | null>(null)
  const [loading, setLoading] = useState(false)
  const [loadedAt, setLoadedAt] = useState<Date | null>(null)
  const [error, setError] = useState<SunapWorkerApi['error']>(null)
  const [outbox, setOutbox] = useState<SunapOutbox | null>(null)
  const flow = useRef(0)
  const day = useRef<string | null>(null)
  const loadingNow = useRef(false)
  const closing = useRef<((result: SunapClosed | SunapFailure) => void) | null>(null)
  const reopening = useRef<((result: { ok: true } | SunapFailure) => void) | null>(null)
  const asks = useRef(new Map<number, AskWaiter>())
  const lastAsk = useRef(0)

  const send = useCallback((message: SunapScreenMessage) => worker.postMessage(message, []), [worker])

  const settleAll = useCallback((code: string) => {
    closing.current?.({ code })
    reopening.current?.({ code })
    closing.current = null
    reopening.current = null
  }, [])

  const settleAsks = useCallback((code: string) => {
    const waiting = [...asks.current.values()]
    asks.current.clear()
    for (const waiter of waiting) waiter.resolve({ code })
  }, [])

  // 그 ask의 약속을 꺼낸다(없거나 다른 일이면 null)
  const takeAsk = useCallback(<Op extends AskWaiter['op']>(ask: number | null | undefined, op: Op) => {
    if (typeof ask !== 'number') return null
    const waiter = asks.current.get(ask)
    if (!waiter || waiter.op !== op) return null
    asks.current.delete(ask)
    return waiter as Extract<AskWaiter, { op: Op }>
  }, [])

  useEffect(() => {
    const onMessage = (event: Event) => {
      const message = (event as MessageEvent<SunapWorkerMessage>).data
      if (message.type === 'ledger') {
        if (message.day !== day.current) return
        const { day: viewDay, unsure, rows, paid, closedAt, late, totals, doctors } = message
        setView({ day: viewDay, unsure, rows, paid, closedAt, late, totals, doctors })
        setError(null)
        if (loadingNow.current) {
          loadingNow.current = false
          setLoading(false)
          setLoadedAt(new Date())
        }
        reopening.current?.({ ok: true })
        reopening.current = null
        return
      }
      if (message.type === 'closed') {
        closing.current?.({ day: message.day, totals: message.totals, late: message.late, fixed: message.fixed })
        closing.current = null
        return
      }
      if (message.type === 'outbox') {
        const box: SunapOutbox = { day: message.day, cells: message.cells, fixed: message.fixed, held: message.held }
        if (message.ask === null) {
          if (message.day === day.current) setOutbox(box)
          return
        }
        takeAsk(message.ask, 'share-all')?.resolve(box)
        return
      }
      if (message.type === 'merged') {
        takeAsk(message.ask, 'merge')?.resolve({ taken: message.taken })
        return
      }
      if (message.type !== 'error') return
      if (message.op === 'merge' || message.op === 'share-all') {
        takeAsk(message.ask, message.op)?.resolve({ code: message.code })
        return
      }
      if (message.op === 'share-done') return
      if (message.op === 'close') {
        closing.current?.({ code: message.code })
        closing.current = null
        return
      }
      if (message.op === 'reopen') {
        reopening.current?.({ code: message.code })
        reopening.current = null
        return
      }
      if (message.op === 'load') {
        if (!loadingNow.current) return
        loadingNow.current = false
        setLoading(false)
      }
      setError({ op: message.op, code: message.code })
    }
    // 스크립트를 못 불러옴·잡히지 않은 예외: 그 Worker는 더 쓰지 않는다(화면을 다시 열면 새로 만든다)
    const onFail = (event: Event) => {
      event.preventDefault()
      loadingNow.current = false
      setLoading(false)
      setError({ op: 'load', code: FAILED })
      settleAll(FAILED)
      settleAsks(FAILED)
    }
    worker.addEventListener('message', onMessage)
    worker.addEventListener('error', onFail)
    worker.addEventListener('messageerror', onFail)
    return () => {
      worker.removeEventListener('message', onMessage)
      worker.removeEventListener('error', onFail)
      worker.removeEventListener('messageerror', onFail)
    }
  }, [worker, settleAll, settleAsks, takeAsk])

  const load = useCallback(
    (ask: SunapAsk) => {
      const mine = ++flow.current
      if (day.current !== ask.day) {
        setView(null)
        // 앞 날의 합치기·[저장] 약속은 풀고, 앞 날 보낼 칸은 쥐지 않는다(같은 날 다시 불러오기면 Worker가 풀어 준다)
        settleAsks(REJECTED)
        setOutbox(null)
      }
      day.current = ask.day
      loadingNow.current = true
      setLoading(true)
      setError(null)
      // 앞 날에 하던 마감·풀기는 Worker가 버린다
      settleAll(REJECTED)
      void Promise.all([
        opened(stream('contact.targets', { kind: 'sunap', from: ask.day, to: ask.day })),
        opened(stream('store.load', { months: [ask.day.slice(0, 7)] })),
      ]).then(([targets, store]) => {
        if (mine !== flow.current) return
        send({ type: 'load', day: ask.day, kinds: ask.kinds, blockDef: ask.blockDef, ptDef: ask.ptDef, targets, store })
      })
    },
    [send, settleAll, settleAsks, stream],
  )

  const edit = useCallback((chart: string, patch: SunapPatch) => send({ type: 'edit', chart, patch }), [send])

  const close = useCallback(
    () =>
      new Promise<SunapClosed | SunapFailure>((resolve) => {
        closing.current?.({ code: REJECTED })
        closing.current = resolve
        send({ type: 'close', now: Date.now() })
      }),
    [send],
  )

  const reopen = useCallback(
    () =>
      new Promise<{ ok: true } | SunapFailure>((resolve) => {
        reopening.current?.({ code: REJECTED })
        reopening.current = resolve
        send({ type: 'reopen' })
      }),
    [send],
  )

  const merge = useCallback(
    (input: SunapMergeInput) =>
      new Promise<{ taken: number } | SunapFailure>((resolve) => {
        const ask = ++lastAsk.current
        asks.current.set(ask, { op: 'merge', resolve })
        send({ type: 'merge', ask, day: input.day, cells: input.cells, closedAt: input.closedAt, fixed: input.fixed })
      }),
    [send],
  )

  const shareAll = useCallback(
    () =>
      new Promise<SunapOutbox | SunapFailure>((resolve) => {
        const ask = ++lastAsk.current
        asks.current.set(ask, { op: 'share-all', resolve })
        send({ type: 'share-all', ask })
      }),
    [send],
  )

  const shareDone = useCallback((doneDay: string, cells: SunapShareCell[]) => send({ type: 'share-done', day: doneDay, cells }), [send])

  return { view, loading, loadedAt, error, load, edit, close, reopen, outbox, merge, shareAll, shareDone }
}

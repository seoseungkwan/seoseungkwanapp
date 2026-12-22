'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import type { PullHook } from '@/components/uispull/PullContext'
import type { InjectionsPlan } from '@/types/patients'
import type { UisLists, UisLocalReply, UisLocalRequest } from '@/workers/patients/uisMessages'
import type { LapsedRead, ReservationsRead } from './useBitList'
import type { ToolReply, ToolRequest } from './usePatientsWorker'

// 의사랑 병원의 환자 명단 셋(spec uis-helper REQ-18115): 이 PC의 의사랑 자료 Worker(uisLocal)를 하나 만들어 도우미 통로를 주고 읽는다.
// 자료를 새로 불러오거나(epoch) 다시 이어지거나 정기 주사 설정을 바꾸면 다시 읽는다. 비트 통로 · 서버는 쓰지 않는다.
// 화면에 오는 것은 줄 수 · 까닭 글 · 번호와 정기 주사 보기 모양이고, 줄은 도구가 filter로 따로 받는다. 저장하는 곳은 도우미의 marks뿐이다(AC-18115.4)

const WORKER_FAILED = 'E-ANALYZE-FAILED'

export type UisReads = { lapsed: LapsedRead; reservations: ReservationsRead; recall: UisLists['recall']; storeCode: string | null }

export type UisListsHook = {
  /** 마지막으로 다 읽은 명단. 다시 읽는 동안 · 잠깐 끊긴 동안에도 남는다. null = 아직 한 번도 못 읽음 */
  reads: UisReads | null
  /** 마지막 읽기가 안 된 번호 */
  code: string | null
  post(message: ToolRequest): void
  listen(listener: (message: ToolReply) => void): () => void
  /** [보냄으로 표시 (N명)] */
  markMany(keys: string[], today: string): void
  /** [다시 불러오기]: 이 PC 자료를 다시 읽는다. 끊겼으면 다시 잇고, Worker가 멈췄으면 새로 만든다 */
  reload(): void
}

export function useUisLists({ today, epoch, link, attach }: PullHook, injections: InjectionsPlan | null): UisListsHook {
  const [worker, setWorker] = useState<Worker | null>(null)
  const [round, setRound] = useState(0)
  const [attempt, setAttempt] = useState(0)
  const [reads, setReads] = useState<UisReads | null>(null)
  const [code, setCode] = useState<string | null>(null)
  const turn = useRef(0)
  const listeners = useRef(new Set<(message: ToolReply) => void>())
  const asked = useRef('')

  useEffect(() => {
    const made = new Worker(new URL('@/workers/patients/uisLocal.worker.ts', import.meta.url), { type: 'module' })
    const onMessage = (event: Event) => {
      const message = (event as MessageEvent<UisLocalReply>).data
      if (message.type === 'uis-use' || message.type === 'uis-codes') return
      if (message.type !== 'uis-lists') {
        for (const listener of [...listeners.current]) listener(message)
        return
      }
      if (message.turn !== turn.current) return
      if (!message.ok) return setCode(message.code)
      const { storeCode, lapsed, reservations, recall } = message
      const read = { today: asked.current, readAt: Date.now() }
      setCode(null)
      setReads({ storeCode, lapsed: { ...read, ...lapsed }, reservations: { ...read, ...reservations }, recall })
    }
    // 오류 글에는 환자 값이 섞일 수 있어 콘솔에 남기지 않고 번호만 보인다
    const onFail = (event: Event) => {
      event.preventDefault()
      setCode(WORKER_FAILED)
    }
    made.addEventListener('message', onMessage)
    made.addEventListener('error', onFail)
    made.addEventListener('messageerror', onFail)
    setWorker(made)
    return () => {
      made.removeEventListener('message', onMessage)
      made.removeEventListener('error', onFail)
      made.removeEventListener('messageerror', onFail)
      made.terminate()
    }
  }, [round])

  useEffect(() => {
    if (worker === null || injections === null || !attach(worker)) return
    asked.current = today
    const message: UisLocalRequest = { type: 'uis-read', turn: ++turn.current, today, injections }
    worker.postMessage(message, [])
  }, [worker, injections, attach, today, epoch, attempt])

  const post = useCallback((message: ToolRequest) => worker?.postMessage(message, []), [worker])
  const listen = useCallback((listener: (message: ToolReply) => void) => {
    listeners.current.add(listener)
    return () => void listeners.current.delete(listener)
  }, [])
  const markMany = useCallback((keys: string[], day: string) => worker?.postMessage({ type: 'mark-many', keys, on: true, today: day } satisfies UisLocalRequest, []), [worker])

  const { state, connect } = link
  const stopped = code === WORKER_FAILED
  const reload = useCallback(() => {
    if (state !== 'ready') connect()
    else if (stopped) setRound((n) => n + 1)
    else setAttempt((n) => n + 1)
  }, [state, connect, stopped])

  return { reads, code, post, listen, markMany, reload }
}

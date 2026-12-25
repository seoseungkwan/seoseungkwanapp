'use client'

import { useEffect, useMemo, useSyncExternalStore } from 'react'
import type { UseBridge } from '@/components/claim/useBridge'
import type { PatientsWorkerHandle } from '../usePatientsWorker'
import { contactShare, contactShareDeps } from './lane'

/** 다른 컴퓨터에서 바뀐 것을 보는 간격 */
const POLL_MS = 20_000
const never = () => () => {}

/**
 * 환자 탭의 컴퓨터끼리 연락 표시 맞추기(specs/account-share REQ-20901). on이 아니면(체험판 · 관리자 보기 중) 아무것도 하지 않는다.
 * ready = 명단이 보이고 도우미 저장도 읽혔다. 그때 한 번 모두 맞추고(다시 불러온 뒤에도), 그 뒤 탭이 보이는 동안 20초마다, 탭으로 돌아오면 바로 맞춘다. 돌려주는 것은 마지막 맞추기가 안 됐는가다
 */
export function useContactShare({ worker, bridge, on, ready }: { worker: PatientsWorkerHandle; bridge: Pick<UseBridge, 'call' | 'stream'>; on: boolean; ready: boolean }): boolean {
  const { call, stream } = bridge
  const share = useMemo(() => (on ? contactShare(worker, contactShareDeps({ call, stream })) : null), [worker, call, stream, on])
  useEffect(() => share?.listen(), [share])
  useEffect(() => {
    if (!share || !ready) return
    share.open()
    const look = () => {
      if (document.visibilityState === 'visible') share.poll()
    }
    const timer = window.setInterval(look, POLL_MS)
    document.addEventListener('visibilitychange', look)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', look)
    }
  }, [share, ready])
  return useSyncExternalStore(share?.subscribe ?? never, share?.failed ?? isOff, isOff)
}

const isOff = () => false

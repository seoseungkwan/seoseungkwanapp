'use client'

import { useEffect, useMemo, useRef } from 'react'
import type { DateRange } from '@/types/dates'
import type { ClaimChannel, ClaimStream } from '../claimLoad'
import type { UseBridge } from '../useBridge'
import { claimShare, shareDeps, type ClaimShare } from './lane'

/** 다른 컴퓨터에서 바뀐 것을 보는 간격(AC-20604.4) */
export const SHARE_POLL_MS = 20_000

/**
 * 청구 화면의 컴퓨터끼리 맞추기(specs/claim-share REQ-20604). on이 아니면(체험판 · 관리자 보기 중) null이고 아무것도 하지 않는다.
 * watch()가 기간을 주는 동안(불러온 결과가 있고 불러오기 · 입력 중이 아님) 탭이 보이면 20초마다, 탭으로 돌아오면 바로 맞춘다. watch가 없으면(늘 연결의 이어 주는 쪽) 저절로 맞추지 않는다
 */
export function useClaimShare({ channel, call, stream, on, watch }: { channel: ClaimChannel; call: UseBridge['call']; stream: ClaimStream; on: boolean; watch?(): DateRange | null }): ClaimShare | null {
  const share = useMemo(() => (on ? claimShare(channel, shareDeps(call, stream)) : null), [channel, call, stream, on])
  const now = useRef(watch)
  now.current = watch
  const watching = watch !== undefined
  useEffect(() => {
    if (!share || !watching) return
    const look = () => {
      const visible = document.visibilityState === 'visible' ? now.current?.() : null
      if (visible) share.poll(visible)
    }
    const timer = window.setInterval(look, SHARE_POLL_MS)
    document.addEventListener('visibilitychange', look)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', look)
    }
  }, [share, watching])
  return share
}

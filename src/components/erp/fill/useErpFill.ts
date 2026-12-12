'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { BridgeError } from '@/lib/bridge/protocol'
import type { ScreenBridge } from '@/lib/bridge/workerSink'
import { jobOf } from '@/lib/erp/job'
import type { ErpList } from '@/types/erp'

// [ERP 열기](AC-11414.2 · AC-11414.3): 누른 때 쪽지를 만들어 erp.open { job }을 한 번 부른다. 통로는 열지 않고 받은 call만 쓴다.
// 쪽지는 이 부름에만 있고 어디에도 적어 두지 않는다. 창을 닫은 뒤 온 답은 버린다

export type ErpFillCall = ScreenBridge['call']
export type FillStage = 'idle' | 'opening' | 'opened'

type Options = { call: ErpFillCall; ready: boolean; list: ErpList; hospital: string }

export function useErpFill({ call, ready, list, hospital }: Options) {
  const [stage, setStage] = useState<FillStage>('idle')
  const [failure, setFailure] = useState<string | null>(null)
  const [wasReady, setWasReady] = useState(ready)
  if (ready !== wasReady) {
    // 끊겼다 다시 이어지면 앞 오류는 버린다
    setWasReady(ready)
    setFailure(null)
  }

  /** 다시 그리기 전에 온 두 번째 누름도 막는다 */
  const busy = useRef(false)
  const alive = useRef(false)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])

  const open = async () => {
    if (!ready || busy.current) return
    busy.current = true
    setFailure(null)
    setStage('opening')
    try {
      await call('erp.open', { job: jobOf(list, hospital, Date.now(), crypto.randomUUID()) })
      if (alive.current) setStage('opened')
    } catch (error) {
      if (!alive.current) return
      setStage('idle')
      setFailure(error instanceof BridgeError ? error.code : 'E-ERP-JOB')
    } finally {
      busy.current = false
    }
  }

  const clear = useCallback(() => setFailure(null), [])

  return { stage, failure, open, clear }
}

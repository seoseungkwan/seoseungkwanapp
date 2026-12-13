'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useReadOnly } from '@/components/shell/viewing'
import type { SamFolderView } from '@/types/sam'
import type { SamClient } from '@/workers/samClient'
import { askHelper, LaneMiss, type AskSam } from './samLane'
import type { NoList } from './view'

// 이 컴퓨터의 청구 파일 목록(specs/sam-check REQ-13007). 열 때 한 번, [다시 찾기]를 누를 때마다 찾는다.
// 관리자가 다른 의원을 보는 중에는 묻지 않는다(이 PC의 파일은 그 의원 것이 아니다)

/** off = 묻지 않는다, miss = 못 찾았으니 파일을 직접 올린다 */
export type SamFolderState = { state: 'off' | 'wait' } | { state: 'ready'; view: SamFolderView } | { state: 'miss'; why: NoList }

export function useSamFolder(client: () => SamClient) {
  const off = useReadOnly()
  const [folder, setFolder] = useState<SamFolderState>({ state: 'wait' })
  const asking = useRef<AbortController | null>(null)
  const latest = useRef(client)
  useEffect(() => {
    latest.current = client
  })

  /** 앞에서 묻던 것은 멈추고 새로 묻는다. 멈춘 물음의 답은 버린다 */
  const ask = useCallback(async <T,>(job: (stream: AskSam) => Promise<T>): Promise<T | null> => {
    asking.current?.abort()
    const mine = (asking.current = new AbortController())
    try {
      const answer = await askHelper(latest.current().handle(), mine.signal, job)
      return mine.signal.aborted ? null : answer
    } catch (error) {
      if (mine.signal.aborted) return null
      if (!(error instanceof LaneMiss)) throw error
      setFolder({ state: 'miss', why: error.why })
      return null
    }
  }, [])

  const find = useCallback(async () => {
    if (off) return
    setFolder({ state: 'wait' })
    try {
      const view = await ask(async (stream) => latest.current().folder(await stream()))
      if (!view) return
      if (view.files.length + view.locked.length > 0) setFolder({ state: 'ready', view })
      else setFolder({ state: 'miss', why: view.found ? 'empty' : 'nofolder' })
    } catch {
      setFolder({ state: 'miss', why: 'error' })
    }
  }, [ask, off])

  useEffect(() => {
    void find()
    return () => asking.current?.abort()
  }, [find])

  return { folder: off ? ({ state: 'off' } as const) : folder, find, ask }
}

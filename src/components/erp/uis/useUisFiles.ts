'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { mergeReads } from '@/lib/erp/uisDay'
import type { ErpUisFile, ErpUisRead } from '@/types/erp'
import type { ErrorCode } from '@/types/errors'
import type { UisKind, UisRefuseCode } from '@/types/uisarang'
import { runErpUis } from '@/workers/runErpUis'
import { UisRunError } from '@/workers/runUisarang'

// 넣은 의사랑 엑셀(specs/erp-tab REQ-11411): 놓거나 고른 파일 → 이 PC 안(Web Worker)에서 읽은 하루 합계 숫자.
// 안 메뉴를 오가도 남고 [코드 설정]의 코드 찾기(uisCodes(reads))도 쓰게 이 훅은 부모가 부른다.
// 파일 이름에는 환자 이름이 들어 있을 수 있다: 받지 않은 파일의 이름만 '무엇을 안 받았나' 줄에 쓰려고 들고 있다가 다음에 넣을 때 지운다.
// 읽은 파일의 이름 · 내용은 남기지 않고, 아무것도 저장하거나 보내지 않는다

/** 이번에 넣은 것 가운데 쓰지 않은 파일 한 줄. code가 null이면 똑같은 엑셀이 한 번 더 들어온 것 */
export type UisReject = { name: string; kind: UisKind | null; code: UisRefuseCode | null }
export type UisFiles = {
  reads: ErpUisRead[]
  /** 읽는 중인 파일 수(읽지 않으면 null) */
  reading: number | null
  rejects: UisReject[]
  /** 묶음째 실패한 번호 */
  code: ErrorCode | null
  /** 마지막으로 숫자를 읽은 때(ms) */
  madeAt: number | null
  take(files: File[]): void
}

type State = Omit<UisFiles, 'take'>
const START: State = { reads: [], reading: null, rejects: [], code: null, madeAt: null }

const rejectOf = (result: ErpUisFile, name: string): UisReject[] =>
  result.status === 'read' ? [] : [{ name, kind: result.kind, code: result.status === 'refused' ? result.code : null }]

export function useUisFiles(): UisFiles {
  const [state, setState] = useState<State>(START)
  const busy = useRef(false)
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])

  const take = useCallback(async (files: File[]) => {
    if (busy.current || files.length === 0) return
    busy.current = true
    setState((before) => ({ ...before, reading: files.length, rejects: [], code: null }))
    try {
      const results = await runErpUis(files)
      if (!alive.current) return
      const fresh = results.flatMap((result) => (result.status === 'read' ? [result.read] : []))
      const rejects = results.flatMap((result, i) => rejectOf(result, files[i].name))
      setState((before) => ({
        reads: mergeReads(before.reads, fresh),
        reading: null,
        rejects,
        code: null,
        madeAt: fresh.length > 0 ? Date.now() : before.madeAt,
      }))
    } catch (error) {
      if (alive.current) setState((before) => ({ ...before, reading: null, code: error instanceof UisRunError ? error.code : 'E-ANALYZE-FAILED' }))
    } finally {
      busy.current = false
    }
  }, [])

  return { ...state, take: (files) => void take(files) }
}

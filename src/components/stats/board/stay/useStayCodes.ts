'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { isErrorCode } from '@/lib/errors'
import type { SavedStayCode, StayCodeKind } from '@/types/db'
import type { ErrorCode } from '@/types/errors'

// 102 환자가 머문 시간 고른 처방 코드 읽기 · 넣기 · 지우기(spec new-stay design.md '화면' — 코드 상태, 저장은 lib/storage/stayCodes.ts).
// 통계 화면이 한 번 들고(StatsScreen) 문맥(context.tsx)으로 카드 부품에 준다. 넣기 · 지우기는 바로 저장하고 늘 다시 읽는다.
// 읽기 실패면 코드 없음(숫자는 코드 없이 센다, AC-10905.5). 저장 실패면 띠는 저장소에 있는 그대로다.
// 볼 · 뺄 목록은 내용이 같으면 같은 값이라, 묻기 손잡이(useMemo)는 코드가 정말 바뀔 때만 바뀐다

/** 저장 함수 셋. 실패는 오류 번호(code)를 가진 값으로 던진다(StayCodeStoreError) */
export type StayCodeStore = {
  read(): Promise<SavedStayCode[]>
  add(kind: StayCodeKind, code: string): Promise<void>
  remove(code: string): Promise<void>
}

export type StayCodesView = {
  state: 'reading' | 'ready' | 'failed'
  view: readonly string[]
  skip: readonly string[]
  error: ErrorCode | null
  busy: boolean
  /** 저장했으면 true(찾기 칸을 비우고 알림을 띄운다). 일하는 중 누름 · 실패는 false */
  add(kind: StayCodeKind, code: string): Promise<boolean>
  remove(code: string): Promise<boolean>
  retry(): void
}

const READ_FAILED: ErrorCode = 'E-STATS-STAY-READ-FAILED'
const SAVE_FAILED: ErrorCode = 'E-STATS-STAY-SAVE-FAILED'
const NO_CODES: readonly SavedStayCode[] = []

const codeOf = (error: unknown, fallback: ErrorCode): ErrorCode => {
  const code = typeof error === 'object' && error !== null && 'code' in error ? error.code : null
  return typeof code === 'string' && isErrorCode(code) ? code : fallback
}

export function useStayCodes(store: StayCodeStore): StayCodesView {
  const [saved, setSaved] = useState<readonly SavedStayCode[]>(NO_CODES)
  const [state, setState] = useState<StayCodesView['state']>('reading')
  const [error, setError] = useState<ErrorCode | null>(null)
  const [busy, setBusy] = useState(false)
  const mounted = useRef(false)
  const working = useRef(false) // 한 번에 한 일만. 일하는 동안 누름은 버린다

  // 일(없으면 읽기만) → 다시 읽기. 일이 실패해도 다시 읽는다(무엇이 저장됐는지 보이려고)
  const run = useCallback(
    async (work: (() => Promise<void>) | null): Promise<boolean> => {
      if (working.current) return false
      working.current = true
      setBusy(true)
      setError(null)
      let failed: ErrorCode | null = null
      let worked = false
      if (work !== null) {
        try {
          await work()
          worked = true
        } catch (problem) {
          failed = codeOf(problem, SAVE_FAILED)
        }
      }
      try {
        const codes = await store.read()
        if (mounted.current) {
          setSaved(codes)
          setState('ready')
        }
      } catch (problem) {
        failed ??= codeOf(problem, READ_FAILED)
        if (mounted.current) {
          setSaved(NO_CODES)
          setState('failed')
        }
      }
      working.current = false
      if (mounted.current) {
        setBusy(false)
        setError(failed)
      }
      return worked
    },
    [store],
  )

  useEffect(() => {
    mounted.current = true
    void run(null)
    return () => {
      mounted.current = false
    }
  }, [run])

  const key = JSON.stringify({
    view: saved.filter((one) => one.kind === 'view').map((one) => one.code),
    skip: saved.filter((one) => one.kind === 'skip').map((one) => one.code),
  })
  const { view, skip } = useMemo(() => JSON.parse(key) as { view: string[]; skip: string[] }, [key])

  const add = useCallback((kind: StayCodeKind, code: string) => run(() => store.add(kind, code)), [run, store])
  const remove = useCallback((code: string) => run(() => store.remove(code)), [run, store])
  const retry = useCallback(() => void run(null), [run])

  return { state, view, skip, error, busy, add, remove, retry }
}

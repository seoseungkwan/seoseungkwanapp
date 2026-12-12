'use client'

import { useEffect, useRef, useState } from 'react'
import { ErpStorageError } from '@/lib/storage/erpSettings'
import type { SettingProblem } from '@/types/erp'
import { errorLine } from './texts'

// 코드 설정 고치는 중인 값 · 바뀜 · [저장](AC-11413.3). 비트 · 의사랑이 함께 쓴다.
// 견주기와 저장은 늘 다듬은 값으로 한다(넣었다 도로 뺀 것 · 이름 앞뒤 빈칸은 바뀜이 아니다)

/** 저장 쪽지가 떠 있는 시간 */
const DONE_MS = 1800

type Options<S> = {
  saved: S
  /** readBitSettings · readUisSettings */
  clean: (raw: unknown) => S
  problemsOf: (settings: S) => SettingProblem[]
  onSave: (next: S) => Promise<void>
  onDirty: (dirty: boolean) => void
  /** 저장이 된 뒤(열린 찾기 닫기) */
  onDone: () => void
}

/** seen = 마지막으로 받은 saved, base = 지금 저장돼 있는 값, draft = 화면에서 고치는 값 */
type State<S> = { seen: string; base: S; draft: S }

export function useDraft<S>({ saved, clean, problemsOf, onSave, onDirty, onDone }: Options<S>) {
  const keyOf = (settings: S) => JSON.stringify(clean(settings))
  const [state, setState] = useState<State<S>>(() => {
    const base = clean(saved)
    return { seen: keyOf(saved), base, draft: base }
  })
  const [checked, setChecked] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState(0)

  // 저장된 값이 새로 왔다(처음 읽기가 끝남 · 저장 뒤 부모가 바꿈). 고치던 것이 있으면 그대로 둔다
  const seen = keyOf(saved)
  if (seen !== state.seen) {
    const base = clean(saved)
    const keep = busy || keyOf(state.draft) !== keyOf(state.base)
    setState({ seen, base, draft: keep && keyOf(state.draft) !== seen ? state.draft : base })
  }

  const { draft } = state
  const dirty = keyOf(draft) !== keyOf(state.base)
  const problems = checked ? problemsOf(clean(draft)) : []

  const dirtyRef = useRef(onDirty)
  useEffect(() => {
    dirtyRef.current = onDirty
  }, [onDirty])
  useEffect(() => dirtyRef.current(dirty), [dirty])

  useEffect(() => {
    if (done === 0) return
    const timer = setTimeout(() => setDone(0), DONE_MS)
    return () => clearTimeout(timer)
  }, [done])

  const change = (next: S) => {
    setState((now) => ({ ...now, draft: next }))
    // 고칠 것을 다 고쳤으면 다음 [저장]까지 다시 묻지 않는다
    if (checked && problemsOf(clean(next)).length === 0) setChecked(false)
  }

  const save = async () => {
    if (busy || !dirty) return
    const next = clean(draft)
    setError(null)
    if (problemsOf(next).length > 0) {
      setChecked(true)
      setAttempt((n) => n + 1)
      return
    }
    setBusy(true)
    try {
      await onSave(next)
    } catch (cause) {
      setError(errorLine(cause instanceof ErpStorageError ? cause.code : 'E-ERP-SETTINGS-SAVE'))
      return
    } finally {
      setBusy(false)
    }
    // 저장하는 동안 또 고친 것은 저장하지 않은 바뀜으로 남는다
    setState((now) => ({ ...now, base: next, draft: keyOf(now.draft) === keyOf(next) ? next : now.draft }))
    setDone((n) => n + 1)
    onDone()
  }

  return {
    draft,
    change,
    dirty,
    problems,
    /** 고칠 것이 있어 저장하지 않은 횟수(늘면 첫 고칠 줄로 간다) */
    attempt,
    busy,
    error,
    done: done > 0,
    save,
  }
}

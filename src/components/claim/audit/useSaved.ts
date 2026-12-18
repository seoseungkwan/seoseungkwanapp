'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { supabaseBrowser } from '@/lib/supabase/browser'
import type { ErrorCode } from '@/types/errors'
import type { SupabaseClient } from '@supabase/supabase-js'

// 실사 대비가 병원마다 한 줄씩 두는 값(서류 · 통보 = usePrep, 더한 볼 것 · 사례 = useOwn). 바꾸면 화면에 바로 보이고 뒤에서 하나씩 저장한다

type Change<T> = (now: T) => T
/** 화면 밖에 두어 다시 그려도 같은 것을 준다 */
export type SavedRow<T> = { read(sb: SupabaseClient): Promise<T>; save(sb: SupabaseClient, change: Change<T>): Promise<T>; failed: ErrorCode }
export type Saved<T> = {
  /** null = 아직 읽는 중이거나 못 읽음(code로 가른다) */
  value: T | null
  code: ErrorCode | null
  /** next는 다른 컴퓨터가 바꾼 값에 다시 적용될 수 있다: 지금 값을 뒤집지 말고 정한 값을 넣는다 */
  change(next: Change<T>): void
  retry(): void
  /** 처음 읽기가 끝난 뒤의 지금 값. 못 읽었으면 null */
  latest(): Promise<T | null>
}

const apply = <T>(now: T, changes: readonly Change<T>[]) => changes.reduce((value, change) => change(value), now)

export function useSaved<T>(row: SavedRow<T>): Saved<T> {
  const [value, setValue] = useState<T | null>(null)
  const [code, setCode] = useState<ErrorCode | null>(null)
  const now = useRef<T | null>(null)
  const loading = useRef<Promise<void> | null>(null)
  /** 아직 저장되지 않은 바꿈. 저장에 실패해도 남아서 [다시 저장]이나 다음 저장이 함께 보낸다 */
  const waiting = useRef<readonly Change<T>[]>([])
  const saving = useRef(false)
  const show = useCallback((next: T | null) => {
    now.current = next
    setValue(next)
  }, [])

  const load = useCallback(() => {
    const run = async () => {
      try {
        show(await row.read(supabaseBrowser()))
        setCode(null)
      } catch {
        setCode(row.failed)
      }
    }
    return (loading.current = run())
  }, [row, show])
  useEffect(() => {
    void load()
  }, [load])

  // 한 번에 하나만 저장한다. 겹치면 먼저 보낸 저장이 늦게 끝나 마지막 값을 덮을 수 있다
  const save = async () => {
    if (saving.current) return
    saving.current = true
    try {
      while (waiting.current.length > 0) {
        const sent = waiting.current
        const saved = await row.save(supabaseBrowser(), (before) => apply(before, sent))
        waiting.current = waiting.current.slice(sent.length)
        show(apply(saved, waiting.current))
        setCode(null)
      }
    } catch {
      setCode(row.failed)
    } finally {
      saving.current = false
    }
  }
  const change = (next: Change<T>) => {
    waiting.current = [...waiting.current, next]
    if (now.current !== null) show(next(now.current))
    void save()
  }
  const latest = async () => {
    await loading.current
    return now.current
  }
  return { value, code, change, retry: () => void (value === null ? load() : save()), latest }
}

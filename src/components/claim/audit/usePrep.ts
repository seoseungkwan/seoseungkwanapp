'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { readAuditPrep, saveAuditPrep } from '@/lib/storage/auditPrep'
import { supabaseBrowser } from '@/lib/supabase/browser'
import type { AuditTab } from '@/types/audit'
import type { AuditPrep } from '@/types/auditPrep'
import type { ErrorCode } from '@/types/errors'

// 서류 · 통보 칸이 함께 쓰는 값(specs/audit-ready REQ-15306 · REQ-15307). 바꾸면 화면에 바로 보이고 뒤에서 하나씩 저장한다

type Change = (now: AuditPrep) => AuditPrep
export type PrepState = {
  /** null = 아직 읽는 중이거나 못 읽음(code로 가른다) */
  prep: AuditPrep | null
  code: ErrorCode | null
  /** next는 다른 컴퓨터가 바꾼 값에 다시 적용될 수 있다: 지금 값을 뒤집지 말고 정한 값을 넣는다 */
  change(next: Change): void
  retry(): void
}
export type DocsTabProps = { prep: PrepState }
export type NoticeTabProps = { prep: PrepState; today: string; go(tab: AuditTab, period?: { from: string; to: string }): void }

const apply = (now: AuditPrep, changes: readonly Change[]) => changes.reduce((value, change) => change(value), now)

export function usePrep(): PrepState {
  const [prep, setPrep] = useState<AuditPrep | null>(null)
  const [code, setCode] = useState<ErrorCode | null>(null)
  /** 아직 저장되지 않은 바꿈. 저장에 실패해도 남아서 [다시 저장]이나 다음 저장이 함께 보낸다 */
  const waiting = useRef<readonly Change[]>([])
  const saving = useRef(false)

  const load = useCallback(async () => {
    try {
      setPrep(await readAuditPrep(supabaseBrowser()))
      setCode(null)
    } catch {
      setCode('E-AUDIT-PREP')
    }
  }, [])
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
        const saved = await saveAuditPrep(supabaseBrowser(), (now) => apply(now, sent))
        waiting.current = waiting.current.slice(sent.length)
        setPrep(apply(saved, waiting.current))
        setCode(null)
      }
    } catch {
      setCode('E-AUDIT-PREP')
    } finally {
      saving.current = false
    }
  }
  const change = (next: Change) => {
    waiting.current = [...waiting.current, next]
    setPrep((now) => now && next(now))
    void save()
  }
  return { prep, code, change, retry: () => void (prep ? save() : load()) }
}

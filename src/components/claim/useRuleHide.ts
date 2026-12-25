'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { readHiddenRules, saveHiddenRules } from '@/lib/storage/claimRuleHide'
import { supabaseBrowser } from '@/lib/supabase/browser'

// 점검 결과에서 안 보는 규칙(specs/claim-easy REQ-15301). 화면 값을 먼저 바꾸고 저장은 차례대로 한다.
// 저장하지 못한 것은 버리지 않고 다음에 바꿀 때 함께 다시 보낸다

type Change = (now: readonly string[]) => readonly string[]
export type RuleHide = {
  hidden: readonly string[]
  /** 저장된 목록을 다 읽었다(못 읽은 것도). 그 앞에는 hidden이 비어 있어 세면 안 된다(specs/claim-morning AC-20705.2) */
  ready: boolean
  /** 마지막 저장이 안 됐다 */
  failed: boolean
  change(apply: Change): void
}

export function useRuleHide(): RuleHide {
  const [hidden, setHidden] = useState<readonly string[]>([])
  const [ready, setReady] = useState(false)
  const [failed, setFailed] = useState(false)
  const waiting = useRef<Change[]>([])
  const saving = useRef(false)
  const touched = useRef(false)

  useEffect(() => {
    let alive = true
    readHiddenRules(supabaseBrowser()).then(
      (list) => {
        if (!alive) return
        if (!touched.current) setHidden(list)
        setReady(true)
      },
      () => alive && setReady(true), // 못 읽으면 모두 보인다. 끄면 저장할 때 다시 읽는다
    )
    return () => {
      alive = false
    }
  }, [])

  const save = useCallback(async () => {
    if (saving.current) return
    saving.current = true
    while (waiting.current.length) {
      const batch = [...waiting.current]
      try {
        const list = await saveHiddenRules(supabaseBrowser(), (now) => batch.reduce((ids, apply) => apply(ids), now))
        waiting.current = waiting.current.slice(batch.length)
        setFailed(false)
        if (!waiting.current.length) setHidden(list)
      } catch {
        setFailed(true)
        break
      }
    }
    saving.current = false
  }, [])

  const change = useCallback(
    (apply: Change) => {
      touched.current = true
      setHidden(apply)
      waiting.current.push(apply)
      void save()
    },
    [save],
  )

  return { hidden, ready, failed, change }
}

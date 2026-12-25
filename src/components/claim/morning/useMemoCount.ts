'use client'

import { useEffect, useRef, useState } from 'react'
import type { CheckedClaim, ClaimChannel, MemoViewAnswer } from '../claimLoad'
import { defaultSelection } from '../memo/InputMode'
import type { MemoCount } from './parts'

/**
 * '메모 넣을 사람'(specs/claim-morning AC-20702.2): 메모 확인의 '입력할 사람'과 같은 셈을 그 Worker에 묻는다. result가 null이면 묻지 않는다.
 * tell = 메모 칸처럼 특정내역 · 상병 설정을 먼저 알린다. settings가 바뀌면 다시 묻는다
 */
export function useMemoCount(channel: ClaimChannel, result: CheckedClaim | null, tell: () => void, settings: unknown): MemoCount {
  const [count, setCount] = useState<{ of: CheckedClaim; memo: MemoCount } | null>(null)
  const tellNow = useRef(tell)
  tellNow.current = tell
  const asked = result && result.view.memoBlocked === null ? result : null
  useEffect(() => {
    if (!asked) return
    let alive = true
    tellNow.current()
    void channel.ask<MemoViewAnswer>({ type: 'memoView', ask: channel.nextAsk(), selection: defaultSelection(asked.visible) }).then((answer) => {
      if (!alive) return
      if (!answer.ok) return setCount({ of: asked, memo: null })
      const { batch, left, extras } = answer.view.targets
      const entered = batch.filter((row) => row.done).length
      const before = left.find((group) => group.reason === 'done')?.rows.length ?? 0
      setCount({ of: asked, memo: { left: batch.length - entered + (extras?.only.length ?? 0), done: entered + before } })
    })
    return () => {
      alive = false
    }
  }, [channel, asked, settings])
  return asked && count?.of === asked ? count.memo : null
}

import { isBlankMemo } from '@/lib/precheck/memoCompare'
import type { LeftReason, MemoScreenView } from '@/types/precheck'

export type MemoHeadline = { kind: 'left'; count: number } | { kind: 'done' } | { kind: 'plain' }

const blockingReasons: readonly LeftReason[] = ['mark', 'manual', 'diff', 'unread', 'held']

/** 날짜·코드로 거른 입력 묶음과 별개로, 불러온 기간 전체의 미완료 메모를 센다. */
export function memoHeadline(view: MemoScreenView | null): MemoHeadline {
  if (!view) return { kind: 'plain' }

  let needed = false
  let count = 0
  for (const row of view.table) {
    if (!row.hasMemo || isBlankMemo(row.text)) continue
    needed = true
    if (!row.done) count++
  }
  if (count > 0) return { kind: 'left', count }
  if (!needed || view.targets.problem !== null) return { kind: 'plain' }
  const blocked = view.targets.left.some(({ reason, rows }) => rows.length > 0 && blockingReasons.includes(reason))
  return blocked ? { kind: 'plain' } : { kind: 'done' }
}

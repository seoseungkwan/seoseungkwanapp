import { isBlankMemo } from '@/lib/precheck/memoCompare'
import type { LeftReason, MemoScreenView } from '@/types/precheck'

export type MemoHeadline = { kind: 'left'; count: number } | { kind: 'done' } | { kind: 'plain' }

const blockingReasons: readonly LeftReason[] = ['mark', 'manual', 'diff', 'unread', 'held']
// inputTargets(AC-018.23)는 날짜·코드에 따라 앞말이 다른 0명 안내도 problem으로 준다.
const noTargetsNotice = '입력할 환자가 없습니다. (완료한 환자와 메모가 없는 환자는 뺍니다)'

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
  const { problem, left } = view.targets
  if (!needed || (problem !== null && !problem.endsWith(noTargetsNotice))) return { kind: 'plain' }
  const blocked = left.some(({ reason, rows }) => rows.length > 0 && blockingReasons.includes(reason))
  return blocked ? { kind: 'plain' } : { kind: 'done' }
}

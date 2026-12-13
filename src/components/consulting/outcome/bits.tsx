'use client'

import { useState, type ReactNode } from 'react'
import { ds } from '@/components/ui/classes'
import { VERDICT_NAMES } from '@/lib/consulting/outcome'
import type { TaskVerdict } from '@/types/consulting'

// 성과관리 안에서 함께 쓰는 작은 것

export const VERDICTS: readonly TaskVerdict[] = ['success', 'partial', 'fail', 'unclear']
const CHIP: Record<TaskVerdict, string> = { success: ds.chip.positive, partial: ds.chip.warning, fail: ds.chip.negative, unclear: ds.chip.neutral }
export const VerdictChip = ({ verdict }: { verdict: TaskVerdict }) => <span className={CHIP[verdict]}>{VERDICT_NAMES[verdict]}</span>

export const LINE = 'border-b border-st-line py-3 first:pt-0 last:border-b-0 last:pb-0'

/** 긴 목록은 앞 몇 줄만 보이고 [더 보기]로 잇는다 */
export function useMore<T>(list: readonly T[], step: number): { shown: readonly T[]; more: ReactNode } {
  const [limit, setLimit] = useState(step)
  const left = list.length - limit
  return {
    shown: list.slice(0, limit),
    more:
      left > 0 ? (
        <button type="button" onClick={() => setLimit((now) => now + step)} className={`mt-3 ${ds.button.secondarySmall}`}>
          {left}개 더 보기
        </button>
      ) : null,
  }
}

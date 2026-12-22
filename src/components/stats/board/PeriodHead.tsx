'use client'

import type { ReactNode } from 'react'
import { ds } from '@/components/ui/classes'
import type { BoardPeriod } from '@/types/statsBoard'
import { compareText, rangeText } from './periods'

// 머리말 오른쪽 세로 칸(ui-mockb AC-17205.1, 시안 B stats() .heading-side): 기간 글(굵게) · 비교 글(흐리게) · 주 단추 [이 기간 불러오기](data-sheen).
// 단추는 지금 기간 줄 단추(AC-10027.7)와 같은 일 — 화면이 같은 함수(onLoad)를 준다. 비트 PC(canLoad)일 때만 있고, 불러오는 동안 `불러오는 중…`으로 막힌다.
// 시안처럼 늘 주 단추(파랑)다 — 이 창에 없는 쪽이 있을 때(AC-12603.4)도 파란 단추 그대로다

export const LOAD = '이 기간 불러오기'
export const LOADING = '불러오는 중…'

type Props = {
  period: BoardPeriod
  canLoad: boolean
  loading?: boolean
  onLoad?: () => void
  /** 비트 단추 자리에 놓을 의사랑 [자료 불러오기](spec uis-helper AC-18112.1) */
  action?: ReactNode
}

export function PeriodHead({ period, canLoad, loading = false, onLoad, action = null }: Props) {
  const compare = period.prev === null ? '' : compareText(period)
  return (
    <>
      {/* 머리말 칸은 문단(p) 없이 쓴다 — 윗글 없는 머리말 시험(AC-17113.3)이 문단 없음으로 본다 */}
      {/* 폰(768px 미만, mobile-ui AC-18703.1): 머리 줄이 세로로 쌓이면 기간 글은 왼쪽 정렬로 줄 폭을 다 쓰고 단추는 꽉 찬 폭 */}
      <span className="flex flex-col items-end gap-0.5 text-right max-md:self-stretch max-md:items-start max-md:text-left">
        <b className="text-body font-semibold text-ink">{rangeText(period.range)}</b>
        {compare === '' ? null : <span className="text-small text-muted">{compare}</span>}
      </span>
      {canLoad && onLoad !== undefined ? (
        <button
          type="button"
          data-sheen=""
          aria-busy={loading ? true : undefined}
          aria-disabled={loading ? true : undefined}
          onClick={() => {
            if (!loading) onLoad()
          }}
          className={`${ds.button.primary} max-md:self-stretch max-md:w-full`}
        >
          {loading ? LOADING : LOAD}
        </button>
      ) : (
        action
      )}
    </>
  )
}

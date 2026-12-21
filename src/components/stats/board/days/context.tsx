'use client'

import { createContext, useContext } from 'react'
import type { StatsInput } from '@/components/stats/view'
import type { BoardGrain } from '@/types/statsBoard'

// 날 줄 문맥(spec stats-restore design.md §0, 본보기 board/stay/context.tsx): StatsScreen이 통계 판을 감쌀 때만 준다.
// 보는 기간 날 줄(input) · 병원 이름 · 날 숫자 저장 차례(revision) · 그래프 칸(graphGrain(period)). 날마다 처방 줄 · 같은 처방 재방문 ·
// 고른 처방 1회는 카드 모델에 넣지 않고 부품 · 덧칸이 이 문맥에서 바로 센다 — 의원 비교 · 컨설팅 · MediAi · 보고 미리 보기 · 받는 HTML은 감싸지 않아 null이다

export type DaysView = { input: StatsInput; hospitalName: string; revision: number; grain: BoardGrain }

export const DaysContext = createContext<DaysView | null>(null)

export function useDaysContext(): DaysView | null {
  return useContext(DaysContext)
}

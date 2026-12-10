'use client'

import { createContext, useContext } from 'react'
import type { StayCodesView } from './useStayCodes'

// 102 환자가 머문 시간 고른 코드 문맥(spec new-stay design.md '화면'): 통계 화면(StatsScreen)이 useStayCodes를 한 번 들고 감싼다.
// 문맥 밖(받는 HTML 보기 등)이면 null — 부품은 코드 띠 없이 숫자만 그린다

export const StayCodesContext = createContext<StayCodesView | null>(null)

export function useStayCodesContext(): StayCodesView | null {
  return useContext(StayCodesContext)
}

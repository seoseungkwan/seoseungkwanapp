'use client'

import { createContext, useContext } from 'react'
import type { UisDoorHook } from './useUisDoor'

// 의사랑 도우미 통로 하나를 대시보드 · 통계 · 환자 · 재고 · ERP 마감이 함께 쓴다(spec uis-helper design.md 7절). 주는 곳은 앱 틀의 UisPullProvider 하나.
// 주는 곳이 없으면(비트 의원 · 체험판 · 다른 의원 보는 중) 꺼진 통로다

export type UisLink = UisDoorHook

const nothing = () => {}
export const OFF_LINK: UisLink = { state: 'off', door: null, version: null, status: null, canAsk: false, connect: nothing, refresh: nothing }
export const UisDoorContext = createContext<UisLink>(OFF_LINK)
export const useUisLink = (): UisLink => useContext(UisDoorContext)

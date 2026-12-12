'use client'

import { createContext, useContext, type ReactNode } from 'react'
import type { MenuPath } from './menu'

// 앱 안 화면이 "데스크 계정인가"를 읽는 자리 (desk-feedback REQ-6306, design.md '④ 데스크 화면').
// AppShell이 desk일 때만 본문을 RoleProvider desk로 감싼다. 감싸지 않으면 거짓 → 원장 화면과 지금 시험은 그대로다.
// 화면 숨김일 뿐이다 — 자료는 서버 RLS가 막는다(ADR-031)
const DeskContext = createContext(false)

export function RoleProvider({ desk, children }: { desk: boolean; children: ReactNode }) {
  return <DeskContext.Provider value={desk}>{children}</DeskContext.Provider>
}

/** 데스크 계정이면 참. RoleProvider 밖에서는 거짓 */
export const useDesk = (): boolean => useContext(DeskContext)

// 앱 안 화면이 "이 계정에게 숨긴 탭"(관리자만 보는 탭, multi-admin)을 읽는 자리(kakao-alimtalk AC-11301.1). AppShell이 hiddenTabs 그대로 본문을 감싼다.
// 환자 탭 도구 줄의 카톡알림과 /kakao의 갈림길이 쓴다. 이것도 화면 숨김일 뿐이다
const NO_TABS: readonly MenuPath[] = []
const HiddenTabsContext = createContext(NO_TABS)

export function HiddenTabsProvider({ hidden, children }: { hidden: readonly MenuPath[]; children: ReactNode }) {
  return <HiddenTabsContext.Provider value={hidden}>{children}</HiddenTabsContext.Provider>
}

/** 이 계정에게 숨긴 탭. 숨김이 없거나 HiddenTabsProvider 밖이면 빈 목록 */
export const useHiddenTabs = (): readonly MenuPath[] => useContext(HiddenTabsContext)

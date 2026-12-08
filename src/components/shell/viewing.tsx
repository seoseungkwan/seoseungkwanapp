'use client'

import { createContext, useContext, type ReactNode } from 'react'

// 읽기만 바탕 (admin-view REQ-8007 AC-8007.1·AC-8007.2, design.md '읽기만 바탕').
// 앱 틀이 관리자가 다른 의원을 보는 중이면 본문을 ViewingProvider로 감싼다(관리자 화면은 viewing={null}로 다시 감싸 읽기만이 아니다).
// 의원 비교는 보기와 상관없이 ReadOnlyArea로 읽기만 구역을 만든다. 화면은 useReadOnly()·<WriteOnly>로 쓰기 단추를 숨긴다.
// 화면 숨김일 뿐이다 — 쓰기는 DB·브라우저 거르기가 막는다(ADR-046). React 문맥뿐이라 환자 줄 구역(components/*/rows)에서도 import한다
// 보는 중 쓰기 구역(memo-book AC-10505.4, ADR-070): ViewWritable 안은 보는 중이어도 읽기만이 아니다(설정 › 병원 문구만 관리자가 그 의원 것을 고쳐 저장).
// ReadOnlyArea(의원 비교)는 그대로 이긴다. 이것도 화면 숨김일 뿐이고 쓰기는 DB 정의자 함수(admin_save_hospital_phrases) · 브라우저 거르기가 막는다

/** 보는 의원 */
export type Viewing = { hospitalId: string; name: string }

const ViewingContext = createContext<Viewing | null>(null)
const ReadOnlyAreaContext = createContext(false)
const ViewWritableContext = createContext(false)

export function ViewingProvider({ viewing, children }: { viewing: Viewing | null; children: ReactNode }) {
  return <ViewingContext.Provider value={viewing}>{children}</ViewingContext.Provider>
}

/** 보기와 상관없이 읽기만 구역(의원 비교) */
export function ReadOnlyArea({ children }: { children: ReactNode }) {
  return <ReadOnlyAreaContext.Provider value>{children}</ReadOnlyAreaContext.Provider>
}

/** 보는 중 쓰기 구역(병원 문구): 그 안은 보는 중이어도 읽기만이 아니다. ReadOnlyArea 안이면 그대로 읽기만이다 */
export function ViewWritable({ children }: { children: ReactNode }) {
  return <ViewWritableContext.Provider value>{children}</ViewWritableContext.Provider>
}

/** 보는 의원. Provider 밖이거나 viewing={null}이면 null */
export function useViewing(): Viewing | null {
  return useContext(ViewingContext)
}

/** 읽기만인가: 보는 중(ViewWritable 밖)이거나 ReadOnlyArea 안이면 참 */
export function useReadOnly(): boolean {
  const viewing = useContext(ViewingContext)
  const area = useContext(ReadOnlyAreaContext)
  const writable = useContext(ViewWritableContext)
  return (viewing !== null && !writable) || area
}

/** 쓰기 단추 자리: 읽기만이면 아무것도, 아니면 children 그대로(감싸는 요소 없음) */
export function WriteOnly({ children }: { children: ReactNode }) {
  return useReadOnly() ? null : children
}

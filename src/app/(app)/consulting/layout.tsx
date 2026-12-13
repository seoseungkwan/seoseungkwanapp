import type { ReactNode } from 'react'
import { ConsultingFrame } from '@/components/consulting/ConsultingFrame'
import { todayInKorea } from '@/lib/analytics/dates'
import { currentMe } from '../currentMe.server'

// 컨설팅 화면 아홉의 틀 (specs/consulting REQ-13201 AC-13201.3): 왼쪽 메뉴와 제목. 앱 틀(탭 띠·로그아웃)은 (app)/layout이 준다.
// 막는 일은 페이지마다 자기 주소로 부르는 문지기가 한다(AC-13201.2) — 레이아웃은 지금 경로를 모르고, 화면을 옮겨도 다시 그려지지 않는다.
// 의원 자료는 틀이 브라우저에서 읽는다 — 넘기는 것은 오늘(한국 날짜) 하나다.
// 관리자가 아니면(보내지기 직전) 틀·메뉴를 그리지 않아 이름도 새지 않는다

export default async function ConsultingLayout({ children }: { children: ReactNode }) {
  // 문지기가 이미 읽은 나(요청 안에서 한 번만 읽는다)
  const { isAdmin, hospital } = await currentMe()
  if (!isAdmin || hospital === null) return children
  return <ConsultingFrame today={todayInKorea()}>{children}</ConsultingFrame>
}

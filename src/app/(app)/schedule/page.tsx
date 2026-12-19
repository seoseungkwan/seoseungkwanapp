import type { Metadata } from 'next'
import { ScheduleScreen } from '@/components/schedule/ScheduleScreen'

// /schedule 일정 (spec schedule REQ-10106·AC-10111.5, design.md 6절 page.tsx). 원장·관리자가 자기 의원 계정으로 자기 팀장 업무 일정을 본다.
// 문지기와 앱 틀은 (app)/layout이 준다 — 데스크는 DeskGate가 막고, 관리자가 다른 의원을 보는 중이면 ViewGate가 /dashboard로 보낸다.
// 화면에 넘기는 값은 없다: 읽기·저장은 브라우저가 RLS로 내 병원 줄만 한다(lib/storage/schedule)

// 화면이 그릴 때의 한국 날짜로 연다 → 빌드 때 미리 그리지 않는다
export const dynamic = 'force-dynamic'

// 브라우저 탭 이름
// 탭 띠 이름과 같은 '내 일정'(specs/tab-tidy AC-16903.2). 화면 안 글('일정 추가' 등)은 그대로다
export const metadata: Metadata = { title: '내 일정' }

export default function SchedulePage() {
  return <ScheduleScreen />
}

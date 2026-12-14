import type { Metadata } from 'next'
import type { ReactNode } from 'react'
import { DemoGate } from '@/components/demo/DemoGate'
import { AppShell } from '@/components/shell/AppShell'
import { todayInKorea } from '@/lib/analytics/dates'
import { DEMO_EMAIL, DEMO_HOSPITAL } from '@/lib/demo/mode'
import { readHiddenDemoTabs } from '@/lib/demo/tabs.server'

// 체험용 화면 나무의 틀(specs/demo REQ-14002, design.md 2절). 로그인 안 한 사람에게 체험 쿠키가 있으면 middleware가 앱 주소를 안에서 /demo/…로 바꿔 그린다
// (주소 글자는 그대로). 진짜 앱 틀((app)/layout)이 승인된 원장(관리자 아님)에게 주는 것과 같은 AppShell을 체험 병원 이름으로 그린다.
// 로그인 우회가 아니다: 세션 · 쿠키 · 병원 줄을 읽지 않고, 진짜 화면과 그 문지기는 이 나무를 모른다. 자료는 브라우저 안 지어낸 것뿐이다(DemoGate가 통로를 바꿔 끼운 뒤에만 그린다).
// hiddenTabs = 주 관리자가 설정 '체험판에 보이는 탭'에서 끈 탭(AC-14009.5) — 서버가 로그인 정보 없이 읽는 것은 이 목록 하나다(tabs.server). 못 읽으면 오류 화면이다(AC-14009.6).
// '관리자만 보는 탭' 설정과는 상관없다(AC-14002.2). 관리자 화면은 middleware가 /dashboard로 보낸다

// 오늘(한국 날짜)까지의 자료를 만들고 탭 목록을 읽는다 → 빌드 때 미리 그리지 않는다
export const dynamic = 'force-dynamic'

// 탭 이름 틀은 (app)/layout과 같다
export const metadata: Metadata = { title: { template: `%s · ${DEMO_HOSPITAL.name}`, default: DEMO_HOSPITAL.name } }

export default async function DemoLayout({ children }: { children: ReactNode }) {
  const hiddenTabs = await readHiddenDemoTabs()
  return (
    <DemoGate today={todayInKorea()}>
      <AppShell hospitalName={DEMO_HOSPITAL.name} email={DEMO_EMAIL} isAdmin={false} desk={false} hiddenTabs={hiddenTabs} viewing={null}>
        {children}
      </AppShell>
    </DemoGate>
  )
}

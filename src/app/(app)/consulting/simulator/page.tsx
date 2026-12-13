import type { Metadata } from 'next'
import { SimulatorScreen } from '@/components/consulting/simulator/SimulatorScreen'
import { todayInKorea } from '@/lib/analytics/dates'
import { guardPage } from '@/lib/auth/guard.server'

// /consulting/simulator 컨설팅 › 경영 시뮬레이터 (spec consulting REQ-13201 AC-13201.3). 관리자만 연다:
// (app)/layout은 지금 경로를 모르고 앱 공통('/dashboard') 판정만 한다 → 그리기 전에 자기 주소로 문지기를 다시 부른다
// (gate.ts가 /admin과 같이 관리자 경로로 본다, AC-13201.2). 왼쪽 메뉴와 제목은 consulting/layout.tsx가 준다.
// 서버는 의원 자료를 읽지 않는다: 화면이 브라우저에서 읽는다(ADR-004). 넘기는 것은 오늘(한국 날짜) 하나다

// 요청의 로그인 세션으로만 그릴 수 있다 → 빌드 때 미리 그리지 않는다
export const dynamic = 'force-dynamic'

// 브라우저 탭 이름 = 왼쪽 메뉴 이름(ConsultingNav는 브라우저 부품이라 여기서 부르지 않고 글자로 적는다, titles.test가 견준다)
export const metadata: Metadata = { title: '경영 시뮬레이터' }

export default async function ConsultingSimulatorPage() {
  await guardPage('/consulting/simulator')
  // 'return <'로 시작한다: 문지기 뒤에서만 그린다(tabFrame.test AC-13201.3)
  return <SimulatorScreen today={todayInKorea()} />
}

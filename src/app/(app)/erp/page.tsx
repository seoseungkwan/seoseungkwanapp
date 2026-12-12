import type { Metadata } from 'next'
import { ErpScreen } from '@/components/erp/ErpScreen'

// /erp ERP 마감 (specs/erp-tab AC-11420.1, design.md 7절). 원장 · 관리자가 자기 의원의 ERP 마감일지 숫자를 만든다.
// 문지기와 앱 틀은 (app)/layout이 준다 — 데스크는 DeskGate가 막고, 관리자가 다른 의원을 보는 중이면 ViewGate가 /dashboard로 보낸다.
// 화면에 넘기는 값은 없다: 숫자는 이 PC에서만 만들고, 서버에는 코드 설정 한 줄만 브라우저가 RLS로 읽고 쓴다(lib/storage/erpSettings)

// 로그인한 요청마다 그린다 → 빌드 때 미리 그리지 않는다
export const dynamic = 'force-dynamic'

// 브라우저 탭 이름
export const metadata: Metadata = { title: 'ERP 마감' }

export default function ErpPage() {
  return <ErpScreen />
}

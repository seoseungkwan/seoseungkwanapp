import type { Metadata } from 'next'
import { CashbookScreen } from '@/components/cashbook/CashbookScreen'

// /cashbook 수입지출 (specs/cashbook AC-13501.1, design.md §1). 원장 · 관리자가 자기 의원에 들어온 돈 · 나간 돈 · 남은 돈과 재료비 비율을 달마다 본다.
// 문지기와 앱 틀은 (app)/layout이 준다 — '관리자만 보는 탭'이면 관리자가 아닌 계정은 TabGate가 /dashboard로 보내고(AC-13501.2), 풀려 있으면 데스크만 DeskGate가 막는다(AC-13501.3). 관리자가 다른 의원을 보는 중이면 ViewGate가 /dashboard로 보낸다(AC-13501.4).
// 화면에 넘기는 값은 없다: 브라우저가 내 병원 줄만 RLS로 읽고 쓴다(lib/storage/cashbook)

// 로그인한 요청마다 그린다 → 빌드 때 미리 그리지 않는다
export const dynamic = 'force-dynamic'

// 브라우저 탭 이름
export const metadata: Metadata = { title: '수입지출' }

export default function CashbookPage() {
  return <CashbookScreen />
}

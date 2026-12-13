import type { Metadata } from 'next'
import { MediaiScreen } from '@/components/mediai/MediaiScreen'
import { currentMe } from '../currentMe.server'

// /mediai MediAi (specs/mediai REQ-13005 · REQ-13006, design.md 7절, ADR-079). 승인된 병원의 원장과 관리자가 연다.
// 문지기와 앱 틀은 (app)/layout이 준다(데스크는 DeskGate, 다른 의원을 보는 중이면 ViewGate가 막는다). 이 페이지는 [메뉴얼 관리]를 보일지와 자기 병원 이름(병원 숫자 묻기, specs/mediai-numbers)만 넘긴다:
// 앱 틀이 같은 요청에서 이미 읽은 문지기 값(currentMe)의 isAdmin이고, 승인된 병원 줄이 있을 때만 참이다. 실제 막기는 DB 함수가 한다

// 요청의 로그인 세션으로만 그릴 수 있다 → 빌드 때 미리 그리지 않는다
export const dynamic = 'force-dynamic'

export const metadata: Metadata = { title: 'MediAi' }

export default async function MediaiPage() {
  const me = await currentMe()
  return <MediaiScreen isAdmin={me.isAdmin && me.hospital?.status === 'approved'} hospitalName={me.hospital?.name ?? null} />
}

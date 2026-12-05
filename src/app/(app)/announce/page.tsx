import type { Metadata } from 'next'
import { AnnounceScreen } from '@/components/announce/AnnounceScreen'
import { currentMe } from '../currentMe.server'

// /announce 공지사항 (spec announce REQ-2755·REQ-2756·REQ-2757, design.md 6절 page.tsx). 원장·관리자가 연다(데스크는 앱 틀 DeskGate가 막는다).
// 문지기와 앱 틀은 (app)/layout이 준다. 이 페이지는 관리자인지 하나만 화면에 넘긴다: 앱 틀이 같은 요청에서 이미 읽은 문지기 값
// (currentMe — 요청마다 한 번, 새 DB 읽기 없음)의 isAdmin이고, 승인된 병원 줄이 있을 때만 참이다(관리자가 아닌 원장·데스크는 거짓).
// 보는 중(admin-view)이면 화면이 useReadOnly()로 [새 공지]·[고치기]·[지우기]·읽은 의원을 숨긴다. 목록·글 읽기(?id=)는 화면이 주소로 고른다.
// 글·파일·읽음은 브라우저 + 정의자 함수·Storage 규칙이 한다(lib/storage/announce). 병원 id는 넘기지 않는다 — 공지사항은 모든 의원이 같은 하나다

// 요청의 로그인 세션으로만 그릴 수 있다 → 빌드 때 미리 그리지 않는다
export const dynamic = 'force-dynamic'

// 브라우저 탭 이름. 글 읽기(?id=)도 같은 쪽이라 같은 이름이다
export const metadata: Metadata = { title: '공지사항' }

export default async function AnnouncePage() {
  const me = await currentMe()
  return <AnnounceScreen isAdmin={me.isAdmin && me.hospital?.status === 'approved'} />
}

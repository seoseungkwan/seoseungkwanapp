import type { Metadata } from 'next'
import { KakaoScreen, type KakaoTab } from '@/components/kakao/KakaoScreen'

// /kakao 카톡알림 (spec kakao-alimtalk REQ-11301, design.md 3-4). 문지기와 앱 틀은 (app)/layout이 준다.
// 병원을 넘기지 않는다: 읽기·저장은 RLS가 내 병원으로 한다. 여기서는 주소 ?s=(안 탭)와 ?p=today(보낸 기록을 오늘로)만 골라 넘긴다(없거나 틀리면 보낼 카톡).
// 데스크가 ?s=tmpl|set으로 오면 화면이 보낼 카톡을 그린다

// 주소로 안 탭을 고른다 → 요청마다 그린다
export const dynamic = 'force-dynamic'

export const metadata: Metadata = { title: '카톡알림' }

const TABS: readonly KakaoTab[] = ['wait', 'log', 'tmpl', 'set']

export default async function KakaoPage({ searchParams }: { searchParams: Promise<{ s?: string | string[]; p?: string | string[] }> }) {
  const { s, p } = await searchParams
  return <KakaoScreen tab={TABS.find((tab) => tab === s) ?? 'wait'} logToday={p === 'today'} />
}

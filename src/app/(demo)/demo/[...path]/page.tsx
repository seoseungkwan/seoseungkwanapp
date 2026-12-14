import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { DEMO_TITLES, isDemoPath, type DemoPath } from '@/components/demo/paths'
import { DemoScreen, type SearchValues } from '@/components/demo/screens'
import { todayInKorea } from '@/lib/analytics/dates'

// 체험용 화면 나무의 모든 화면(specs/demo REQ-14002, design.md 2절): /demo/<앱 주소> → 화면 표(components/demo/screens.tsx)의 같은 화면.
// 서버에서는 주소 · 주소의 값 · 오늘(한국 날짜)만 넘긴다. 세션 · DB를 읽지 않고 어디로도 보내지 않는다 — 표에 없는 주소는 이 나무의 not-found로 끝난다
// (진짜 (app)/[...rest]로 떨어지면 문지기가 /login으로 보내고 체험 쿠키가 다시 데려와 끝없이 돈다)

export const dynamic = 'force-dynamic'

type Params = Promise<{ path: string[] }>

async function pathOf(params: Params): Promise<DemoPath | null> {
  const path = `/${(await params).path.join('/')}`
  return isDemoPath(path) ? path : null
}

// 브라우저 탭 이름: 진짜 페이지의 metadata.title과 같다
export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const path = await pathOf(params)
  return { title: path === null ? '찾는 화면이 없어요' : DEMO_TITLES[path] }
}

export default async function DemoPage({ params, searchParams }: { params: Params; searchParams: Promise<SearchValues> }) {
  const path = await pathOf(params)
  if (path === null) notFound()
  return <DemoScreen path={path} search={await searchParams} today={todayInKorea()} />
}

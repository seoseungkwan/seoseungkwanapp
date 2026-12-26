import type { Metadata } from 'next'
import { ExplainScreen } from '@/components/stats/deep/course/ExplainScreen'
import { currentMe } from '../../currentMe.server'

// /stats/explain 환자분께 보여 드리는 화면(spec dx-course REQ-21804). 문지기 · 앱 틀 · 탭 켜기/끄기는 통계 탭과 같다.
// 숫자는 브라우저(ExplainScreen)가 Supabase(RLS)에서 바로 읽는다

export const dynamic = 'force-dynamic'

export const metadata: Metadata = { title: '우리 의원 경험' }

export default async function ExplainPage({ searchParams }: { searchParams: Promise<{ dx?: string | string[] }> }) {
  const { hospital, desk } = await currentMe()
  if (hospital === null) {
    // 데스크의 막힌 화면은 앱 틀(DeskGate)이 그린다(통계 페이지와 같다)
    if (desk) return null
    throw new Error('승인된 병원 줄이 없어요')
  }
  const { dx } = await searchParams
  return <ExplainScreen hospitalId={hospital.id} hospitalName={hospital.name} code={typeof dx === 'string' ? dx : undefined} />
}

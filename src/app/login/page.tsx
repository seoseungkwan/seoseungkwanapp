import type { Metadata } from 'next'
import { LoginCard } from '@/components/auth/LoginCard'
import { LoginPreview } from '@/components/auth/LoginPreview'

// 브라우저 탭 이름 (ui-90 AC-402.2)
export const metadata: Metadata = { title: '로그인' }

// 로그인(목업 로그인·로그인 실패). 로그인한 사람이 오면 middleware가 /dashboard로 보낸다.
// 시안 B 로그인은 한 바탕에서 미리보기와 두 체험 입구가 나가는 장면을 함께 쓴다.
// ?error=1(구글에서 돌아왔는데 세션을 못 만듦)이면 E-AUTH-CALLBACK 카드. error 값은 '1'인지만 보고 화면에 찍지 않는다
export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string | string[] }> }) {
  const { error } = await searchParams
  return <LoginCard failed={error === '1'} preview={<LoginPreview layout="page" />} />
}

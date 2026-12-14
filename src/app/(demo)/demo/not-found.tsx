import type { Metadata } from 'next'
import { NotFoundScreen } from '@/components/common/NotFoundScreen'

// 체험의 없는 주소 — (app)/not-found와 같은 앱 안 모양(specs/demo AC-14002.1). 밖으로 보내지 않고 체험 앱 틀 안에서 끝낸다

export const metadata: Metadata = { title: '찾는 화면이 없어요' }

export default function DemoNotFound() {
  return <NotFoundScreen where="app" />
}

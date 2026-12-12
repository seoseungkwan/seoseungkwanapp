import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { ComputerWindow } from '@/components/mediai/computer/ComputerWindow'
import { readAdminView } from '@/lib/auth/adminView.server'
import { guardPage } from '@/lib/auth/guard.server'

// /mediai/computer AI 컴퓨터 창 (spec mediai AC-13004.1, design.md 7절, ADR-079). 앱 틀(app) 밖이라 문지기를 스스로 부른다.
// 관리자만 연다: 관리자 판정은 /admin과 같다. 다른 의원을 보는 중에는 DB가 이 창의 일을 모두 거부하므로 대시보드로 보낸다.
// 로컬 AI 주소는 이 경로의 CSP에만 열려 있다(next.config.ts) — 주소로 바로 열어야 하고, 앱 안 링크로 옮겨 오면 막힌다

// 요청의 로그인 세션으로만 그릴 수 있다 → 빌드 때 미리 그리지 않는다
export const dynamic = 'force-dynamic'

export const metadata: Metadata = { title: 'MediAi AI 컴퓨터' }

export default async function ComputerPage() {
  await guardPage('/admin')
  if ((await readAdminView()) !== null) redirect('/dashboard')
  return <ComputerWindow />
}

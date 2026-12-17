import type { Metadata } from 'next'
import { AuditScreen } from '@/components/claim/audit/AuditScreen'

// /claim/audit — 실사 대비(specs/audit-ready REQ-15301). 서류 · 통보 · 사례 칸은 비트 PC가 아니어도 되므로 비트 PC 연결을 여기서 보지 않는다
// (살펴보기를 누를 때 본다). 문지기와 앱 틀은 (app)/layout이 준다. 환자 줄은 이 브라우저 안에서만 읽고 그린다(ADR-090)

export const metadata: Metadata = { title: '실사 대비' }

export default function AuditPage() {
  return <AuditScreen />
}

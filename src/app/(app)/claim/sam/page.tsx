import type { Metadata } from 'next'
import { SamScreen } from '@/components/claim/sam/SamScreen'

// /claim/sam — SAM점검(specs/sam-check REQ-13005). 도우미 · 확장 없이 브라우저만으로 되므로 비트 PC 연결을 보지 않는다.
// 문지기와 앱 틀은 (app)/layout이 준다. 청구 파일은 이 컴퓨터 브라우저 안(Web Worker)에서만 읽는다(ADR-081)

export const metadata: Metadata = { title: 'SAM점검' }

export default function SamPage() {
  return <SamScreen />
}

import type { Metadata } from 'next'
import { PhoneHost } from '@/components/claim/phone/host/PhoneHost'
import { readPhoneHostDoor } from '@/lib/auth/phoneHostDoor.server'

// 폰을 이어 주는 쪽 (specs/phone-always REQ-19702). 비트 PC 도우미가 전용 크롬 자리로 여는 고정 주소 하나이고, 사람이 여는 화면이 아니다.
// 앱 틀(탭 줄 · 저절로 올리기 · 건수 저장 등) 밖에 둔다. 로그인이 없어도 열리지만(gate) 로그인한 원장 계정이 아니면 아무 자료도 읽지 않는다
export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: { absolute: '서승관 · 늘 연결' }, robots: { index: false } }

export default async function PhoneHostPage({ searchParams }: { searchParams: Promise<{ error?: string | string[] }> }) {
  const [door, { error }] = await Promise.all([readPhoneHostDoor(), searchParams])
  return <PhoneHost door={door} failed={error === '1'} />
}

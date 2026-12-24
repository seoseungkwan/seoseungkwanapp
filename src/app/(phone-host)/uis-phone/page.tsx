import type { Metadata } from 'next'
import { UisPhoneHost } from '@/components/erp/uis/phone/UisPhoneHost'
import { readPhoneHostDoor } from '@/lib/auth/phoneHostDoor.server'

// 의사랑 폰을 이어 주는 쪽 (specs/phone-erp-uis REQ-20002). 의사랑 도우미가 전용 브라우저로 여는 고정 주소 하나이고, 사람이 여는 화면이 아니다.
// /phone-host와 같은 취급이다: 앱 틀 밖에 두고, 로그인이 없어도 열리지만(gate) 로그인한 원장 계정이 아니면 아무 자료도 읽지 않는다
export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: { absolute: '서승관 · 늘 연결' }, robots: { index: false } }

export default async function UisPhonePage({ searchParams }: { searchParams: Promise<{ error?: string | string[] }> }) {
  const [door, { error }] = await Promise.all([readPhoneHostDoor('/erp'), searchParams])
  return <UisPhoneHost door={door} failed={error === '1'} />
}

'use client'

import { useRouter } from 'next/navigation'
import { useEffect } from 'react'
import { kakaoToolHref } from '@/components/patients/tools'
import { useDesk } from '@/components/shell/role'
import { KakaoScreen, type KakaoTab } from './KakaoScreen'

// /kakao의 갈림길(spec kakao-alimtalk AC-11301.1 · AC-11301.2). 원장의 카톡알림은 환자 탭 안에 있다 → 옛 주소로 오면 환자 탭의 같은 안 탭으로 바꾼다
// (replace라 뒤로 가기에 옛 주소가 남지 않는다). 그동안은 아무것도 그리지 않아 카톡 자료 읽기 · Worker가 돌지 않는다.
// 환자 탭이 없는 데스크는 여기서 그대로 연다. 환자가 관리자만이면 카톡알림도 함께 숨어 TabGate가 먼저 막는다

export function KakaoGate({ tab, logToday }: { tab: KakaoTab; logToday: boolean }) {
  const router = useRouter()
  const desk = useDesk()
  const href = `${kakaoToolHref(tab)}${logToday ? '&p=today' : ''}`
  useEffect(() => {
    if (!desk) router.replace(href)
  }, [desk, href, router])
  return desk ? <KakaoScreen tab={tab} logToday={logToday} /> : null
}

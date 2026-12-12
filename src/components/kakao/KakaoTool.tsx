'use client'

import type { ReactNode } from 'react'
import { kakaoToolHref } from '@/components/patients/tools'
import { KakaoFrame, KakaoReading, KakaoView, type DrawPanes, type KakaoTab } from './KakaoScreen'
import { useKakaoHelperOn, type KakaoBridge, type KakaoWorkerHandle } from './useKakaoHelper'

// 환자 탭 안의 카톡알림(spec kakao-alimtalk AC-11301.2 · AC-11301.5, design.md 3-7). 화면은 데스크 /kakao와 같은 KakaoView이고, 다른 것은 셋이다:
// 제목이 환자 아래 둘째 제목 · 주소가 /patients?tool=kakao&s= · 통로와 Worker가 환자 탭이 쥔 것(확장은 연결 하나만 받는다 — 여기서 새로 열면 명단이 끊긴다).
// 비트 PC가 아니거나 끊겨도 열린다(휴대폰 칸만 '비트 PC에서 보여요')

type Shared = { link: KakaoBridge; worker: KakaoWorkerHandle }

export function KakaoTool({ tab, logToday = false, link, worker }: Shared & { tab: KakaoTab; logToday?: boolean }) {
  return (
    <KakaoView tab={tab} logToday={logToday} heading="h2" hrefOf={kakaoToolHref} withHelper={(draw) => <SharedHelper link={link} worker={worker} draw={draw} />} />
  )
}

function SharedHelper({ link, worker, draw }: Shared & { draw: DrawPanes }): ReactNode {
  return draw(useKakaoHelperOn(link, worker))
}

/** 환자 Worker가 생기기 전 첫 순간의 틀. 자료는 읽지 않는다(곧 KakaoTool이 읽는다) */
export function KakaoToolOpening() {
  return (
    <KakaoFrame heading="h2">
      <KakaoReading />
    </KakaoFrame>
  )
}

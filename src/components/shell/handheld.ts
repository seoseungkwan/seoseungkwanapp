import { useSyncExternalStore } from 'react'

// 도우미를 깔 수 없는 기기(폰 · 태블릿)인가 (specs/phone-app REQ-19312, design.md 9절). 도우미는 윈도우에만 깔리므로 '윈도우가 아닌 터치 기기'로 안다.
// 폭(usePhone)으로는 모른다: 태블릿과 가로로 돌린 폰은 768px을 넘고, 컴퓨터 창도 좁힐 수 있다. 이름(userAgent)으로도 모른다: 큰 안드로이드 태블릿은 리눅스 PC로,
// 아이패드는 맥으로 답한다(진짜 맥은 손가락 수가 0). 청구 탭 isPhoneScreen(claim/setup/ClaimEntry.tsx)의 둘째 줄과 같은 조건이다

export const isHandheld = () => navigator.maxTouchPoints > 0 && !/^win/i.test(navigator.platform)
// 사는 동안 바뀌지 않는다
const noSubscribe = () => () => {}

/** 서버 · 첫 그림은 기기를 몰라 거짓(PC 글)이다 */
export function useHandheld(): boolean {
  return useSyncExternalStore(noSubscribe, isHandheld, () => false)
}

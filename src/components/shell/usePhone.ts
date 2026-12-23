import { useSyncExternalStore } from 'react'

// 폰 폭(768px 미만)인지 (specs/phone-app design.md 1절 · 6절). 앱 틀의 위 · 아래 메뉴와 대시보드 짜임을 고르는 데만 쓴다 — 그 밖의 폰 모양은 CSS(max-md:)로 한다.
// 서버 · 첫 그림 · matchMedia가 없는 곳은 거짓(위쪽 탭 줄)이라 그림 첫 장이 어긋나지 않는다. 위쪽 탭 줄은 CSS로도 숨어 폰에서 잠깐 비치지 않는다

/** Tailwind max-md:와 같은 글 — 위쪽 탭 줄을 숨기는 CSS와 갈리면 메뉴가 둘 다 사라진다(브라우저 글꼴을 크게 쓰면 48rem ≠ 768px).
 * screen: A4 종이는 768px보다 좁아, 없으면 컴퓨터에서 인쇄할 때 폰 짜임으로 바뀐다 */
const QUERY = 'screen and (width < 48rem)'
const media = () => (typeof window === 'undefined' || typeof window.matchMedia !== 'function' ? null : window.matchMedia(QUERY))

function subscribe(onChange: () => void) {
  const list = media()
  list?.addEventListener?.('change', onChange)
  return () => list?.removeEventListener?.('change', onChange)
}

export function usePhone(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => media()?.matches ?? false,
    () => false,
  )
}

import type { ReactNode } from 'react'
import type { MenuPath } from './menu'

// 폰 아래 메뉴 · 전체 메뉴의 그림 (specs/phone-app REQ-19301, 시안 docs/mockups/phone-app 그대로). 24칸 선 그림, 굵기 1.8, 색은 글자색을 따른다.
// 늘 꾸밈이다(aria-hidden) — 이름은 옆 글자가 읽힌다. 시안에 없던 컨설팅 · 입지 분석 둘만 같은 선으로 더했다

const dots = [6, 12, 18].flatMap((cy) => [6, 12, 18].map((cx) => <circle key={`${cx}-${cy}`} cx={cx} cy={cy} r="1.7" />))
const HOME = <path d="M4 11l8-7 8 7v8a1 1 0 0 1-1 1h-5v-6h-4v6H5a1 1 0 0 1-1-1z" />
const CHART = <path d="M4 20V10M10 20V4M16 20v-7M21 20H3" />
const CALENDAR = (
  <>
    <rect x="3.5" y="5" width="17" height="15" rx="2" />
    <path d="M3.5 10h17M8 3v4M16 3v4" />
  </>
)
const PAPER = <path d="M6 3h9l4 4v14H6zM14 3v5h5M9 13h7M9 17h5" />
const PERSON = (
  <>
    <circle cx="12" cy="8" r="4" />
    <path d="M4 21c1-5 4-7 8-7s7 2 8 7" />
  </>
)
const PEN = <path d="M4 20l1-5L16 4l4 4L9 19z" />
const CHAT = <path d="M4 5h16v11H10l-5 4v-4H4z" />
const BELL = <path d="M6 17V11a6 6 0 0 1 12 0v6l2 2H4zM10 21h4" />

const SHAPES: Record<MenuPath | 'all', ReactNode> = {
  all: <>{dots}</>,
  '/dashboard': HOME,
  '/stats': CHART,
  '/ai-report': <path d="M12 3l2 6 6 3-6 2-2 7-2-7-6-2 6-3z" />,
  '/patients': PERSON,
  '/calendar': CALENDAR,
  '/claim': PAPER,
  '/sunap': <path d="M5 4h13v16H5zM9 4v16M12 9h3M12 13h3" />,
  '/cashbook': <path d="M4 6l4 12 4-12 4 12 4-12M3 11h18" />,
  '/erp': PEN,
  '/worklog': PEN,
  '/schedule': CALENDAR,
  '/mediai': CHAT,
  '/kakao': CHAT,
  '/notices': BELL,
  '/announce': BELL,
  '/staff': PERSON,
  '/inventory': <path d="M12 3l8 4v10l-8 4-8-4V7zM4 7l8 4 8-4M12 11v10" />,
  '/contacts': <path d="M6 3h4l2 5-3 2a12 12 0 0 0 5 5l2-3 5 2v4a2 2 0 0 1-2 2A17 17 0 0 1 4 5a2 2 0 0 1 2-2z" />,
  '/forms': PAPER,
  '/library': <path d="M3 6h6l2 2h10v11H3z" />,
  '/consulting': <path d="M4 20h16M5 15l5-5 3 3 6-7M15 6h4v4" />,
  '/location': (
    <>
      <path d="M12 21c4-5 6-8 6-11a6 6 0 1 0-12 0c0 3 2 6 6 11z" />
      <circle cx="12" cy="10" r="2" />
    </>
  ),
  '/settings': (
    <>
      <circle cx="12" cy="12" r="3.2" />
      <path d="M12 2.8v3M12 18.2v3M2.8 12h3M18.2 12h3M5.5 5.5l2.1 2.1M16.4 16.4l2.1 2.1M5.5 18.5l2.1-2.1M16.4 7.6l2.1-2.1" />
    </>
  ),
}

export function PhoneIcon({ of, size }: { of: MenuPath | 'all'; size: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="shrink-0">
      {SHAPES[of]}
    </svg>
  )
}

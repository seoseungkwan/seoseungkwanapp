// 공지사항 그림 넷 (spec announce design.md 5절). 그림은 승인 시안 docs/mockups/announce/index.html의 ICON.pin·clip·plus·back 그대로다(16 칸).
// 받기·파일 그림은 자료실 그림(components/library/icons)을 그대로 쓴다. 늘 꾸밈이다(aria-hidden).
// 색은 글자색을 따른다(currentColor) → 놓는 자리가 text-* 토큰 클래스로 정한다

type IconProps = { className?: string }

/** '고정' 칩의 압정(12px) */
export function PinIcon({ className }: IconProps) {
  return (
    <svg aria-hidden="true" width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" className={className}>
      <path d="M5.5 1.5h5l-.8 4.6 2.8 2.6v1.3h-9V8.7l2.8-2.6z" />
      <path d="M8 10v4.5" />
    </svg>
  )
}

/** 목록 줄의 붙은 파일 수·[파일 고르기](14px) */
export function ClipIcon({ className }: IconProps) {
  return (
    <svg
      aria-hidden="true"
      width="14"
      height="14"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
    >
      <path d="M13.2 7.6 8.1 12.7a3.4 3.4 0 0 1-4.8-4.8l5.6-5.6a2.2 2.2 0 0 1 3.2 3.2L6.6 11a1.1 1.1 0 0 1-1.6-1.6l4.8-4.8" />
    </svg>
  )
}

/** [새 공지](16px) */
export function PlusIcon({ className }: IconProps) {
  return (
    <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" className={className}>
      <path d="M8 3v10M3 8h10" />
    </svg>
  )
}

/** [목록으로](16px) */
export function BackIcon({ className }: IconProps) {
  return (
    <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" className={className}>
      <path d="M13 8H3M7 4 3 8l4 4" />
    </svg>
  )
}

// 일정 탭 그림 여섯 (spec schedule design.md 6절 icons.tsx). 승인 시안 docs/mockups/schedule/index.html의 ICON.left·right·plus·close·check·tick 그대로다.
// 늘 꾸밈이다(aria-hidden) — 단추 이름은 단추의 글자·aria-label이 말한다. 색은 글자색을 따른다(currentColor)

type IconProps = { className?: string }

/** [‹] 이전(18px) */
export function LeftIcon({ className }: IconProps) {
  return (
    <svg aria-hidden="true" width="18" height="18" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" className={className}>
      <path d="M10 3.5 5.5 8l4.5 4.5" />
    </svg>
  )
}

/** [›] 다음(18px) */
export function RightIcon({ className }: IconProps) {
  return (
    <svg aria-hidden="true" width="18" height="18" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" className={className}>
      <path d="M6 3.5 10.5 8 6 12.5" />
    </svg>
  )
}

/** 더하기(16px) — [일정 추가]·[이날 일정 추가] */
export function PlusIcon({ className }: IconProps) {
  return (
    <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" className={className}>
      <path d="M8 3v10M3 8h10" />
    </svg>
  )
}

/** [닫기](16px) */
export function CloseIcon({ className }: IconProps) {
  return (
    <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" className={className}>
      <path d="M4 4l8 8M12 4l-8 8" />
    </svg>
  )
}

/** 고른 색 단추 안 체크(14px) */
export function CheckIcon({ className }: IconProps) {
  return (
    <svg aria-hidden="true" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2.2" className={className}>
      <path d="m3.5 8.5 3 3 6-6.5" />
    </svg>
  )
}

/** '하루 종일' 체크 칸 표시(16px) */
export function TickIcon({ className }: IconProps) {
  return (
    <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" className={className}>
      <path d="m4 8.5 2.5 2.5 5.5-6" />
    </svg>
  )
}

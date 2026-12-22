import { isValidElement, type CSSProperties, type ReactNode } from 'react'

type PageHeadlineProps = {
  eyebrow?: ReactNode
  children: ReactNode
  size?: 'hero' | 'page' | 'compact'
  aside?: ReactNode
  className?: string
}

// 글자만 모은다(아이콘 같은 빈 요소는 0자). 작은 윗글 타자 단계 수(--chars)를 셈한다
function textOf(node: ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(textOf).join('')
  if (isValidElement<{ children?: ReactNode }>(node)) return textOf(node.props.children)
  return ''
}

// 페이지 머리말 (ui-glow AC-17108 · ui-mockb AC-17201.8, 시안 .headline · .eyebrow): 작은 윗글(한 글자씩 쳐짐, data-type + --chars = 글자 수 + 2, 적어도 4) ·
// 큰 제목(기본 hero = --text-headline — 다른 탭 모두, page = --text-headline-page — 예약 · 내 일정 · MediAi) · 오른쪽 칸(세로로 쌓아 오른쪽 끝). 아래 여백 23px(놓는 자리가 mb-*를 주면 그것).
// compact(청구 세 화면, specs/dx-input AC-18510.3)는 24px 한 줄: 오른쪽 칸과 가운데로 맞추고 아래 여백이 없다
export function PageHeadline({ eyebrow, children, size = 'hero', aside, className = '' }: PageHeadlineProps) {
  const label = typeof eyebrow === 'string' && eyebrow === children ? null : eyebrow
  const headingSize = { hero: 'text-headline', page: 'text-headline-page', compact: 'text-heading-m' }[size]
  const row = size === 'compact' ? 'flex flex-wrap items-center justify-between gap-x-6 gap-y-3' : 'flex flex-wrap items-end justify-between gap-x-6 gap-y-3'
  const margin = size === 'compact' || /(?:^|\s)(?:mb|my|m)-/.test(className) ? '' : 'mb-5.75'
  const chars = { '--chars': Math.max(4, [...textOf(label)].length + 2) } as CSSProperties

  return (
    <div data-rise="0" className={`${row} ${margin} ${className}`}>
      <div className="min-w-0">
        {label ? (
          <p
            data-type=""
            style={chars}
            className="relative mb-2 flex w-fit items-center gap-3 whitespace-nowrap pr-1.5 text-body font-semibold text-accent before:h-0.5 before:w-5.5 before:shrink-0 before:bg-current"
          >
            {label}
          </p>
        ) : null}
        <h1 className={`${headingSize} font-semibold text-ink`}>{children}</h1>
      </div>
      {aside ? <div className="flex min-w-0 flex-col items-end gap-2">{aside}</div> : null}
    </div>
  )
}

export function Accent({ children }: { children: ReactNode }) {
  return <span className="text-accent whitespace-nowrap tabular-nums">{children}</span>
}

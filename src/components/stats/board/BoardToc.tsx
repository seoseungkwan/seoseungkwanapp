'use client'

import { useEffect, useState, type MouseEvent } from 'react'
import { groupDomId } from './GroupBlock'

// 묶음 차례(spec stats-board AC-10002.3, 시안 index.html .toc · @media (max-width: 1279px)).
// 1280px 이상(xl): 왼쪽 200px 칸에 붙어 따라오는 차례(`{탭} 묶음` · 묶음 이름 + 카드 수 · [모두 접기]).
// 1280px 미만: 탭 줄 아래 칩 한 줄(같은 링크가 알약 모양). 누르면 그 묶음 제목으로 간다(주소 #…는 바꾸지 않음).
// 지금 묶음은 화면에 들어온 묶음 제목을 따라간다(IntersectionObserver가 없으면 누른 묶음만)

export type TocGroup = { id: string; name: string; count: number }

const REDUCE_MOTION = '(prefers-reduced-motion: reduce)'
const reducedMotion = () => typeof window.matchMedia === 'function' && window.matchMedia(REDUCE_MOTION).matches
const ID_PREFIX = groupDomId('')

// 칩 줄(기본) ↔ 붙는 차례(xl). 붙는 자리 = 앱 머리줄 102 + 탭 줄 53 + 여백 17 = 172px(시안 .toc top), 보는 중 띠(45px)가 있으면 그만큼 아래
const NAV =
  'mb-4 flex flex-wrap items-center gap-1.5 xl:sticky xl:top-43 xl:mb-0 xl:grid xl:gap-0.5 xl:rounded-st xl:bg-surface xl:px-2 xl:py-3 xl:shadow-st-card xl:group-has-[[data-view-band]]/app:top-54.25'
const HEAD = 'pr-1 text-caption font-semibold text-st-muted xl:px-2.5 xl:pb-1.5'
const LINK =
  'inline-flex h-7.5 items-center gap-2 whitespace-nowrap rounded-full border border-line-strong bg-surface px-3 text-small font-medium text-st-ink-2 no-underline transition hover:bg-st-canvas focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent aria-[current=true]:bg-accent-soft aria-[current=true]:font-semibold aria-[current=true]:text-accent-strong xl:flex xl:h-8.5 xl:justify-between xl:rounded-st-sm xl:border-0 xl:bg-transparent xl:px-2.5'
const COUNT = 'text-caption font-medium text-st-muted'
const FOOT = 'ml-auto xl:mt-1.5 xl:ml-0 xl:border-t xl:border-st-line xl:pt-2'
const FOLD_ALL =
  'inline-flex h-7 cursor-pointer items-center rounded-control px-1 text-small font-medium text-accent underline-offset-3 transition hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent xl:w-full xl:justify-start xl:px-2.5'

type Props = { tabName: string; groups: readonly TocGroup[]; allFolded: boolean; onFoldAll: () => void }

export function BoardToc({ tabName, groups, allFolded, onFoldAll }: Props) {
  const [active, setActive] = useState<string | null>(groups[0]?.id ?? null)

  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return undefined
    const observer = new IntersectionObserver(
      (entries) => {
        const shown = entries.find((entry) => entry.isIntersecting)
        if (shown !== undefined) setActive(shown.target.id.slice(ID_PREFIX.length))
      },
      { rootMargin: '-180px 0px -60% 0px' },
    )
    for (const group of groups) {
      const heading = document.getElementById(groupDomId(group.id))
      if (heading !== null) observer.observe(heading)
    }
    return () => observer.disconnect()
  }, [groups])

  const go = (event: MouseEvent<HTMLAnchorElement>, id: string) => {
    event.preventDefault()
    setActive(id)
    const heading = document.getElementById(groupDomId(id))
    if (heading !== null && typeof heading.scrollIntoView === 'function') {
      heading.scrollIntoView({ block: 'start', behavior: reducedMotion() ? 'auto' : 'smooth' })
    }
  }

  return (
    <nav aria-label={`${tabName} 묶음`} className={NAV}>
      <p className={HEAD}>{tabName} 묶음</p>
      {groups.map((group) => (
        <a
          key={group.id}
          href={`#${groupDomId(group.id)}`}
          aria-current={active === group.id ? 'true' : undefined}
          onClick={(event) => go(event, group.id)}
          className={LINK}
        >
          {group.name} <span className={COUNT}>{group.count}</span>
        </a>
      ))}
      <div className={FOOT}>
        <button type="button" onClick={onFoldAll} className={FOLD_ALL}>
          {allFolded ? '모두 펼치기' : '모두 접기'}
        </button>
      </div>
    </nav>
  )
}

'use client'

import { useEffect, useState, type MouseEvent } from 'react'
import { ds } from '@/components/ui/classes'
import { groupDomId } from './GroupBlock'

// 묶음 차례(spec stats-board AC-10002.3 → ui-mockb AC-17205.2, 시안 B .summary-nav): 요약 줄 오른쪽 한 줄 — `{탭} 묶음` · 묶음 링크(이름 + 카드 수) · 세로 줄 · [모두 접기].
// 옆에 붙어 따라오던 막대는 없앴다(본문 폭이 넓어짐). 누르면 그 묶음 제목으로 간다(주소 #…는 바꾸지 않음).
// 지금 묶음은 화면에 들어온 묶음 제목을 따라간다(IntersectionObserver가 없으면 누른 묶음만)

export type TocGroup = { id: string; name: string; count: number }

const REDUCE_MOTION = '(prefers-reduced-motion: reduce)'
const reducedMotion = () => typeof window.matchMedia === 'function' && window.matchMedia(REDUCE_MOTION).matches
const ID_PREFIX = groupDomId('')

// 시안 B 글 링크(ds.link) 줄: 지금 묶음은 진한 강조 + 밑줄. [모두 접기]는 작은 보조 단추(ds.button.compact)
const NAV = 'flex flex-wrap items-center justify-end gap-x-1.5 gap-y-1'
const HEAD = 'mr-1 text-small text-muted'
const LINK = `${ds.link} aria-[current=true]:text-accent-strong aria-[current=true]:underline`
const COUNT = 'font-medium text-muted'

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
      <span aria-hidden="true" className="mx-1.5 h-4 w-px bg-line-strong" />
      <button type="button" onClick={onFoldAll} className={ds.button.compact}>
        {allFolded ? '모두 펼치기' : '모두 접기'}
      </button>
    </nav>
  )
}

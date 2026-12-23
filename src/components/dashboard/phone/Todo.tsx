'use client'

import Link from 'next/link'
import { createContext, useCallback, useContext, useId, useLayoutEffect, useState, type ReactNode } from 'react'
import { Icon } from '@/components/common/Icon'
import { ds } from '@/components/ui/classes'

// 폰 대시보드 '챙길 것' (specs/phone-app REQ-19307, design.md 6절, 시안 docs/mockups/phone-app 1-dashboard).
// 알림 부품 넷(점검 규칙 · 재고 · 무상 수리 · 고시·공지)이 저마다 읽고, 있을 때만 TodoRow를 그린다. 읽기가 끝나는 때가 달라 목록은 줄이 놓일 때 수를 센다 —
// 하나도 없으면(읽는 중 포함) 제목도 목록도 숨는다

const JoinList = createContext<(() => () => void) | null>(null)

export function TodoList({ children }: { children: ReactNode }) {
  const titleId = useId()
  const [count, setCount] = useState(0)
  const join = useCallback(() => {
    setCount((n) => n + 1)
    return () => setCount((n) => n - 1)
  }, [])
  return (
    <section aria-labelledby={titleId} hidden={count === 0} className="mt-6">
      <h2 id={titleId} className={ds.panelTitle}>
        챙길 것 <span className="ml-0.5 text-lead text-accent tabular-nums">{count}</span>
      </h2>
      <ul className={`mt-2.5 list-none divide-y divide-line ${ds.panel}`}>
        <JoinList value={join}>{children}</JoinList>
      </ul>
    </section>
  )
}

const TONE = { accent: 'bg-accent-soft text-accent', warning: 'bg-warning-soft text-warning' } as const

export type TodoRowProps = { href: string; icon: ReactNode; title: string; desc: string; tone?: keyof typeof TONE; prefetch?: false }

/** 챙길 것 한 줄: 그림 · 제목 · 짧은 설명 · 화살표. 줄 전체가 링크다 */
export function TodoRow({ href, icon, title, desc, tone = 'accent', prefetch }: TodoRowProps) {
  const join = useContext(JoinList)
  useLayoutEffect(() => join?.(), [join])
  return (
    <li>
      <Link
        href={href}
        prefetch={prefetch}
        className="flex min-h-15 items-center gap-3 rounded-card px-3.5 py-2.5 no-underline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent active:bg-hover"
      >
        <span aria-hidden="true" className={`grid size-9 shrink-0 place-items-center rounded-tile ${TONE[tone]}`}>
          {icon}
        </span>
        <span className="min-w-0 flex-1">
          <b className="block text-body font-semibold break-keep wrap-anywhere text-ink">{title}</b> <small className="block truncate text-small text-muted">{desc}</small>
        </span>
        <Icon name="chev" size={16} className="shrink-0 -rotate-90 text-muted" />
      </Link>
    </li>
  )
}

'use client'

import { useId, type ReactNode } from 'react'
import { Icon } from '@/components/common/Icon'
import { ds } from '@/components/ui/classes'

// 폰 대시보드의 접어 둔 줄 (specs/phone-app REQ-19309, design.md 6절, 시안 docs/mockups/phone-app 1-dashboard).
// 처음 펼 때 안을 놓고(그 전에는 그리지도 읽지도 않는다), 그 뒤에는 숨기기만 한다. 펼침 상태는 DataBoard가 쥔다(폭이 바뀌어도 그대로)

// 카드마다의 등장 늦춤(많게는 1초쯤)을 없앤다: 펼치면 바로 보이게. 늦춤이 요소 style이라 !important다
const NO_WAIT = '**:data-rise:[--rise-delay:0ms]!'

export function Folds({ children }: { children: ReactNode }) {
  return <div className={`mt-6 divide-y divide-line ${ds.panel}`}>{children}</div>
}

/** open: undefined = 아직 편 적 없음(안을 놓지 않는다), 거짓 = 접음(숨기기만) */
export type FoldProps = { title: string; hint: string; open: boolean | undefined; onToggle(): void; children: ReactNode }

export function Fold({ title, hint, open, onToggle, children }: FoldProps) {
  const bodyId = useId()
  return (
    <section>
      <h2>
        <button
          type="button"
          aria-expanded={open === true}
          aria-controls={bodyId}
          onClick={onToggle}
          className="flex min-h-12.5 w-full cursor-pointer items-center gap-2 rounded-card px-4 text-left active:bg-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent"
        >
          <span className="min-w-0 flex-1 text-body font-semibold text-ink">{title}</span>{' '}
          <span className="shrink-0 text-small text-muted">{hint}</span>
          <Icon name="chev" size={16} className={`shrink-0 text-muted ${open ? 'rotate-180' : ''}`} />
        </button>
      </h2>
      {/* 안의 카드는 컴퓨터 화면 것 그대로라 한 겹 어두운 바탕 위에 놓는다 */}
      <div id={bodyId} hidden={!open} className={`rounded-card bg-canvas p-2 ${NO_WAIT}`}>
        {open !== undefined && children}
      </div>
    </section>
  )
}

'use client'

import { useId, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react'
import { ds } from '@/components/ui/classes'
import { DirectorReport } from './numbers/DirectorReport'
import { NumbersShow } from './numbers/NumbersShow'
import { EXAMPLE_LABEL, SLIDE_MS } from './numbers/data'

// 로그인 오른쪽 탭 상자 (login-report REQ-13102): [의원 통계](처음) · [원장님 보고 예시]. 탭 모양·키보드는 관리자 화면 안 탭과 같다.
// 두 칸을 모두 붙여 두고 hidden으로 숨긴다 — 보고서를 보고 돌아와도 슬라이드쇼의 지금 장·남은 시간·[멈추기]가 남는다.
// 두 칸 높이가 같아(420px = 장 376 + 아래 줄 44) 탭을 바꿔도 왼쪽 단추와 아래 기능 카드가 움직이지 않는다

const TABS = ['의원 통계', '원장님 보고 예시'] as const
const STATS = 0
const PREVIEW_MS = 6500

const TAB =
  'relative inline-flex h-11 shrink-0 cursor-pointer items-center whitespace-nowrap rounded-control px-3 text-body first:-ml-3 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent'
const TAB_IDLE = `${TAB} font-medium text-ink-2 hover:text-ink`
const TAB_ON = `${TAB} font-semibold text-accent after:absolute after:inset-x-3 after:-bottom-px after:h-0.5 after:bg-accent`
// 굵기가 바뀌어도 탭 폭이 흔들리지 않게 600 글자 폭을 보이지 않는 ::after로 미리 잡는다
const TAB_LABEL = 'inline-flex flex-col items-center after:invisible after:h-0 after:overflow-clip after:font-semibold after:content-[attr(data-label)]'
const PANEL = 'h-105 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent'

export function LoginPreview({ layout }: { layout?: 'compact' | 'page' } = {}) {
  const compact = layout === 'compact'
  const [selected, setSelected] = useState(STATS)
  const tabs = useRef<(HTMLButtonElement | null)[]>([])
  const base = useId()
  const tabId = (i: number) => `${base}-tab-${i}`
  const panelId = (i: number) => `${base}-panel-${i}`

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const last = TABS.length - 1
    const moves: Record<string, number> = { ArrowRight: selected === last ? 0 : selected + 1, ArrowLeft: selected === 0 ? last : selected - 1, Home: 0, End: last }
    const next = moves[e.key]
    if (next === undefined) return
    e.preventDefault()
    setSelected(next)
    tabs.current[next]?.focus()
  }

  return (
    <div
      data-rise="1"
      data-track={compact ? undefined : ''}
      style={compact ? undefined : { '--rise-delay': '240ms' } as CSSProperties}
      className={`relative ${ds.panel} ${compact ? '' : 'px-3.5'}`}
    >
      <div role="tablist" aria-label="미리보기 고르기" onKeyDown={onKeyDown} className={`flex items-center border-b border-line px-4 ${compact ? '' : 'h-14 [&>button]:h-full [&>button]:text-lead'}`}>
        {TABS.map((name, i) => {
          const on = i === selected
          return (
            <button
              key={name}
              ref={(el) => {
                tabs.current[i] = el
              }}
              type="button"
              role="tab"
              id={tabId(i)}
              aria-selected={on}
              aria-controls={panelId(i)}
              tabIndex={on ? 0 : -1}
              onClick={() => setSelected(i)}
              className={on ? TAB_ON : TAB_IDLE}
            >
              <span data-label={name} className={TAB_LABEL}>
                {name}
              </span>
            </button>
          )
        })}
      </div>
      {!compact && <span className={`${ds.chip.accent} absolute top-7 right-[clamp(22px,2.12vw,36px)] -translate-y-1/2`}>{EXAMPLE_LABEL}</span>}
      <div role="tabpanel" id={panelId(STATS)} aria-labelledby={tabId(STATS)} hidden={selected !== STATS} className={PANEL}>
        <NumbersShow
          active={selected === STATS}
          preview={!compact}
          autoMs={compact ? SLIDE_MS : PREVIEW_MS}
          manualMs={layout === 'page' ? PREVIEW_MS : SLIDE_MS}
        />
      </div>
      {/* 안에 누를 것이 없는 칸이라 칸 자체가 초점을 받는다(키보드·화면 읽기로 보고서에 들어간다) */}
      <div role="tabpanel" id={panelId(1)} aria-labelledby={tabId(1)} hidden={selected === STATS} tabIndex={0} className={PANEL}>
        <DirectorReport showLabel={compact} />
      </div>
    </div>
  )
}

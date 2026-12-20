'use client'

import { useRef, type KeyboardEvent, type ReactNode } from 'react'
import { UNDER_HEADER } from '@/components/shell/headerSize'
import { ds } from '@/components/ui/classes'

// 통계 탭 줄 (stats-tabs REQ-9101 · REQ-9108, design.md §2, 시안 docs/mockups/stats-tabs/index.html .stabs).
// 지금 바로가기 띠(StatsToc)와 같은 모양·같은 붙는 자리의 진짜 탭이다. 탭 목록·점은 부르는 쪽(통계 화면)이 정해서 주고,
// 고른 탭도 부르는 쪽 상태다(current · onSelect). 주소(#…)·브라우저 저장소를 쓰지 않는다.
// 순수 규칙 모듈(statsTabs)은 가져오지 않는다 — TabItem 모양이 그 탭 목록과 맞는다

export type TabItem = { id: string; name: string; dot: boolean }
export const tabDomId = (id: string) => `stats-tab-${id}`
export const panelDomId = (id: string) => `stats-panel-${id}`

const LABEL = '통계 나눠 보기'
const DOT_TEXT = '비트에서 불러오면 보이는 칸이 있어요'
const LEGEND_TEXT = '비트에서 불러오면 보이는 칸'

// 탭 줄: 지금 바로가기 띠 nav 클래스 그대로(StatsToc NAV) + 오른쪽 풀이 자리를 위한 줄 배치(flex · 가운데 · 사이 16px).
// 붙는 자리는 앱 머리 묶음 아래(117px · 보는 중 162px — shell/headerSize UNDER_HEADER, 768px 미만 48 + 53 = 101px)
const NAV = `sticky ${UNDER_HEADER} z-9 mt-5 -mx-6 flex items-center gap-4 border-b border-st-line bg-st-canvas px-6 py-2 max-md:top-25.25 max-md:mt-4 max-md:-mx-4 max-md:px-4 max-md:py-1.5`
// 탭 칸: 남은 폭을 다 쓰고 넘치면 이 칸 안에서만 옆으로 밀린다(스크롤 막대 숨김)
const STRIP = 'relative flex min-w-0 flex-1 gap-1 overflow-x-auto [scrollbar-width:none]'
// 탭: 지금 띠 링크와 같은 알약 14px 600 36px. 이름과 점 사이 6px
const TAB =
  'inline-flex h-9 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full border px-4 text-body transition focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent max-md:h-11 max-md:px-3'
const TAB_IDLE = `${TAB} border-transparent font-semibold text-st-ink-2 hover:bg-st-line`
const TAB_CURRENT = `${TAB} ${ds.tone.on}`
// 점(7px): 고른 탭의 옅은 파랑 위에서도 선명한 주황
const DOT = 'size-1.75 shrink-0 rounded-full'
const DOT_IDLE = `${DOT} bg-warning`
const DOT_CURRENT = `${DOT} bg-st-ref`
// 오른쪽 끝 풀이(시안 .dot-legend 12px)
const LEGEND = 'inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap text-caption text-st-muted'

// 키 → 옮겨 갈 탭 차례(끝에서 돈다). 다른 키는 undefined
function nextIndex(key: string, at: number, count: number): number | undefined {
  if (key === 'ArrowRight') return at >= count - 1 ? 0 : at + 1
  if (key === 'ArrowLeft') return at <= 0 ? count - 1 : at - 1
  if (key === 'Home') return 0
  if (key === 'End') return count - 1
  return undefined
}

export function StatsTabBar({ tabs, current, onSelect }: { tabs: readonly TabItem[]; current: string; onSelect(id: string): void }) {
  const anchorRef = useRef<HTMLDivElement>(null)
  const navRef = useRef<HTMLElement>(null)
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([])
  const dotted = tabs.some((tab) => tab.dot)

  // 고름(누름·키, AC-9101.6): 탭 줄이 머리줄 아래 붙을 만큼 내려가 있으면 막 붙는 자리로 올려 새 탭 맨 위가 보이게 한다.
  // 자리표는 nav 위 여백 바깥 위에 있어 여백을 더한다: 자리표 위끝 + 여백 − 붙는 top. 그보다 위면(또는 값을 못 읽으면) 움직이지 않는다
  const select = (id: string) => {
    onSelect(id)
    const anchor = anchorRef.current
    const nav = navRef.current
    if (anchor === null || nav === null) return
    const style = window.getComputedStyle(nav)
    const y = anchor.getBoundingClientRect().top + window.scrollY + parseFloat(style.marginTop) - parseFloat(style.top)
    if (window.scrollY > y) window.scrollTo({ top: y })
  }

  // 자동 고름(AC-9101.3): ← → Home End로 옮기면 바로 고르고 초점도 옮긴다(로빙 tabindex)
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const from = tabRefs.current.findIndex((el) => el === event.target)
    const at = from >= 0 ? from : tabs.findIndex((tab) => tab.id === current)
    const next = nextIndex(event.key, at, tabs.length)
    if (next === undefined) return
    event.preventDefault()
    select(tabs[next]!.id)
    tabRefs.current[next]?.focus()
  }

  return (
    <>
      {/* 자리표(높이 0): 탭 줄의 원래 위끝을 잰다 */}
      <div ref={anchorRef} className="h-0" />
      <nav ref={navRef} aria-label={LABEL} className={NAV}>
        <div role="tablist" aria-label={LABEL} onKeyDown={onKeyDown} className={STRIP}>
          {tabs.map((tab, i) => {
            const on = tab.id === current
            return (
              <button
                key={tab.id}
                ref={(el) => {
                  tabRefs.current[i] = el
                }}
                type="button"
                role="tab"
                id={tabDomId(tab.id)}
                aria-controls={panelDomId(tab.id)}
                aria-selected={on}
                tabIndex={on ? 0 : -1}
                title={tab.dot ? DOT_TEXT : undefined}
                onClick={() => select(tab.id)}
                className={on ? TAB_CURRENT : TAB_IDLE}
              >
                {tab.name}
                {tab.dot && (
                  <>
                    <span aria-hidden="true" className={on ? DOT_CURRENT : DOT_IDLE} />
                    <span className="sr-only">, {DOT_TEXT}</span>
                  </>
                )}
              </button>
            )
          })}
        </div>
        {dotted && (
          <span className={LEGEND}>
            <span aria-hidden="true" className={DOT_IDLE} />
            {LEGEND_TEXT}
          </span>
        )}
      </nav>
    </>
  )
}

// 탭 패널: 고르지 않아도 그린 채 hidden으로 둔다(칸 안 상태가 남는다, design.md '모든 카드를 그려 두고 hidden')
export function StatsTabPanel({ id, current, children }: { id: string; current: string; children: ReactNode }) {
  return (
    <div role="tabpanel" id={panelDomId(id)} aria-labelledby={tabDomId(id)} hidden={id !== current}>
      {children}
    </div>
  )
}

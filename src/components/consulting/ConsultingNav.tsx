'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { Icon, type IconName } from '@/components/common/Icon'
import { isUnder } from '@/components/shell/menu'
import { BADGE_CLASS } from '@/components/shell/NoticeBadge'
import { badgeText } from '@/lib/notices/view'

// 컨설팅 왼쪽 메뉴 (specs/consulting REQ-13201 AC-13201.3, design.md '구조' — 폭 w-48).
// 페이지 이동 링크라 tablist가 아니고 지금 칸에 aria-current="page"를 붙인다. 지금 칸은 주소로 고른다(가장 길게 맞는 칸, StaffNav와 같은 규칙).
// 본문을 내려도 보이게 1024px 이상에서 앱 머리줄(102px) + 여백 24px 아래에 붙는다 — /consulting에는 '보는 중' 띠가 없어(AC-13201.4) 자리를 더 내릴 일이 없다.
// 종이에는 찍히지 않는다(print:hidden · 보고 종이의 data-board-noprint). 폰 전용 모양은 없다.
// badge = 칸 옆 숫자(늦은 일 수 같은 것). ConsultingFrame이 넘긴다 — 0이거나 없으면 그리지 않는다

export type ConsultingPath =
  | '/consulting'
  | '/consulting/analysis'
  | '/consulting/meeting'
  | '/consulting/journey'
  | '/consulting/simulator'
  | '/consulting/benchmark'
  | '/consulting/work'
  | '/consulting/outcome'
  | '/consulting/report'

export type ConsultingPage = { label: string; href: ConsultingPath; icon: IconName }

/** 컨설팅 화면 아홉(메뉴 차례). 페이지의 탭 이름(metadata.title)과 글자가 같다 */
export const CONSULTING_PAGES: readonly [ConsultingPage, ...ConsultingPage[]] = [
  { label: '종합상황실', href: '/consulting', icon: 'monitor' },
  { label: '병원 정밀분석', href: '/consulting/analysis', icon: 'sigma' },
  { label: '원장님 미팅', href: '/consulting/meeting', icon: 'talk' },
  { label: '환자 진료 과정', href: '/consulting/journey', icon: 'user' },
  { label: '경영 시뮬레이터', href: '/consulting/simulator', icon: 'reload' },
  { label: '의원 벤치마킹', href: '/consulting/benchmark', icon: 'server' },
  { label: '업무관리', href: '/consulting/work', icon: 'cal' },
  { label: '성과관리', href: '/consulting/outcome', icon: 'check' },
  { label: 'AI 보고서', href: '/consulting/report', icon: 'doc' },
]

/** 지금 주소의 컨설팅 화면: 그 칸 주소이거나 그 아래 가운데 가장 길게 맞는 칸. 맞는 칸이 없으면 첫 칸(종합상황실) */
export function consultingPageOf(pathname: string | null): ConsultingPage {
  let best = CONSULTING_PAGES[0]
  for (const page of CONSULTING_PAGES) if (pathname !== null && isUnder(pathname, page.href) && page.href.length > best.href.length) best = page
  return best
}

export type ConsultingBadge = Partial<Record<ConsultingPath, number>>

const itemBase =
  'flex h-10 items-center gap-2 rounded-st-sm px-3 text-body no-underline transition focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent'
// 기본: ink-2 500, 올림 흰 칸 + ink
const itemIdle = `${itemBase} font-medium text-ink-2 hover:bg-surface hover:text-ink`
// 지금 칸: 회색 바탕 위 흰 칸 + accent-strong 600
const itemCurrent = `${itemBase} bg-surface font-semibold text-accent-strong`

export function ConsultingNav({ badge = {} }: { badge?: ConsultingBadge }) {
  const current = consultingPageOf(usePathname()).href
  return (
    <nav aria-label="컨설팅 메뉴" data-board-noprint="" className="flex w-48 shrink-0 flex-col gap-1 self-start lg:sticky lg:top-31.5 print:hidden">
      {CONSULTING_PAGES.map(({ label, href, icon }) => {
        const count = badge[href] ?? 0
        const text = badgeText(count)
        return (
          <Link key={href} href={href} aria-current={href === current ? 'page' : undefined} className={href === current ? itemCurrent : itemIdle}>
            <Icon name={icon} className="shrink-0" />
            <span className="min-w-0 flex-1">{label}</span>
            {text !== null && (
              <>
                <span aria-hidden="true" className={BADGE_CLASS}>
                  {text}
                </span>
                <span className="sr-only">{`${count}건`}</span>
              </>
            )}
          </Link>
        )
      })}
    </nav>
  )
}

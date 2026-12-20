'use client'

import { desktopTab } from '@/components/preview/desktopTab'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { Icon, type IconName } from '@/components/common/Icon'
import { isUnder } from '@/components/shell/menu'
import { ds } from '@/components/ui/classes'
import { badgeText } from '@/lib/notices/view'

// 컨설팅 화면 아홉 곳을 잇는 작은 탭(AC-13201.3, AC-17209.1).
// 페이지 이동 링크라 tablist가 아니고 지금 칸에 aria-current="page"를 붙인다. 지금 칸은 주소로 고른다(가장 길게 맞는 칸, StaffNav와 같은 규칙).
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

export function ConsultingNav({ badge = {} }: { badge?: ConsultingBadge }) {
  const current = consultingPageOf(usePathname()).href
  return (
    <nav aria-label="컨설팅 메뉴" data-board-noprint="" className={`${ds.tabs.pill.row} print:hidden`}>
      {CONSULTING_PAGES.map(({ label, href, icon }) => {
        const count = badge[href] ?? 0
        const text = badgeText(count)
        return (
          <Link key={href} href={href} aria-current={href === current ? 'page' : undefined} className={`${desktopTab(href === current)} no-underline`}>
            <Icon name={icon} className="shrink-0" />
            <span className="whitespace-nowrap">{label}</span>
            {text !== null && (
              <>
                <span aria-hidden="true" className={ds.tabs.pill.count}>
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

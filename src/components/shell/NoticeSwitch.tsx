'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useDemo } from '@/components/demo/useDemo'
import { ds } from '@/components/ui/classes'
import { AnnounceBadge } from './AnnounceBadge'
import { ANNOUNCE_TAB, NOTICE_MEMBERS, isUnder } from './menu'
import { NoticeBadge } from './NoticeBadge'
import { useHiddenTabs } from './role'

// 공지 안 메뉴 [고시·공지 | 공지사항] (specs/tab-tidy REQ-16902 AC-16902.4 · AC-16902.5, design.md 4절 · 5절, 시안 docs/mockups/tab-tidy ?s=notice).
// 탭 띠는 두 화면을 '공지' 자리 하나로 잇는다(고시·공지가 보이면 /notices). 이 안 메뉴가 두 화면 사이를 오가는 길이라, 고시·공지 글 목록 · 주간 모음과
// 공지사항 목록의 제목 줄 바로 아래에 놓는다(글 하나 보기에는 놓지 않는다). 둘 다 보일 때만 그리고, 하나만 보이면 탭 띠의 '공지'가 바로 그 화면이라 그리지 않는다.
// 보이는지는 탭 띠와 같은 거르기다: 로그인한 사람에게 공지사항은 늘 보이고(announce AC-2759.2), 체험판은 주 관리자가 끈 탭을 뺀다(specs/demo AC-14009.5).
// 숨김은 앱 틀이 본문에 준 목록(HiddenTabsProvider)이다. 칸 이름 · 주소는 지금 탭 그대로(NOTICE_MEMBERS)이고 칸마다 탭과 같은 숫자(NoticeBadge · AnnounceBadge)를 붙인다.
// 칸 모양은 설정 안 메뉴(SettingsPage)와 같은 시안 B 작은 탭(알약 줄 · 칸 ds.tabs.pill, ui-mockb AC-17208.1)이다 — 다만 숫자가 제 간격(ml-1.5)을 가져
// 알약 칸의 간격(gap-1.75)은 쓰지 않고, 폰 전용 높이(max-md:h-11)는 새 화면에 폰 전용 모양을 만들지 않는 규칙이라 쓰지 않는다. 인쇄에는 나오지 않는다(주간 모음 A4 한 장 그대로)
const subIdle = `${ds.tabs.pill.item.replace(' gap-1.75', '').replace(' max-md:h-11', '')} whitespace-nowrap no-underline`
const subCurrent = `${subIdle.replace(' text-ink-2', '')} ${ds.tabs.pill.on}`

export function NoticeSwitch() {
  const pathname = usePathname() ?? ''
  const hidden = useHiddenTabs()
  const inDemo = useDemo()
  const shown = NOTICE_MEMBERS.filter((item) => (!inDemo && item === ANNOUNCE_TAB) || !hidden.includes(item.path))
  if (shown.length < NOTICE_MEMBERS.length) return null

  return (
    <nav aria-label="공지 안 메뉴" className={`${ds.tabs.pill.row} mt-4 print:hidden`}>
      {shown.map((item) => {
        const current = isUnder(pathname, item.path)
        return (
          <Link key={item.path} href={item.path} aria-current={current ? 'page' : undefined} className={current ? subCurrent : subIdle}>
            {item.label}
            {item === ANNOUNCE_TAB ? <AnnounceBadge /> : <NoticeBadge />}
          </Link>
        )
      })}
    </nav>
  )
}

'use client'

import { badgeLabel, badgeText } from '@/lib/notices/view'
import { useAnnounceUnread } from './AnnounceBadge'
import { BADGE_CLASS, useNoticeUnread } from './NoticeBadge'

// 탭 띠 '공지' 자리 옆 합 숫자 (specs/tab-tidy REQ-16902 AC-16902.3, design.md 3절, 시안 docs/mockups/tab-tidy ?s=notice '숫자 4 = 고시·공지 3 + 공지사항 1').
// 숨김이 아닌 쪽의 수만 더한다: 고시·공지(notices) — 안 읽은 관련 글 수(useNoticeUnread, NoticeBadge와 같은 읽기 · 다시 읽기), 공지사항(announce) — 안 읽은 공지 수(useAnnounceUnread, AnnounceBadge와 같은 announceLive).
// 고시·공지가 숨김이면 그 수를 읽지 않는다(지금처럼). 둘 다 모르거나 합이 0이면 아무것도 그리지 않는다. 모양은 BADGE_CLASS, 글자는 badgeText(100 이상 99+).
// 보이는 숫자는 화면 읽기에서 숨기고, 화면 읽기에는 쪽마다 지금 배지 글('안 읽은 관련 글 N건' · '안 읽은 공지 N개')을 ', '로 잇는다 — 지금 배지처럼 0 · 모름인 쪽은 글이 없다
// 폰(768px 미만)에서는 [전체] 칸과 전체 메뉴의 '공지'가 같은 합을 쓴다(specs/phone-app AC-19302.4, PhoneBar) — 읽기는 useNoticeSum 한 번이다
export type NoticeSum = { text: string; label: string }

export function useNoticeSum({ notices, announce }: { notices: boolean; announce: boolean }): NoticeSum | null {
  const noticeCount = useNoticeUnread(notices)
  const announceCount = useAnnounceUnread()
  const parts: { n: number; label: string }[] = []
  if (noticeCount !== null && noticeCount > 0) parts.push({ n: noticeCount, label: badgeLabel(noticeCount) })
  if (announce && announceCount !== null && announceCount > 0) parts.push({ n: announceCount, label: `안 읽은 공지 ${announceCount}개` })
  const text = badgeText(parts.reduce((sum, part) => sum + part.n, 0))
  return text === null ? null : { text, label: parts.map((part) => part.label).join(', ') }
}

export function SumBadge({ sum, className }: { sum: NoticeSum; className?: string }) {
  return (
    <>
      <span aria-hidden="true" className={className === undefined ? BADGE_CLASS : `${BADGE_CLASS} ${className}`}>
        {sum.text}
      </span>
      <span className="sr-only">{sum.label}</span>
    </>
  )
}

export function NoticeSumBadge({ notices, announce }: { notices: boolean; announce: boolean }) {
  const sum = useNoticeSum({ notices, announce })
  return sum === null ? null : <SumBadge sum={sum} />
}

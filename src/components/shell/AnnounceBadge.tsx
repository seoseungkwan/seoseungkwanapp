'use client'

import { useSyncExternalStore } from 'react'
import { announceLive } from '@/lib/announce/live'
import { badgeText } from '@/lib/notices/view'
import { BADGE_CLASS } from './NoticeBadge'

// 탭 띠 '공지사항' 옆 안 읽은 공지 수 (specs/announce REQ-2759 AC-2759.3, design.md 7절, 시안 ?s=tabs .badge).
// 수는 앱 상태 announceLive(lib/announce/live)의 안 읽은 공지 id 수다 — 값은 켜 둔 동안 확인(AnnounceLive)이 넣고, 이 부품은 듣기만 한다(서버를 부르지 않는다).
// 0·모름(null — 아직 확인 전·확인 실패)이면 아무것도 그리지 않는다. 서버 그림에는 숫자가 없다(서버는 안 읽은 수를 모른다).
// 모양은 고시·공지 숫자(NoticeBadge)의 BADGE_CLASS 그대로, 보이는 숫자(100 이상은 99+)는 화면 읽기에서 숨기고 화면 읽기에는 실제 수 글을 따로 준다.
// 탭 띠의 '공지' 자리는 이 수(useAnnounceUnread)를 합 숫자(NoticeSumBadge)에 더하고, 이 부품은 공지 안 메뉴의 공지사항 칸에 놓는다(specs/tab-tidy) — 데스크 탭 띠에는 공지 자리도 이 부품도 없다

/** 지금 안 읽은 수(모름이면 null). 숫자라 바뀌기 전에는 같은 값이다 */
const countNow = (): number | null => announceLive.get()?.length ?? null
const countOnServer = (): number | null => null

/** 안 읽은 공지 수(모름이면 null). announceLive만 듣는다 — 탭 띠 '공지' 자리의 합 숫자(NoticeSumBadge)도 이 훅을 쓴다(specs/tab-tidy AC-16902.3) */
export function useAnnounceUnread(): number | null {
  return useSyncExternalStore(announceLive.subscribe, countNow, countOnServer)
}

export function AnnounceBadge() {
  const count = useAnnounceUnread()
  const text = count === null ? null : badgeText(count)
  if (count === null || text === null) return null
  return (
    <>
      <span aria-hidden="true" className={BADGE_CLASS}>
        {text}
      </span>
      <span className="sr-only">{`안 읽은 공지 ${count}개`}</span>
    </>
  )
}

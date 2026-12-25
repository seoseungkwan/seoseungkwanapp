'use client'

import { useCallback, useEffect, useState, useSyncExternalStore } from 'react'
import { useDemo } from '@/components/demo/useDemo'
import { BADGE_CLASS } from '@/components/shell/NoticeBadge'
import { todayInKorea } from '@/lib/analytics/dates'
import { badgeText } from '@/lib/notices/view'
import { supabaseBrowser } from '@/lib/supabase/browser'
import { fixCount, readMemo, subscribeMemo } from './memo'

// 탭 줄의 '청구' 옆 고칠 환자 수(specs/claim-morning REQ-20705). 이 브라우저의 기록(memo)에 적힌 수만 읽고 서버에는 묻지 않는다

/** 날이 바뀌면 숫자가 없어져야 해서 다시 보는 간격 */
const LOOK_MS = 60_000
const none = () => 0

export function ClaimFixBadge() {
  const demo = useDemo()
  const [user, setUser] = useState<string | null>(null)
  useEffect(() => {
    if (demo) return
    let alive = true
    void Promise.resolve()
      .then(() => supabaseBrowser().auth.getSession())
      .then(
        ({ data }) => {
          if (alive) setUser(data.session?.user.id ?? null)
        },
        () => {}, // 누구인지 모르면 숫자가 없다
      )
    return () => {
      alive = false
    }
  }, [demo])

  const subscribe = useCallback((changed: () => void) => {
    const leave = subscribeMemo(changed)
    const timer = window.setInterval(changed, LOOK_MS)
    return () => {
      leave()
      window.clearInterval(timer)
    }
  }, [])
  const count = useSyncExternalStore(subscribe, () => (user === null ? 0 : fixCount(readMemo(user), todayInKorea())), none)
  if (count === 0) return null
  return (
    <>
      <span aria-hidden="true" className={BADGE_CLASS}>
        {badgeText(count)}
      </span>
      <span className="sr-only">고칠 환자 {count.toLocaleString('ko-KR')}명</span>
    </>
  )
}

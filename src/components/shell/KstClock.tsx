'use client'

import { useEffect, useState } from 'react'
import { Icon } from '@/components/common/Icon'
import { kstClock } from './kstNow'

const MINUTE = 60_000
// 분 단위로 자른 순간. <time dateTime>과 화면 글자가 같은 분을 가리킨다
const thisMinute = () => new Date(Math.floor(Date.now() / MINUTE) * MINUTE)

// 위쪽 띠 오른쪽 한국 시각 (AC-008.6). 서버·브라우저 모두 kstNow를 그리고, 분이 바뀔 때마다 새로 그린다.
// 서버와 브라우저가 분 경계에서 다를 수 있어 이 <time> 하나만 suppressHydrationWarning(design.md '한국 시각').
// suppressHydrationWarning이면 React는 서버 글자를 그대로 두고 고치지 않는다 → 붙은 뒤 <time>을 새로 만들어(key) 브라우저 시각을 바로 보인다.
// small muted 글자(AC-218.1). 폰(768px 미만)에서는 숨긴다(AC-008.7).
// 시안 B(ui-mockb AC-17202.4, 시안 .profile .row.sub): 앞에 시계 그림 15px(꾸밈) · 사이 10px, 글은 kstClock('… (금)　19:12 (한국 시간)')
export function KstClock() {
  const [now, setNow] = useState(thisMinute)
  const [mounted, setMounted] = useState(false)

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>
    // 다음 분 경계에 맞춰 다시 그린다(1분마다 setInterval이면 최대 59초 늦다)
    const schedule = () => {
      timer = setTimeout(() => {
        setNow(thisMinute())
        schedule()
      }, MINUTE - (Date.now() % MINUTE))
    }
    // 서버가 그린 값이 늦었을 수 있다 → 브라우저 시각으로 한 번 맞추고, <time>을 새로 만들어 화면 글자도 바꾼다
    setNow(thisMinute())
    setMounted(true)
    schedule()
    // 앱 화면을 떠나면 타이머를 푼다
    return () => clearTimeout(timer)
  }, [])

  return (
    <span className="flex items-center gap-2.5 whitespace-nowrap text-small text-muted max-md:hidden">
      <Icon name="clock" size={15} className="shrink-0" />
      <time key={mounted ? 'browser' : 'server'} dateTime={now.toISOString()} suppressHydrationWarning>
        {kstClock(now)}
      </time>
    </span>
  )
}

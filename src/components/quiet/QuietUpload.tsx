'use client'

import { useEffect, useRef } from 'react'
import { runQuiet } from './quietRun'

// 조용한 쪽의 자리 (specs/quiet-upload AC-18205.2·AC-18205.3). 아무것도 그리지 않고, 한 번 돌고 나면 스스로 창을 닫는다.
// 도우미가 켠 전용 브라우저는 창이 닫히면 끝난다. 사람이 직접 연 탭은 크롬이 닫지 않을 수 있다(그대로 빈 쪽)
/** 진료 시간에 도우미가 자주 여는 주소의 꼬리(AC-18208.4). 이 글자 그대로일 때만 오늘 줄만 올린다 */
const ONLY_TODAY = '?only=today'

export function QuietUpload(): null {
  const started = useRef(false)
  useEffect(() => {
    if (started.current) return
    started.current = true
    void runQuiet({ onlyToday: window.location.search === ONLY_TODAY }).finally(() => window.close())
  }, [])
  return null
}

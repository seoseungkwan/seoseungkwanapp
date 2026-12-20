'use client'

import { useEffect, useLayoutEffect, useState, type ReactNode } from 'react'

// 앱 틀 뿌리 (ui-mockb REQ-17202 AC-17202.9, design.md §5 로그인 '들어가는 장면', 시안 render(initial) · header.cue).
// 로그인이 막 들어옴 표시(sessionStorage nmedi-enter = '1')를 남기고 앱으로 오면, 첫 그림 전에 그 표시를 읽어 지우고 뿌리에 data-enter를 한 번 단다 →
// globals.css가 그 아래 머리 띠 떨어짐(data-app-header) · 탭 줄 들어옴(data-tabbar) · 탭 차례 등장(data-tab, --i) · 밑줄 늘어남(data-runner)을
// 움직임을 켠 기기에서만 한다(맨 위 띠 채움은 그 띠가 처음 그려질 때 늘 한다). 움직임이 끝나면(1.5초) 뗀다 — 다시 그려진 탭이 되풀이하지 않게.
// 표시가 없으면(새로 고침 · 다른 화면에서 옴) 아무것도 하지 않는다. 저장소는 이 표시 하나만 읽고 지운다(저장소를 못 쓰는 창이면 그냥 지나간다)

/** 로그인이 남기는 막 들어옴 표시 열쇠(값 '1') */
export const ENTER_KEY = 'nmedi-enter'
/** data-enter를 떼는 때: 가장 늦은 탭 등장(80ms + 차례 × 37ms + 470ms)보다 넉넉히 */
const ENTER_MS = 1500

/** 막 들어옴 표시를 읽고 지운다. 있었으면 참 */
function takeEnterMark(): boolean {
  try {
    if (sessionStorage.getItem(ENTER_KEY) !== '1') return false
    sessionStorage.removeItem(ENTER_KEY)
    return true
  } catch {
    return false
  }
}

export function ShellRoot({ className, children }: { className: string; children: ReactNode }) {
  const [enter, setEnter] = useState(false)

  // 그리기 전에 읽는다: 머리 띠 · 탭이 제자리에 한 번 보였다가 움직이지 않게.
  // 뿌리 레이아웃의 막 들어옴 덮개(<html data-arriving>, motion-smooth AC-17401.4)도 이때 뗀다 → 머리 · 탭이 들어오는 동안 240ms에 걷힌다(표시가 없어도 뗀다)
  useLayoutEffect(() => {
    if (takeEnterMark()) setEnter(true)
    document.documentElement.removeAttribute('data-arriving')
  }, [])

  useEffect(() => {
    if (!enter) return
    const timer = setTimeout(() => setEnter(false), ENTER_MS)
    return () => clearTimeout(timer)
  }, [enter])

  return (
    <div data-enter={enter ? '' : undefined} className={className}>
      {children}
    </div>
  )
}

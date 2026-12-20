'use client'

import { usePathname } from 'next/navigation'
import { useLayoutEffect, useRef, type ReactNode } from 'react'
import { useDemo } from '@/components/demo/useDemo'
import { currentMenuLabel, type MenuLabel, type MenuPath } from './menu'
import { VIEW_SHIFT, barSlots } from './tabSlots'

// 본문 무대 (ui-mockb REQ-17202 AC-17202.8, 시안 changeView · render의 depart · arrive, design.md §8 '나감은 옮기기를 기다리지 않는다').
// 본문 안쪽 감싸개([data-view-stage])다. 다른 탭(지금 탭 이름이 바뀜)으로 옮겨 새 화면이 그려지면, 그리기 전에 나감 표시(data-depart, TabBar가 누를 때 단다)를 떼고
// --shift = 새 칸이 앞이면 -90px · 뒤면 90px(탭 차례 — 맨 위 띠와 같은 tabSlots 차례)로 data-arrive를 다시 단다 → globals.css가 그쪽 90px에서 들여보낸다(490ms, 움직임을 켠 기기만).
// 처음 그릴 때와 같은 탭 안 주소 바뀜(고시·공지 → 그 주)에는 들어옴이 없다. 옮기기를 늦추지 않는다(타이머 없음 — 시작 · 끝은 CSS)
export function ViewStage({
  desk = false,
  isAdmin = false,
  hidden = [],
  className,
  children,
}: {
  desk?: boolean
  isAdmin?: boolean
  /** 탭 줄과 같은 숨긴 탭(보는 중 숨김 포함) */
  hidden?: readonly MenuPath[]
  className: string
  children: ReactNode
}) {
  const pathname = usePathname()
  const inDemo = useDemo()
  const label = currentMenuLabel(pathname)
  const stageRef = useRef<HTMLDivElement>(null)
  // 앞서 그린 화면의 탭 이름(처음 그리기 전에는 없음)
  const last = useRef<{ label: MenuLabel | null } | null>(null)

  useLayoutEffect(() => {
    const prev = last.current
    last.current = { label }
    const stage = stageRef.current
    if (prev === null || stage === null) return
    stage.removeAttribute('data-depart')
    if (prev.label === label) return
    const { orderOf } = barSlots({ desk, isAdmin, hidden, inDemo })
    stage.style.setProperty('--shift', orderOf(label) < orderOf(prev.label) ? `-${VIEW_SHIFT}` : VIEW_SHIFT)
    // 같은 표시를 다시 달아도 움직임이 다시 돌게: 떼고 · 자리를 셈하게 하고 · 단다
    stage.removeAttribute('data-arrive')
    void stage.offsetWidth
    stage.setAttribute('data-arrive', '')
  }, [label, desk, isAdmin, hidden, inDemo])

  return (
    <div ref={stageRef} data-view-stage="" className={className}>
      {children}
    </div>
  )
}

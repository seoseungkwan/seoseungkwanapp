'use client'

import Link from 'next/link'
import { useEffect, useRef } from 'react'
import { Icon, type IconName } from '@/components/common/Icon'
import { ds } from '@/components/ui/classes'

// 도구 단추 줄(AC-610.2, UI_GUIDE '도구 단추 줄', 목업 .tools·.tool). 링크 목록이고 고른 것에 aria-current="page"가 붙는다(색만으로 보이지 않는다).
// 모양은 시안 B 작은 탭(ui-mockb AC-17208.1, ds.tabs.pill): 34px 알약 · 줄 아래 line-strong 선, 고른 것 accent-soft + 강조
// 기능 폴더에 둔다(규칙 C6). 나중에 다른 탭과 공용으로 모을 수 있게 props는 일반 모양이다
const TOOL_OFF = `${ds.tabs.pill.item} shrink-0 whitespace-nowrap no-underline`
// 고른 것: 알약 글자색(ink-2) · 올림 바탕은 빼고 켜짐 색만(같은 속성 class 둘이면 글자 차례로 뒤 것이 이겨서, 통계 탭 줄과 같다)
const TOOL_ON = `${TOOL_OFF.replace(' text-ink-2', '').replace(' hover:bg-field', '')} ${ds.tabs.pill.on}`
/** 줄을 밀 때 고른 단추 옆에 남기는 여백(휴대폰 본문 좌우 여백 px-4와 같다) */
const EDGE = 16

export function ToolRow<T extends string>({
  label,
  items,
  current,
}: {
  /** nav 이름 */
  label: string
  items: readonly { id: T; label: string; href: string; icon?: IconName }[]
  current: T
}) {
  const navRef = useRef<HTMLElement>(null)

  // 휴대폰에서 줄이 옆으로 밀리면 고른 단추가 보이게 줄만 민다(AC-2802.1). 쪽 전체는 움직이지 않는다
  useEffect(() => {
    const nav = navRef.current
    const on = nav?.querySelector<HTMLElement>('[aria-current="page"]')
    if (!nav || !on) return
    const row = nav.getBoundingClientRect()
    const item = on.getBoundingClientRect()
    if (item.left < row.left) nav.scrollLeft += item.left - row.left - EDGE
    else if (item.right > row.right) nav.scrollLeft += item.right - row.right + EDGE
  }, [current])

  return (
    // 좁은 PC(1024)에서는 일곱 단추가 다음 줄로 접힌다. 휴대폰: 접지 않고 본문 좌우 여백까지 옆으로 밀린다. 위 2px은 초점 고리가 잘리지 않게
    <nav ref={navRef} aria-label={label} className={`${ds.tabs.pill.row} max-md:-mx-4 max-md:flex-nowrap max-md:overflow-x-auto max-md:px-4 max-md:pt-0.5 max-md:[scrollbar-width:none]`}>
      {items.map((item) => {
        const on = item.id === current
        return (
          <Link key={item.id} href={item.href} aria-current={on ? 'page' : undefined} className={on ? TOOL_ON : TOOL_OFF}>
            {item.icon && <Icon name={item.icon} className={on ? 'text-accent' : 'text-muted'} />}
            {item.label}
          </Link>
        )
      })}
    </nav>
  )
}

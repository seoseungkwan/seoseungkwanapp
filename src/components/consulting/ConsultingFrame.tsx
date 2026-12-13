'use client'

import { usePathname } from 'next/navigation'
import type { ReactNode } from 'react'
import { ConsultingNav, consultingPageOf } from './ConsultingNav'

// 컨설팅 화면 틀 (specs/consulting REQ-13201 AC-13201.3, design.md '구조'): 왼쪽 메뉴 + 지금 화면 제목(h1) + 본문.
// 본문을 넓게 쓰고(data-wide-page → 앱 틀이 1280 폭을 푼다) 통계 화면과 같은 회색 바탕이다(data-st-canvas, globals.css).
// 아홉 화면이 이 틀 하나 안에서 바뀐다(consulting/layout.tsx) → 여기 둔 상태는 화면을 옮겨도 남는다.
// 본문 자리(basis-160)가 메뉴 옆에 들어가지 않는 좁은 창에서는 저절로 메뉴 아래로 내려온다. 폰 전용 모양은 없다

export function ConsultingFrame({ children }: { children: ReactNode }) {
  const page = consultingPageOf(usePathname())
  return (
    <div data-wide-page="" data-st-canvas="" className="flex flex-wrap items-start gap-6 print:block">
      <ConsultingNav />
      {/* min-w-0: 안의 넓은 표가 페이지 폭을 늘리지 않게(표 칸만 옆으로 밀린다) */}
      <div className="flex min-w-0 flex-1 basis-160 flex-col gap-4">
        <h1 className="text-title font-semibold text-ink">{page.label}</h1>
        {children}
      </div>
    </div>
  )
}

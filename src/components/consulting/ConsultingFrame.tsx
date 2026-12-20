'use client'

import { usePathname } from 'next/navigation'
import type { ReactNode } from 'react'
import { PageHeadline } from '@/components/ui/PageHeadline'
import { ConsultingNav, consultingPageOf } from './ConsultingNav'
import { ConsultingProvider, useConsulting } from './provider'
import type { ConsultingStore } from './store'

// 컨설팅 화면 틀(AC-13201.3, AC-17209.1). 화면 제목과 작은 탭 아래 본문을 넓게 쓴다.
// 본문을 넓게 쓰고(data-wide-page → 앱 틀이 1280 폭을 푼다) 통계 화면과 같은 회색 바탕이다(data-st-canvas, globals.css).
// 아홉 화면이 이 틀 하나 안에서 바뀐다(consulting/layout.tsx) → 여기 둔 상태는 화면을 옮겨도 남는다.
// 자료 읽기 · 고른 의원 · 고른 기간은 ConsultingProvider가 쥐고, 탭의 수(못 끝낸 과제 · 위험 의원)도 거기서 온다(AC-13209.1).

export function ConsultingFrame({ today, store, children }: { today: string; store?: ConsultingStore; children: ReactNode }) {
  return (
    <ConsultingProvider today={today} store={store}>
      <Frame>{children}</Frame>
    </ConsultingProvider>
  )
}

function Frame({ children }: { children: ReactNode }) {
  const page = consultingPageOf(usePathname())
  const { badge } = useConsulting()
  return (
    <div data-wide-page="" data-st-canvas="" className="min-w-0">
      <ConsultingNav badge={badge} />
      <div className="mt-4">
        <PageHeadline eyebrow="컨설팅">{page.label}</PageHeadline>
      </div>
      <div className="mt-4 flex min-w-0 flex-col gap-4">{children}</div>
    </div>
  )
}

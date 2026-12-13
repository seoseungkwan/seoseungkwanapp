'use client'

import Link from 'next/link'
import type { ReactNode } from 'react'
import { ds } from '@/components/ui/classes'
import type { ConsultingPath } from '../ConsultingNav'
import { useConsulting, type Handoff } from '../provider'

// 다른 컨설팅 화면으로 가는 링크(spec consulting AC-13210.2 · AC-13210.4): 가기 전에 그 의원을 고르고, 볼 줄이나 적을 과제를 함께 넘긴다

const LOOK = { text: `${ds.button.ghostSmall} no-underline`, button: `${ds.button.secondarySmall} no-underline`, row: `rounded-control font-medium text-accent no-underline underline-offset-3 hover:underline ${ds.focusRing}` } as const

export function GoLink({ href, clinicId, hand, look = 'text', children }: { href: ConsultingPath; clinicId?: string; hand?: Handoff; look?: keyof typeof LOOK; children: ReactNode }) {
  const { pick, give } = useConsulting()
  return (
    <Link
      href={href}
      className={LOOK[look]}
      onClick={() => {
        if (clinicId) pick(clinicId)
        give(hand ?? null)
      }}
    >
      {children}
    </Link>
  )
}

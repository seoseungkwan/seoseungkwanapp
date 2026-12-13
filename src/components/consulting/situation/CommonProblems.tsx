'use client'

import { useMemo } from 'react'
import { commonProblems } from '@/lib/consulting/signals'
import { Empty, Panel } from '../parts/cards'
import { GoLink } from '../parts/GoLink'
import { useConsulting } from '../provider'

// 여러 의원에 함께 나타난 문제(AC-13210.5). 계절이나 정책처럼 바깥 까닭일 수 있어 한 의원만의 문제와 나눠 본다

export function CommonProblems() {
  const { clinics, health } = useConsulting()
  const list = useMemo(() => commonProblems(Object.values(health)), [health])
  return (
    <Panel title="여러 의원에 함께 나타난 문제" desc="함께 나타났으면 계절 · 날씨 · 휴일처럼 바깥 까닭부터 봐요">
      {list.length === 0 ? (
        <Empty title="함께 나타난 문제가 없어요" text="같은 신호가 두 곳 넘게, 숫자가 있는 의원의 30% 넘게 나오면 여기에 묶여요." />
      ) : (
        <ul className="list-none">
          {list.map((p) => (
            <li key={p.kind} className="flex flex-wrap items-baseline gap-x-4 gap-y-1 border-b border-st-line py-3 first:pt-0 last:border-b-0 last:pb-0">
              <span className="text-body font-semibold text-st-ink">{p.title}</span>
              <span className="text-small text-st-muted">
                {p.clinics.length}곳{p.danger > 0 ? ` · 위험 ${p.danger}곳` : ''}
              </span>
              <span className="flex min-w-0 flex-1 flex-wrap justify-end gap-x-3 text-small">
                {p.clinics.map((id) => (
                  <GoLink key={id} href="/consulting/analysis" clinicId={id} look="row">
                    {clinics.find((c) => c.id === id)?.name}
                  </GoLink>
                ))}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  )
}

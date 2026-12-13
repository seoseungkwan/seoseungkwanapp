'use client'

import type { SharedCase } from '@/lib/consulting/benchmark'
import { ds } from '@/components/ui/classes'
import { Empty, Panel } from '../parts/cards'
import { GoLink } from '../parts/GoLink'
import { Loading, Retry } from '../parts/LoadState'
import { useConsulting } from '../provider'
import { CATEGORY_NAMES } from '@/lib/consulting/timeline'

// 성공 사례(AC-13216.5): 이름을 지운 줄만 받는다 — 여기에는 어느 의원 일인지 알 길이 없다

const VERDICT = { success: { name: '성공', look: ds.chip.positive }, partial: { name: '일부 성공', look: ds.chip.warning } } as const

export function CasesPanel({ cases, owner = false }: { cases: readonly SharedCase[]; owner?: boolean }) {
  const { reading, notesFailed, retry } = useConsulting()
  if (owner && cases.length === 0) return null
  return (
    <Panel title="다른 의원에서 잘된 일" desc="의원 이름과 원장님 이름은 지우고 보여요">
      {reading.notes ? (
        <Loading text="사례를 불러오는 중이에요" />
      ) : notesFailed ? (
        <Empty title="적어 둔 과제를 읽지 못해 사례를 보일 수 없어요" text="잠시 뒤 다시 불러와 주세요." action={<Retry onRetry={retry} />} />
      ) : cases.length === 0 ? (
        <Empty
          title="보여 줄 사례가 아직 없어요"
          text="성과관리에서 과제 결과를 정할 때 ‘이름 없이 보여 줄 사례’를 켜면, 비슷한 의원의 성공 사례가 여기에 나와요."
          action={
            <GoLink href="/consulting/outcome" look="button">
              성과관리
            </GoLink>
          }
        />
      ) : (
        <ul className="list-none">
          {cases.map((c, i) => (
            <li key={i} className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-st-line py-3 first:pt-0 last:border-b-0 last:pb-0">
              <span className={VERDICT[c.verdict].look}>{VERDICT[c.verdict].name}</span>
              <span className="text-body font-medium text-st-ink">{c.title}</span>
              <span className="text-small text-st-muted">{[c.who, CATEGORY_NAMES[c.category], c.metricName].filter(Boolean).join(' · ')}</span>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  )
}

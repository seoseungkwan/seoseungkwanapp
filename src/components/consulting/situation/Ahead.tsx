'use client'

import { useMemo } from 'react'
import { ds } from '@/components/ui/classes'
import { addMonths, monthOf } from '@/lib/analytics/dates'
import { forecast, nextMonthRisk, type Band, type Risk } from '@/lib/consulting/forecast'
import { oneText, wonShort } from '@/lib/consulting/metrics'
import { BasisTag, Panel } from '../parts/cards'
import { ScreenTable } from '../parts/DataTable'
import { useConsulting } from '../provider'

// 앞으로 30일 내원 예상과 다음 달 위험(AC-13210.6). 모두 추정이라 범위와, 같은 방법을 지난 30일에 맞춰 본 차이를 함께 보인다

const RISK: Record<Risk['level'], { name: string; look: string }> = {
  high: { name: '높음', look: ds.chip.negative },
  mid: { name: '보통', look: ds.chip.warning },
  low: { name: '낮음', look: ds.chip.positive },
}
const people = (n: number) => `${Math.trunc(n).toLocaleString('ko-KR')}명`
const span = (b: Band, text: (n: number) => string) => `${text(b.low)} ~ ${text(b.high)}`

export function Ahead() {
  const { today, clinics, inputs } = useConsulting()
  const rows = useMemo(() => clinics.map((clinic) => ({ clinic, ahead: inputs[clinic.id] ? forecast(inputs[clinic.id]!) : null, risk: inputs[clinic.id] ? nextMonthRisk(inputs[clinic.id]!) : null })), [clinics, inputs])
  const month = Number(addMonths(monthOf(today), 1).slice(5))
  return (
    <Panel title="앞으로 30일과 다음 달" desc="지난 8주 흐름 · 요일 · 휴진일 · 작년 같은 때로 어림해요" action={<BasisTag basis="estimate" />}>
      <ScreenTable
        caption="앞으로 30일과 다음 달 예상"
        wrapText
        head={['의원', { name: '30일 내원', num: true }, { name: '30일 매출', num: true }, { name: '지난 30일에 맞춰 보면', num: true }, { name: `${month}월 매출`, num: true }, `${month}월 위험`, '까닭']}
        rows={rows.map(({ clinic, ahead, risk }) => {
          const none = <span className="text-st-muted">–</span>
          if (ahead === null || 'why' in ahead) return { key: clinic.id, cells: [clinic.name, none, none, none, none, none, <span key="why" className="text-small text-st-muted">{ahead === null ? '숫자를 아직 읽지 못했어요' : ahead.why}</span>] }
          const known = risk !== null && !('why' in risk) ? risk : null
          return {
            key: clinic.id,
            cells: [
              <span key="name" className="whitespace-nowrap">{clinic.name}</span>,
              <Guess key="visits" mid={people(ahead.total.visits.mid)} range={span(ahead.total.visits, people)} />,
              <Guess key="revenue" mid={wonShort(ahead.total.revenue.mid)} range={span(ahead.total.revenue, wonShort)} />,
              ahead.error?.visits == null ? none : `${oneText(ahead.error.visits)}% 차이`,
              known === null ? none : <Guess key="month" mid={wonShort(known.revenue.mid)} range={span(known.revenue, wonShort)} />,
              known === null ? none : <span key="risk" className={RISK[known.level].look}>{RISK[known.level].name}</span>,
              <span key="reasons" className="text-small text-st-ink-2">{known === null ? '' : [...known.reasons, ...known.notes].join(' · ') || '목표와 작년 같은 달에 견줘 걸리는 것이 없어요'}</span>,
            ],
          }
        })}
      />
    </Panel>
  )
}

function Guess({ mid, range }: { mid: string; range: string }) {
  return (
    <span className="inline-flex flex-col items-end leading-tight">
      <span>{mid}</span>
      <span className="text-caption text-st-muted">{range}</span>
    </span>
  )
}

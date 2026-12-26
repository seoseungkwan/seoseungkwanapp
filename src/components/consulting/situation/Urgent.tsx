'use client'

import { ds } from '@/components/ui/classes'
import { useMemo } from 'react'
import { wonShort } from '@/lib/consulting/metrics'
import { rankClinics } from '@/lib/consulting/signals'
import { taskFromSignal } from '@/lib/consulting/situation'
import { BasisTag, Empty, Panel, StatusBadge } from '../parts/cards'
import { GoLink } from '../parts/GoLink'
import { useConsulting } from '../provider'

// 먼저 볼 의원 다섯 곳까지(AC-13210.2): 왜 먼저인지 · 가장 큰 신호 · 한 달로 친 금액(추정) · 바로 가기

const MOST = 5

export function Urgent() {
  const { clinics, health } = useConsulting()
  const list = useMemo(() => rankClinics(Object.values(health)).filter((h) => h.signals.length > 0).slice(0, MOST), [health])
  return (
    <Panel title="먼저 볼 의원" desc="신호의 무게 · 매출에 주는 영향 · 늦은 과제 · 마지막 방문 뒤 지난 날로 차례를 정해요">
      {list.length === 0 ? (
        <Empty title="지금 급한 의원이 없어요" text="정해 둔 기준을 넘은 의원이 없어요. 아래 표에서 의원마다 숫자를 볼 수 있어요." />
      ) : (
        <ol className="list-none">
          {list.map((h, i) => {
            const clinic = clinics.find((c) => c.id === h.id)!
            const top = h.signals[0]!
            const won = h.signals.reduce<number | null>((most, s) => (s.won !== null && s.won > (most ?? 0) ? s.won : most), null)
            return (
              <li key={h.id} className={`${ds.listLine.row} not-print:max-md:flex-wrap`}>
                <span aria-hidden="true" className="w-6 shrink-0 text-st-18 leading-7 font-semibold text-st-muted tabular-nums">
                  {i + 1}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-2">
                    <span className="text-st-15 leading-7 font-semibold text-st-ink">{clinic.name}</span>
                    <StatusBadge status={h.status} />
                    {won === null ? null : (
                      <span className="flex items-center gap-1.5 whitespace-nowrap text-small text-st-ink-2">
                        한 달 <b className="font-semibold text-st-ink tabular-nums">{wonShort(won)}</b>쯤 <BasisTag basis="estimate" />
                      </span>
                    )}
                  </p>
                  <p className="mt-1 text-body text-st-ink">
                    {top.title}
                    <span className="text-st-ink-2"> · {top.detail}</span>
                  </p>
                  {h.reasons.length > 0 ? <p className="mt-1 text-small text-st-muted">{h.reasons.join(' · ')}</p> : null}
                </div>
                <div className="flex shrink-0 items-center gap-2 not-print:max-md:basis-full not-print:max-md:justify-end">
                  <GoLink href="/consulting/analysis" clinicId={h.id} look="button">
                    정밀분석
                  </GoLink>
                  <GoLink href="/consulting/meeting" clinicId={h.id} look="button">
                    미팅
                  </GoLink>
                  <GoLink href="/consulting/work" clinicId={h.id} hand={{ draft: taskFromSignal(top, h.id) }}>
                    과제로
                  </GoLink>
                </div>
              </li>
            )
          })}
        </ol>
      )}
    </Panel>
  )
}
